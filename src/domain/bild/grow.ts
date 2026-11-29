import type { Rect } from './types';

/** Kleinstes Rechteck um beide. */
export function unionOf(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export const sameRect = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * Fläche vergrößern: `old` (RGBA, `ow`×`oh`) kommt an die Stelle (`ox`, `oy`) einer neuen Fläche `w`×`h`. Der Rest ist durchsichtig
 * oder – bei Masken (`gray` gesetzt) – undurchsichtig in diesem Grauwert (255 = sichtbar).
 */
export function growPixels(old: Uint8ClampedArray, ow: number, oh: number, ox: number, oy: number, w: number, h: number, gray: number | null = null): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  if (gray !== null) {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = out[i + 1] = out[i + 2] = gray;
      out[i + 3] = 255;
    }
  }
  for (let y = 0; y < oh; y++) {
    const ty = y + oy;
    if (ty < 0 || ty >= h) continue;
    const x0 = Math.max(0, -ox);
    const x1 = Math.min(ow, w - ox);
    if (x1 <= x0) continue;
    out.set(old.subarray((y * ow + x0) * 4, (y * ow + x1) * 4), (ty * w + x0 + ox) * 4);
  }
  return out;
}
