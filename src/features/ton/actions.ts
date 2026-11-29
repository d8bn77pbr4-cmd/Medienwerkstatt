import { getBackend } from '../../backend';
import { uuid } from '../../domain/uuid';
import { addMarker, newTonDoc, nextStepPath, pushStep, sanitizeSelection } from '../../domain/ton/doc';
import { effectFilter, EFFECT_LABELS, extractArgs, filterArgs, previewRange, rangeArgs, type EffectSpec, type LoudMeasure, type RangeSec } from '../../domain/ton/effects';
import * as pcmOps from '../../domain/ton/pcm';
import type { TonDoc, TonSelection } from '../../domain/ton/types';
import { frames, seconds, type Pcm } from '../../domain/ton/wav';
import { encodeWav } from '../../domain/ton/wav';
import { useTon } from '../../state/tonStore';
import { ensureLoaded, loaded, player, readPcm, setLoaded } from './audio';
import { useTonUi } from './tonUi';

const ton = () => useTon.getState();
const ui = () => useTonUi.getState();
const noop = () => undefined;

/** Zwischendateien (werden bei jedem Lauf überschrieben, nie Teil des Verlaufs). */
const RANGE_REL = 'Bearbeitung/_bereich.wav';
const PREVIEW_REL = 'Bearbeitung/_vorschau.wav';
const EFFECT_REL = 'Bearbeitung/_effekt.wav';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));

/** Länge der aktuellen WAV in Sekunden (0 ohne Datei). */
export const duration = (): number => loaded()?.duration ?? 0;

/** Aktuelle Arbeits-WAV laden (aus dem Zwischenspeicher oder von der Platte). */
export async function loadCurrent(): Promise<void> {
  const { dir, doc } = ton();
  if (!dir || !doc) return;
  try {
    const l = await ensureLoaded(dir, doc.current);
    if (ton().doc?.current !== doc.current) return;
    const s = ui();
    // Ansicht an die Länge anpassen, solange sie noch nichts Sinnvolles zeigt.
    if (s.viewStart + s.viewSpan > l.duration + 0.01 || s.viewSpan <= 0) s.set({ viewStart: 0, viewSpan: Math.max(0.1, l.duration), pcmRev: s.pcmRev + 1 });
    else s.set({ pcmRev: s.pcmRev + 1 });
  } catch (e) {
    ui().set({ notice: `Die Datei ließ sich nicht laden: ${messageOf(e)}` });
  }
}

export function notice(text: string | null): void {
  ui().set({ notice: text });
}

/** Läuft `job` als Arbeit (Statuszeile, gesperrte Knöpfe); Fehler werden gemeldet, nicht geworfen. */
async function work<T>(text: string, job: () => Promise<T>): Promise<T | undefined> {
  if (ui().busy) return undefined;
  ui().set({ busy: text, notice: null });
  try {
    return await job();
  } catch (e) {
    ui().set({ notice: `Das hat nicht geklappt: ${messageOf(e)}` });
    return undefined;
  } finally {
    ui().set({ busy: null });
  }
}

// ---------- Datei öffnen ----------

/** „Datei öffnen …“: Audio- oder Videodatei wählen, in den Projektordner übernehmen, den Ton als WAV nach `Bearbeitung/` ziehen. */
export async function openFile(): Promise<void> {
  const { dir } = ton();
  const b = getBackend();
  if (!dir) return;
  const paths = await b.pickMediaFiles();
  if (!paths.length) return;
  await work('Datei wird gelesen …', async () => {
    const [item] = await b.importMedia(dir, [paths[0]], 'copy');
    if (!item || item.kind === 'image' || (item.kind === 'video' && !item.hasAudio)) {
      ui().set({ notice: 'Diese Datei enthält keinen Ton. Wähle eine Audio- oder Videodatei.' });
      return;
    }
    const rel = `Bearbeitung/original-${uuid().slice(0, 8)}.wav`;
    await b.runFfmpeg(extractArgs(item.path, `${dir}/${rel}`), item.durationSec, noop);
    const pcm = await readPcm(dir, rel);
    setLoaded(`${dir}/${rel}`, pcm);
    player.stop();
    ton().commit(newTonDoc(item.name, pcm.sampleRate, pcm.channels.length, rel));
    ui().reset();
    ui().set({ viewStart: 0, viewSpan: Math.max(0.1, seconds(pcm)), pcmRev: ui().pcmRev + 1 });
  });
}

