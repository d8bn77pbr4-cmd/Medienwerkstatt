import { frames, type Pcm } from './wav';

/** PCM-Bearbeitungen auf Float-Puffern (reine Funktionen, liefern neue Puffer). Bereiche in Sekunden. */
export type FadeCurve = 'linear' | 'log';

const clampIdx = (p: Pcm, t: number) => Math.max(0, Math.min(frames(p), Math.round(t * p.sampleRate)));
const map = (p: Pcm, f: (c: Float32Array) => Float32Array): Pcm => ({ sampleRate: p.sampleRate, channels: p.channels.map(f) });

/** Teil `[a, b)` als eigener Puffer. */
export function slice(p: Pcm, start: number, end: number): Pcm {
  const a = clampIdx(p, start);
  const b = Math.max(a, clampIdx(p, end));
  return map(p, (c) => c.slice(a, b));
}

/** Entfernt `[start, end)`; die Länge schrumpft. */
export function remove(p: Pcm, start: number, end: number): Pcm {
  const a = clampIdx(p, start);
  const b = Math.max(a, clampIdx(p, end));
  return map(p, (c) => {
    const out = new Float32Array(c.length - (b - a));
    out.set(c.subarray(0, a));
    out.set(c.subarray(b), a);
    return out;
  });
}

/** Passt die Kanalzahl eines Schnipsels an: fehlende Kanäle wiederholen den letzten, überzählige entfallen. */
export function fitChannels(clip: Pcm, count: number): Pcm {
  const channels = Array.from({ length: count }, (_, i) => clip.channels[Math.min(i, clip.channels.length - 1)]);
  return { sampleRate: clip.sampleRate, channels };
}

/** Fügt `clip` bei `at` ein (Einfügen; die Länge wächst). Abtastrate des Schnipsels muss passen. */
export function insert(p: Pcm, at: number, clip: Pcm): Pcm {
  const i = clampIdx(p, at);
  const c2 = fitChannels(clip, p.channels.length);
  return {
    sampleRate: p.sampleRate,
    channels: p.channels.map((c, k) => {
      const add = c2.channels[k];
      const out = new Float32Array(c.length + add.length);
      out.set(c.subarray(0, i));
      out.set(add, i);
      out.set(c.subarray(i), i + add.length);
      return out;
    }),
  };
}

/** Ersetzt ab `start` Abtastwerte durch `clip` (Länge bleibt, soweit der Puffer reicht). */
export function overwrite(p: Pcm, start: number, clip: Pcm): Pcm {
  const i = clampIdx(p, start);
  const c2 = fitChannels(clip, p.channels.length);
  return {
    sampleRate: p.sampleRate,
    channels: p.channels.map((c, k) => {
      const out = c.slice();
      out.set(c2.channels[k].subarray(0, Math.max(0, c.length - i)), i);
      return out;
    }),
  };
}

export const silence = (p: Pcm, seconds: number): Pcm => ({ sampleRate: p.sampleRate, channels: p.channels.map(() => new Float32Array(Math.max(0, Math.round(seconds * p.sampleRate)))) });

/** Auswahl zuschneiden: nur `[start, end)` bleibt. */
export const crop = slice;

/** Verstärkung in dB auf `[start, end)` (ohne Bereich: alles). */
export function gain(p: Pcm, db: number, start = 0, end = Infinity): Pcm {
  const g = 10 ** (db / 20);
  const a = clampIdx(p, start);
  const b = Math.min(frames(p), end === Infinity ? frames(p) : clampIdx(p, end));
  return map(p, (c) => {
    const out = c.slice();
    for (let i = a; i < b; i++) out[i] *= g;
    return out;
  });
}

/** Verlauf 0 → 1 für `x` in 0…1: linear oder logarithmisch (60 dB, wie ein Pegelregler). */
export function curve(kind: FadeCurve, x: number): number {
  if (kind === 'linear') return x;
  const floor = 10 ** (-60 / 20);
  return (10 ** (-3 * (1 - x)) - floor) / (1 - floor);
}

