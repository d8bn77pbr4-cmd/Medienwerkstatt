import { TON_HISTORY_MAX, TON_MARKERS_MAX, type TonDoc, type TonMarker, type TonSelection, type TonStep } from './types';

/** Gültiger WAV-Pfad im Projekt: nur `Bearbeitung/<einfacher Name>.wav`. */
export const TON_PATH = /^Bearbeitung\/[A-Za-z0-9_.-]{1,80}\.wav$/;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function newTonDoc(sourceName: string, sampleRate: number, channels: number, path: string): TonDoc {
  return { version: 1, sourceName, sampleRate, channels, current: path, history: [{ label: 'Original', path }], markers: [] };
}

function stepsOf(raw: unknown): TonStep[] {
  const out: TonStep[] = [];
  if (!Array.isArray(raw)) return out;
  for (const s of raw as unknown[]) {
    const x = s as Partial<TonStep> | null;
    if (x && typeof x.path === 'string' && TON_PATH.test(x.path) && typeof x.label === 'string' && !out.some((o) => o.path === x.path)) out.push({ label: x.label.slice(0, 80), path: x.path });
  }
  return out.slice(-TON_HISTORY_MAX);
}

export function sanitizeSelection(raw: unknown, max = Infinity): TonSelection | undefined {
  const s = raw as Partial<TonSelection> | null;
  if (!s || !isNum(s.start) || !isNum(s.end)) return undefined;
  const start = Math.max(0, Math.min(s.start, s.end));
  const end = Math.min(max, Math.max(s.start, s.end));
  return end - start > 0 ? { start, end } : undefined;
}

/** Gespeichertes Dokument prüfen und bereinigen; `null`, wenn es kein Ton-Dokument ist (oder `current` nicht im Verlauf liegt). */
export function sanitizeTonDoc(raw: unknown): TonDoc | null {
  const d = raw as Partial<TonDoc> | null;
  if (!d || typeof d !== 'object' || d.version !== 1) return null;
  if (!isNum(d.sampleRate) || d.sampleRate < 8000 || d.sampleRate > 384000 || !Number.isInteger(d.sampleRate)) return null;
  if (!isNum(d.channels) || !Number.isInteger(d.channels) || d.channels < 1 || d.channels > 8) return null;
  const history = stepsOf(d.history);
  if (typeof d.current !== 'string' || !history.some((h) => h.path === d.current)) return null;
  const markers: TonMarker[] = [];
  if (Array.isArray(d.markers)) {
    for (const m of d.markers.slice(0, TON_MARKERS_MAX) as unknown[]) {
      const x = m as Partial<TonMarker> | null;
      if (x && isNum(x.t) && x.t >= 0) markers.push({ t: x.t, name: typeof x.name === 'string' ? x.name.slice(0, 80) : 'Marke' });
    }
    markers.sort((a, b) => a.t - b.t);
  }
  const selection = sanitizeSelection(d.selection);
  return {
    version: 1,
    sourceName: typeof d.sourceName === 'string' ? d.sourceName.slice(0, 200) : 'Audio',
    sampleRate: d.sampleRate,
    channels: d.channels,
    current: d.current,
    history,
    markers,
    ...(selection ? { selection } : {}),
  };
}

const indexOfCurrent = (d: TonDoc) => d.history.findIndex((h) => h.path === d.current);
export const canUndo = (d: TonDoc) => indexOfCurrent(d) > 0;
export const canRedo = (d: TonDoc) => indexOfCurrent(d) >= 0 && indexOfCurrent(d) < d.history.length - 1;

/** Neuer Schritt hinter dem aktuellen: Wiederholen-Zweig entfällt, der älteste Schritt fällt ab 21 weg. */
export function pushStep(d: TonDoc, step: TonStep): TonDoc {
  const history = [...d.history.slice(0, indexOfCurrent(d) + 1), step].slice(-TON_HISTORY_MAX);
  return { ...d, history, current: step.path, selection: undefined };
}
export function undoStep(d: TonDoc): TonDoc {
  return canUndo(d) ? { ...d, current: d.history[indexOfCurrent(d) - 1].path, selection: undefined } : d;
}
export function redoStep(d: TonDoc): TonDoc {
  return canRedo(d) ? { ...d, current: d.history[indexOfCurrent(d) + 1].path, selection: undefined } : d;
}
/** Bezeichnung des Schritts, den „Rückgängig“ zurücknehmen würde (für den Menütext). */
export const undoLabel = (d: TonDoc): string | null => (canUndo(d) ? d.history[indexOfCurrent(d)].label : null);
export const redoLabel = (d: TonDoc): string | null => (canRedo(d) ? d.history[indexOfCurrent(d) + 1].label : null);

export function addMarker(d: TonDoc, t: number, name?: string): TonDoc {
  if (d.markers.length >= TON_MARKERS_MAX) return d;
  const markers = [...d.markers, { t: Math.max(0, t), name: name ?? `Marke ${d.markers.length + 1}` }].sort((a, b) => a.t - b.t);
  return { ...d, markers };
}
export const removeMarker = (d: TonDoc, i: number): TonDoc => ({ ...d, markers: d.markers.filter((_, k) => k !== i) });
export const renameMarker = (d: TonDoc, i: number, name: string): TonDoc => ({ ...d, markers: d.markers.map((m, k) => (k === i ? { ...m, name: name.slice(0, 80) } : m)) });

/** Dateiname des nächsten Schritts: `Bearbeitung/<laufende Nummer>.wav`, frei von allen Namen im Verlauf. */
export function nextStepPath(d: TonDoc): string {
  let n = d.history.length + 1;
  for (const h of d.history) {
    const m = /^Bearbeitung\/schritt-(\d+)\.wav$/.exec(h.path);
    if (m) n = Math.max(n, Number(m[1]) + 1);
  }
  return `Bearbeitung/schritt-${n}.wav`;
}