// ---------- Auswahl, Marken, Ansicht ----------

export function setSelection(sel: TonSelection | null, save = true): void {
  const s = sel ? sanitizeSelection(sel, duration()) ?? null : null;
  ui().set({ selection: s });
  const doc = ton().doc;
  if (save && doc && (doc.selection?.start !== s?.start || doc.selection?.end !== s?.end)) ton().commit({ ...doc, selection: s ?? undefined });
}
export const selectAll = (): void => setSelection({ start: 0, end: duration() });
export function setCursor(t: number): void {
  ui().set({ cursor: Math.max(0, Math.min(duration(), t)) });
}

export function addMarkerAtCursor(): void {
  const doc = ton().doc;
  if (doc) ton().commit(addMarker(doc, ui().cursor));
}

export function zoom(factor: number): void {
  const { viewStart, viewSpan, cursor } = ui();
  const total = duration();
  if (total <= 0) return;
  const span = Math.min(total, Math.max(0.01, viewSpan * factor));
  // um den Cursor zoomen, wenn er sichtbar ist, sonst um die Mitte
  const anchor = cursor >= viewStart && cursor <= viewStart + viewSpan ? cursor : viewStart + viewSpan / 2;
  const rel = (anchor - viewStart) / viewSpan;
  ui().set({ viewSpan: span, viewStart: Math.max(0, Math.min(total - span, anchor - rel * span)) });
}
export const zoomIn = (): void => zoom(0.5);
export const zoomOut = (): void => zoom(2);
export const zoomFull = (): void => ui().set({ viewStart: 0, viewSpan: Math.max(0.1, duration()) });
export function scrollTo(start: number): void {
  const { viewSpan } = ui();
  ui().set({ viewStart: Math.max(0, Math.min(Math.max(0, duration() - viewSpan), start)) });
}

// ---------- Wiedergabe ----------

export function stop(): void {
  const pos = player.stop();
  ui().set({ playing: false, cursor: pos });
}

/** Leertaste: spielt die Auswahl, sonst ab der Schreibmarke bis zum Ende; noch einmal drücken hält an. */
export function togglePlay(): void {
  if (ui().playing) return stop();
  const l = loaded();
  if (!l) return;
  const { selection, cursor } = ui();
  const from = selection ? selection.start : cursor >= l.duration - 0.01 ? 0 : cursor;
  const to = selection ? selection.end : l.duration;
  if (player.play(l.pcm, from, to, () => ui().set({ playing: false, cursor: selection ? selection.end : l.duration }))) ui().set({ playing: true, cursor: from });
}

// ---------- Bearbeiten (PCM in TypeScript) ----------

/** Schreibt `pcm` als neuen Verlaufsschritt (WAV, 32-Bit-Float) und macht ihn zur aktuellen Datei. */
async function commitPcm(label: string, pcm: Pcm, after?: { selection?: TonSelection | null; cursor?: number }): Promise<void> {
  const { dir, doc } = ton();
  if (!dir || !doc) return;
  const rel = nextStepPath(doc);
  await getBackend().writeFile(dir, rel, encodeWav(pcm));
  setLoaded(`${dir}/${rel}`, pcm);
  stop();
  const keep = after?.selection ?? null;
  const next = pushStep(doc, { label, path: rel });
  ton().commit(keep ? { ...next, selection: keep } : next);
  ui().set({ selection: keep, pcmRev: ui().pcmRev + 1, ...(after?.cursor !== undefined ? { cursor: after.cursor } : {}) });
}

/** Bereich der Bearbeitung: die Auswahl, sonst die ganze Datei. */
function target(): { pcm: Pcm; sel: TonSelection | null; start: number; end: number } | null {
  const l = loaded();
  if (!l) return null;
  const sel = ui().selection;
  return { pcm: l.pcm, sel, start: sel?.start ?? 0, end: sel?.end ?? l.duration };
}

const needSelection = () => {
  notice('Wähle zuerst einen Bereich in der Wellenform aus.');
};