/** Einblenden (Anfang der Auswahl leise) oder Ausblenden (Ende der Auswahl leise) über `[start, end)`. */
export function fade(p: Pcm, dir: 'in' | 'out', kind: FadeCurve, start: number, end: number): Pcm {
  const a = clampIdx(p, start);
  const b = Math.max(a + 1, clampIdx(p, end));
  return map(p, (c) => {
    const out = c.slice();
    for (let i = a; i < b && i < out.length; i++) {
      const x = (i - a) / (b - a - 1 || 1);
      out[i] *= curve(kind, dir === 'in' ? x : 1 - x);
    }
    return out;
  });
}

/** Größter Betrag aller Kanäle in `[start, end)`. */
export function peak(p: Pcm, start = 0, end = Infinity): number {
  const a = clampIdx(p, start);
  const b = end === Infinity ? frames(p) : clampIdx(p, end);
  let m = 0;
  for (const c of p.channels) for (let i = a; i < b; i++) m = Math.max(m, Math.abs(c[i]));
  return m;
}

export const toDb = (lin: number): number => (lin > 0 ? 20 * Math.log10(lin) : -Infinity);

/** Normalisieren auf `targetDb` (dBFS-Spitze) über `[start, end)` bzw. alles; Stille bleibt Stille. */
export function normalize(p: Pcm, targetDb = -1, start = 0, end = Infinity): Pcm {
  const m = peak(p, start, end);
  return m > 0 ? gain(p, targetDb - toDb(m), start, end) : p;
}

/** Mischt alle Kanäle zu je einem Min/Max-Paar je Block (Grundlage der Spitzen-Pyramide). */
export type PeakLevel = { block: number; min: Float32Array; max: Float32Array };
const BASE_BLOCK = 64;

/** Spitzen-Pyramide: Blöcke zu 64, 512, 4096 … Abtastwerten, Min/Max über alle Kanäle. Einmal je WAV berechnen und zwischenspeichern. */
export function buildPeaks(p: Pcm): PeakLevel[] {
  const n = frames(p);
  const len = Math.ceil(n / BASE_BLOCK);
  const min = new Float32Array(len);
  const max = new Float32Array(len);
  for (let b = 0; b < len; b++) {
    let lo = Infinity;
    let hi = -Infinity;
    const to = Math.min(n, (b + 1) * BASE_BLOCK);
    for (const c of p.channels) for (let i = b * BASE_BLOCK; i < to; i++) { if (c[i] < lo) lo = c[i]; if (c[i] > hi) hi = c[i]; }
    min[b] = lo === Infinity ? 0 : lo;
    max[b] = hi === -Infinity ? 0 : hi;
  }
  const levels: PeakLevel[] = [{ block: BASE_BLOCK, min, max }];
  while (levels[levels.length - 1].min.length > 1) {
    const prev = levels[levels.length - 1];
    const m = Math.ceil(prev.min.length / 8);
    const lo = new Float32Array(m);
    const hi = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      let a = Infinity;
      let b = -Infinity;
      for (let k = i * 8; k < Math.min(prev.min.length, i * 8 + 8); k++) { if (prev.min[k] < a) a = prev.min[k]; if (prev.max[k] > b) b = prev.max[k]; }
      lo[i] = a;
      hi[i] = b;
    }
    levels.push({ block: prev.block * 8, min: lo, max: hi });
  }
  return levels;
}

/** Min/Max je Pixel für den Ausschnitt `[startSec, startSec + spanSec)`; wählt die gröbste Stufe, die noch fein genug ist. */
export function peaksForView(levels: PeakLevel[], sampleRate: number, startSec: number, spanSec: number, pixels: number): { min: Float32Array; max: Float32Array } {
  const min = new Float32Array(pixels);
  const max = new Float32Array(pixels);
  const perPx = (spanSec * sampleRate) / pixels;
  let lv = levels[0];
  for (const l of levels) if (l.block <= Math.max(perPx, BASE_BLOCK)) lv = l;
  for (let x = 0; x < pixels; x++) {
    const a = Math.floor(((startSec * sampleRate + x * perPx)) / lv.block);
    const b = Math.max(a + 1, Math.ceil((startSec * sampleRate + (x + 1) * perPx) / lv.block));
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = Math.max(0, a); k < Math.min(lv.min.length, b); k++) { if (lv.min[k] < lo) lo = lv.min[k]; if (lv.max[k] > hi) hi = lv.max[k]; }
    min[x] = lo === Infinity ? 0 : lo;
    max[x] = hi === -Infinity ? 0 : hi;
  }
  return { min, max };
}
