import type { Point, Rect } from './types';

export const BRUSH_MIN = 1;
export const BRUSH_MAX = 1000;

/** Abstand der Stempel: 25 % des Durchmessers wie die Voreinstellung in Photoshop, mindestens 1 px. */
export const brushSpacing = (size: number): number => Math.max(1, size * 0.25);

/**
 * Stempel entlang einer Strecke (glatter Strich statt Lücken bei schneller Bewegung). `carry` = Weg seit dem letzten Stempel.
 * Gibt die Stempelpunkte und den neuen Rest zurück.
 */
export function stampsAlong(from: Point, to: Point, spacing: number, carry: number): { points: Point[]; carry: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const points: Point[] = [];
  if (len === 0) return { points, carry };
  let d = spacing - carry;
  while (d <= len) {
    points.push({ x: from.x + (dx * d) / len, y: from.y + (dy * d) / len });
    d += spacing;
  }
  return { points, carry: len - (d - spacing) };
}

/**
 * Deckung der Pinselspitze im Abstand `dist` (px) von der Mitte bei Radius `radius` und Härte 0–1: innen voll, außen weich
 * auslaufend (glatte Stufe); Härte 100 % mit 1 px geglätteter Kante.
 */
export function tipAlpha(dist: number, radius: number, hardness: number): number {
  if (radius <= 0) return 0;
  if (hardness >= 0.999) return Math.min(1, Math.max(0, radius - dist + 0.5));
  if (dist >= radius) return 0;
  const inner = radius * Math.max(0, hardness);
  if (dist <= inner) return 1;
  const t = (dist - inner) / (radius - inner);
  return 1 - t * t * (3 - 2 * t);
}

/** Spitze als Alphawerte (0–255), quadratisch mit Kantenlänge ⌈size⌉ (+1 bei weicher Kante ungerader Größen). */
export function renderTip(size: number, hardness: number): { side: number; alpha: Uint8ClampedArray } {
  const side = Math.max(1, Math.ceil(size));
  const r = size / 2;
  const c = side / 2;
  const alpha = new Uint8ClampedArray(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) alpha[y * side + x] = Math.round(tipAlpha(Math.hypot(x + 0.5 - c, y + 0.5 - c), r, hardness) * 255);
  }
  return { side, alpha };
}

/** Rechteck, das ein Stempel bei `p` berührt. */
export function dabRect(p: Point, size: number): Rect {
  const r = size / 2 + 1;
  return { x: Math.floor(p.x - r), y: Math.floor(p.y - r), w: Math.ceil(r * 2) + 1, h: Math.ceil(r * 2) + 1 };
}

/**
 * Pinselgröße mit „[“ und „]“: in Schritten wie Photoshop (bis 10 px je 1, bis 100 px je 10, bis 200 px je 25, bis 300 px je 50,
 * darüber je 100). Zwischenwerte rasten auf den nächsten Schritt.
 */
export function stepBrushSize(size: number, dir: 1 | -1): number {
  const step = (s: number) => (s < 10 ? 1 : s < 100 ? 10 : s < 200 ? 25 : s < 300 ? 50 : 100);
  let next: number;
  if (dir > 0) {
    const st = step(size);
    next = Math.floor(size / st) * st + st;
  } else {
    const st = step(size - 1);
    next = Math.ceil(size / st) * st - st;
  }
  return Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, Math.round(next)));
}

/** Härte mit ⇧[ / ⇧]: in 25-%-Schritten. */
export function stepHardness(h: number, dir: 1 | -1): number {
  const next = dir > 0 ? Math.floor(h * 4 + 1e-9) / 4 + 0.25 : Math.ceil(h * 4 - 1e-9) / 4 - 0.25;
  return Math.min(1, Math.max(0, next));
}