export function copySelection(): void {
  const t = target();
  if (!t) return;
  if (!t.sel) return needSelection();
  ui().set({ clip: pcmOps.slice(t.pcm, t.sel.start, t.sel.end), notice: null });
}
export const cutSelection = (): Promise<void> => {
  const t = target();
  if (!t) return Promise.resolve();
  if (!t.sel) return Promise.resolve(needSelection());
  ui().set({ clip: pcmOps.slice(t.pcm, t.sel.start, t.sel.end) });
  return work('Ausschneiden …', () => commitPcm('Ausschneiden', pcmOps.remove(t.pcm, t.sel!.start, t.sel!.end), { cursor: t.sel!.start }));
};
export const deleteSelection = (): Promise<void> => {
  const t = target();
  if (!t) return Promise.resolve();
  if (!t.sel) return Promise.resolve(needSelection());
  return work('Löschen …', () => commitPcm('Löschen', pcmOps.remove(t.pcm, t.sel!.start, t.sel!.end), { cursor: t.sel!.start }));
};
export const pasteClip = (): Promise<void> => {
  const t = target();
  const clip = ui().clip;
  if (!t) return Promise.resolve();
  if (!clip) return Promise.resolve(notice('Die Zwischenablage ist leer. Kopiere oder schneide zuerst etwas aus.'));
  if (clip.sampleRate !== t.pcm.sampleRate) return Promise.resolve(notice('Die Abtastrate des Schnipsels passt nicht zu dieser Datei.'));
  // Eine Auswahl wird ersetzt, sonst wird an der Schreibmarke eingefügt.
  const at = t.sel ? t.sel.start : ui().cursor;
  const base = t.sel ? pcmOps.remove(t.pcm, t.sel.start, t.sel.end) : t.pcm;
  const clipSec = seconds(clip);
  return work('Einfügen …', () => commitPcm('Einfügen', pcmOps.insert(base, at, clip), { selection: { start: at, end: at + clipSec }, cursor: at }));
};
export const insertSilence = (secs: number): Promise<void> => {
  const t = target();
  if (!t) return Promise.resolve();
  if (!Number.isFinite(secs) || secs <= 0 || secs > 3600) return Promise.resolve(notice('Die Länge der Stille liegt zwischen 0 und 3600 Sekunden.'));
  const at = t.sel ? t.sel.start : ui().cursor;
  return work('Stille einfügen …', () => commitPcm('Stille einfügen', pcmOps.insert(t.pcm, at, pcmOps.silence(t.pcm, secs)), { selection: { start: at, end: at + secs }, cursor: at }));
};
export const cropToSelection = (): Promise<void> => {
  const t = target();
  if (!t) return Promise.resolve();
  if (!t.sel) return Promise.resolve(needSelection());
  return work('Zuschneiden …', () => commitPcm('Auswahl zuschneiden', pcmOps.crop(t.pcm, t.sel!.start, t.sel!.end), { cursor: 0 }));
};
export const fadeSelection = (dir: 'in' | 'out'): Promise<void> => {
  const t = target();
  if (!t) return Promise.resolve();
  const curve = ui().curve;
  return work(dir === 'in' ? 'Einblenden …' : 'Ausblenden …', () =>
    commitPcm(`${dir === 'in' ? 'Einblenden' : 'Ausblenden'} (${curve === 'linear' ? 'linear' : 'logarithmisch'})`, pcmOps.fade(t.pcm, dir, curve, t.start, t.end), { selection: t.sel }),
  );
};
export const amplify = (db: number): Promise<void> => {
  const t = target();
  if (!t) return Promise.resolve();
  if (!Number.isFinite(db) || Math.abs(db) > 48) return Promise.resolve(notice('Die Verstärkung liegt zwischen −48 und +48 dB.'));
  return work('Verstärken …', () => commitPcm(`Verstärken ${db > 0 ? '+' : ''}${db} dB`, pcmOps.gain(t.pcm, db, t.start, t.end), { selection: t.sel }));
};
export const normalizePeak = (): Promise<void> => {
  const t = target();
  if (!t) return Promise.resolve();
  if (pcmOps.peak(t.pcm, t.start, t.end) <= 0) return Promise.resolve(notice('Hier ist nur Stille – es gibt nichts zu normalisieren.'));
  return work('Normalisieren …', () => commitPcm('Normalisieren auf −1 dBFS', pcmOps.normalize(t.pcm, -1, t.start, t.end), { selection: t.sel }));
};

