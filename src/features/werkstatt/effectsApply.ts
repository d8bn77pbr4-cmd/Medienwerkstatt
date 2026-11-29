import { getBackend } from '../../backend';
import { safeLutFile } from '../../domain/render/cube';
import { addColor } from '../../domain/render/looks';
import { encodeWav16 } from '../../domain/render/sfx';
import { addTransition, cutAtEdge, insertEdit, mapClipColor, setCustomLut, setTransitionStyle } from '../../domain/timeline/ops';
import type { VideoStyle } from '../../domain/timeline/transitionStyles';
import type { MediaItem, Sequence, TrackId } from '../../domain/timeline/types';
import { useProject } from '../../state/projectStore';
import type { Effect } from './effectsCatalog';
import type { EffectDropPlan } from './effectsDrop';
import { useWerkstatt } from './uiStore';

/** Standarddauer eines neuen Übergangs: 1 s (Premiere: 1 s bzw. 30 Bilder). */
export const TRANSITION_SEC = 1;

const ui = () => useWerkstatt.getState();
const project = () => useProject.getState();

/** Schnitt auf der Spur, der dem Abspielkopf am nächsten liegt. */
export function nearestCut(seq: Sequence, trackId: TrackId, at: number): { leftId: string; rightId: string } | null {
  const clips = seq.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
  let best: { leftId: string; rightId: string } | null = null;
  let dist = Infinity;
  for (let i = 0; i + 1 < clips.length; i++) {
    const [l, r] = [clips[i], clips[i + 1]];
    if (l.start + l.duration !== r.start) continue;
    const d = Math.abs(r.start - at);
    if (d < dist) {
      dist = d;
      best = { leftId: l.id, rightId: r.id };
    }
  }
  return best;
}

/**
 * Welcher Schnitt gemeint ist, wenn ein Übergang ohne Zielen angewendet wird (Doppelklick, ⌘D):
 * eine gewählte Überblendung, sonst der Schnitt am gewählten Clip (sein Ende, sonst sein Anfang), sonst der nächste Schnitt
 * am Abspielkopf auf der Zielspur.
 */
export function cutForApply(seq: Sequence, at: number): { leftId: string; rightId: string; replace?: string } | null {
  const { transitionSel, selection, targets } = ui();
  const t = transitionSel ? seq.transitions.find((x) => x.id === transitionSel && x.kind === 'dissolve') : undefined;
  if (t) return { leftId: t.leftClipId, rightId: t.rightClipId, replace: t.id };
  for (const id of selection) {
    const c = seq.clips.find((x) => x.id === id);
    if (!c || c.kind !== 'media' || seq.tracks.find((x) => x.id === c.trackId)?.kind !== 'video') continue;
    const cut = cutAtEdge(seq, id, 'end') ?? cutAtEdge(seq, id, 'start');
    if (cut) return cut;
  }
  return selection.length ? null : nearestCut(seq, targets.video, at);
}

/** Übergang `style` an den Schnitt legen (ein Verlaufsschritt); die Dauer einer vorhandenen Überblendung bleibt. */
export function applyTransitionAt(style: VideoStyle, cut: { leftId: string; rightId: string }): boolean {
  let shortened: number | undefined;
  const done = project().apply((s, media) => {
    const old = s.transitions.find((t) => t.leftClipId === cut.leftId && t.rightClipId === cut.rightId && t.kind === 'dissolve');
    // Vorhandene Überblendung an diesem Schnitt: nur der Stil wechselt (Dauer und Id bleiben).
    if (old) return setTransitionStyle(s, old.id, style);
    const r = addTransition(s, media, cut.leftId, cut.rightId, Math.round(TRANSITION_SEC * s.fps), {}, style);
    shortened = r.shortenedTo;
    return r.seq;
  });
  if (shortened === 0) ui().showNotice('Kein Überhang am Schnitt: Für eine Blende fehlt Material vor oder nach dem Schnitt.');
  else if (shortened !== undefined) ui().showNotice(`Übergang auf ${shortened} Bilder gekürzt (mehr Material ist nicht da).`);
  return done;
}

/** ⌘D / „Standardübergang anwenden“: Kreuzblende am gewählten oder nächsten Schnitt. */
export function applyDefaultTransition(at: number): void {
  const seq = project().seq;
  if (!seq) return;
  const cut = cutForApply(seq, at);
  if (!cut) {
    ui().showNotice(ui().selection.length ? 'Am gewählten Clip stößt kein weiterer Clip an – ein Übergang braucht zwei Clips.' : 'Hier gibt es keinen Schnitt zwischen zwei Clips.');
    return;
  }
  applyTransitionAt('dissolve', cut);
}

// ---------------------------------------------------------------- Farbe

/** Look oder Belichtung auf Bild-Clips (ein Verlaufsschritt). */
export function applyColorEffect(e: Effect, clipIds: string[]): boolean {
  if (e.kind !== 'look' && e.kind !== 'exposure') return false;
  const done = project().apply((s) => mapClipColor(s, clipIds, (c) => (e.kind === 'look' ? { ...e.look.params } : addColor(c, e.preset.delta))));
  if (!done) ui().showNotice('Dieser Effekt wirkt nur auf Clips auf einer Bildspur (nicht gesperrt).');
  return done;
}