// ---------- Effekte (ffmpeg) ----------

/**
 * Rendert den Effekt: ohne Bereich über die ganze Datei, mit Bereich nur über diesen (zuerst als eigene WAV, dann gefiltert).
 * Für „Lautheit anpassen“ misst `analyze` vorher (erster Durchgang), der Filter ist der zweite. Gibt die Dauer des Ergebnisses zurück.
 */
async function renderEffect(spec: EffectSpec, range: RangeSec | null, outRel: string, onProgress: (p: number) => void): Promise<void> {
  const { dir, doc } = ton();
  if (!dir || !doc) throw new Error('Es ist keine Datei offen.');
  const b = getBackend();
  let input = `${dir}/${doc.current}`;
  const len = range ? range.end - range.start : duration();
  if (range) {
    await b.runFfmpeg(rangeArgs(input, `${dir}/${RANGE_REL}`, doc.sampleRate, range), len, (p) => onProgress(p * 0.3));
    input = `${dir}/${RANGE_REL}`;
  }
  let measure: LoudMeasure | undefined;
  if (spec.kind === 'loudness') {
    const m = (await b.analyze(input, [])).audio;
    if (m.integratedLufs === null || m.truePeakDbtp === null) throw new Error('In diesem Bereich ist nur Stille – die Lautheit lässt sich nicht anpassen.');
    measure = { integratedLufs: m.integratedLufs, truePeakDbtp: m.truePeakDbtp };
  }
  const base = range ? 0.3 : 0;
  await b.runFfmpeg(filterArgs(input, `${dir}/${outRel}`, effectFilter(spec, measure), doc.sampleRate), len, (p) => onProgress(base + p * (1 - base)));
}

/** „Vorschau“: höchstens 5 Sekunden der Auswahl (sonst vom Anfang) mit dem Effekt rendern und abspielen. */
export async function previewEffect(spec: EffectSpec, onProgress: (p: number) => void): Promise<void> {
  const { dir } = ton();
  const l = loaded();
  if (!dir || !l) return;
  stop();
  const range = previewRange(ui().selection ?? undefined, l.duration);
  if (range.end - range.start <= 0.01) throw new Error('Der Bereich ist zu kurz für eine Vorschau.');
  await renderEffect(spec, range, PREVIEW_REL, onProgress);
  const pcm = await readPcm(dir, PREVIEW_REL);
  player.play(pcm, 0, seconds(pcm), () => ui().set({ playing: false }));
}

/** „Anwenden“: Ergebnis als neuer Verlaufsschritt (nur die Auswahl wird ersetzt, sonst die ganze Datei). */
export async function applyEffect(spec: EffectSpec, onProgress: (p: number) => void): Promise<void> {
  const { dir, doc } = ton();
  const l = loaded();
  if (!dir || !doc || !l) return;
  stop();
  const label = EFFECT_LABELS[spec.kind] + (spec.kind === 'reverb' ? ` (${spec.preset === 'raum' ? 'Raum' : spec.preset === 'halle' ? 'Halle' : 'Kirche'})` : '');
  const sel = ui().selection;
  if (!sel) {
    const rel = nextStepPath(doc);
    await renderEffect(spec, null, rel, onProgress);
    const pcm = await readPcm(dir, rel);
    setLoaded(`${dir}/${rel}`, pcm);
    ton().commit(pushStep(doc, { label, path: rel }));
    ui().set({ selection: null, pcmRev: ui().pcmRev + 1 });
    return;
  }
  await renderEffect(spec, sel, EFFECT_REL, onProgress);
  const fx = await readPcm(dir, EFFECT_REL);
  const merged = pcmOps.overwrite(l.pcm, sel.start, fx.sampleRate === l.pcm.sampleRate ? fx : l.pcm);
  if (frames(merged) !== frames(l.pcm)) throw new Error('Das Ergebnis hat eine andere Länge als die Vorlage.');
  await commitPcm(label, merged, { selection: sel });
}

// ---------- Rückgängig ----------

export function undo(): void {
  stop();
  ton().undo();
  ui().set({ selection: null });
}
export function redo(): void {
  stop();
  ton().redo();
  ui().set({ selection: null });
}

export type { TonDoc };