/** Die LUT als `LUTs/<Name>.cube` ins Projekt kopieren (gleicher Inhalt = gleiche Datei, sonst neuer Name); gibt den relativen Pfad zurück. */
export async function copyLutToProject(rel: string, name: string): Promise<string | null> {
  const dir = project().dir;
  if (!dir) return null;
  const b = getBackend();
  const text = await b.library.readText(rel);
  if (text === null) return null;
  const base = safeLutFile(name).replace(/\.cube$/, '');
  for (let i = 1; i < 50; i++) {
    const file = `LUTs/${i === 1 ? base : `${base} (${i})`}.cube`;
    const have = await b.readProjectText(dir, file);
    if (have === text) return file;
    if (have === null) {
      await b.writeFile(dir, file, new TextEncoder().encode(text));
      return file;
    }
  }
  return null;
}

/** Eigene LUT auf Bild-Clips: erst ins Projekt kopieren (`LUTs/`), dann als ein Verlaufsschritt setzen. */
export async function applyLutEffect(e: Effect, clipIds: string[]): Promise<boolean> {
  if (e.kind !== 'lut') return false;
  const path = await copyLutToProject(e.entry.rel, e.entry.name);
  if (!path) {
    ui().showNotice('Die LUT ließ sich nicht ins Projekt kopieren.');
    return false;
  }
  const done = project().apply((s) => setCustomLut(s, clipIds, { name: e.entry.name, path }));
  if (!done) ui().showNotice('Diese LUT wirkt nur auf Clips auf einer Bildspur (nicht gesperrt).');
  return done;
}

// ---------------------------------------------------------------- Ton

const wavCache = new Map<string, Uint8Array>();

/**
 * Das Medium zum Sound-Eintrag im Projekt: erzeugte Soundeffekte werden beim ersten Gebrauch in die Bibliothek geschrieben
 * und wie ein Import ins Projekt kopiert; ein schon importiertes Exemplar wird wiederverwendet.
 */
export async function ensureSoundMedia(e: Effect): Promise<MediaItem | null> {
  let path: string;
  let fileName: string;
  if (e.kind === 'sound') {
    fileName = e.sfx.file;
    let bytes = wavCache.get(e.sfx.id);
    if (!bytes) wavCache.set(e.sfx.id, (bytes = encodeWav16(e.sfx.render())));
    try {
      path = await getBackend().library.write(`Sounds/${fileName}`, bytes);
    } catch (err) {
      ui().showNotice(`Der Soundeffekt ließ sich nicht anlegen: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  } else if (e.kind === 'usersound') {
    path = e.entry.path;
    fileName = e.entry.rel.split('/').pop() ?? e.entry.name;
  } else return null;
  const have = project().project?.media.find((m) => m.name === fileName && m.kind === 'audio');
  if (have) return have;
  const [item] = await project().import([path]);
  if (!item) ui().showNotice('Der Sound ließ sich nicht ins Projekt importieren.');
  return item ?? null;
}

/** Sound an einer Stelle einfügen (Überschreiben, mit ⌘ Einfügen) auf der geplanten Tonspur: ein Verlaufsschritt. */
export async function placeSound(e: Effect, at: number, targets: { audio?: TrackId }, mode: 'insert' | 'overwrite'): Promise<boolean> {
  const media = await ensureSoundMedia(e);
  if (!media) return false;
  const done = project().apply((s) => insertEdit(s, media, 0, media.durationSec, at, targets, mode));
  if (done) ui().setActiveMonitor('program');
  else ui().showNotice('Auf dieser Tonspur ist kein Platz (gesperrt?).');
  return done;
}

// ---------------------------------------------------------------- Einstiege

/** Beim Loslassen in der Timeline. */
export async function applyDrop(e: Effect, plan: EffectDropPlan): Promise<void> {
  if (plan.kind === 'cut' && e.kind === 'transition') applyTransitionAt(e.style, plan);
  else if (plan.kind === 'clip') {
    if (e.kind === 'lut') await applyLutEffect(e, [plan.clipId]);
    else applyColorEffect(e, [plan.clipId]);
  } else if (plan.kind === 'sound') await placeSound(e, plan.plan.at, plan.plan.targets, plan.plan.mode);
}

/**
 * Doppelklick oder Eingabe im Bedienfeld: Übergang am gewählten bzw. nächsten Schnitt, Look/Belichtung/LUT auf die gewählten
 * Clips, Sound am Abspielkopf auf der Zielspur.
 */
export async function applyToSelection(e: Effect, playhead: number): Promise<void> {
  const seq = project().seq;
  if (!seq) return;
  if (e.kind === 'transition') {
    const cut = cutForApply(seq, playhead);
    if (!cut) ui().showNotice(ui().selection.length ? 'Am gewählten Clip stößt kein weiterer Clip an – ein Übergang braucht zwei Clips.' : 'Wähle einen Schnitt oder Clip, oder ziehe den Übergang auf einen Schnitt.');
    else applyTransitionAt(e.style, cut);
    return;
  }
  if (e.kind === 'sound' || e.kind === 'usersound') {
    await placeSound(e, playhead, { audio: ui().targets.audio }, 'overwrite');
    return;
  }
  const ids = ui().selection;
  if (!ids.length) {
    ui().showNotice('Wähle zuerst einen oder mehrere Clips in der Timeline.');
    return;
  }
  if (e.kind === 'lut') await applyLutEffect(e, ids);
  else applyColorEffect(e, ids);
}
