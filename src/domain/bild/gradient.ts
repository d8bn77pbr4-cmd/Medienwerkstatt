import { blendOver, type RGBA } from './color';
import type { Point } from './types';

export type GradientKind = 'linear' | 'radial';

/**
 * Lage eines Punkts im Verlauf von `a` nach `b`, 0–1. Linear: Projektion auf die Strecke; radial: Abstand von `a` im Verhältnis
 * zum Radius |ab|. Vor dem Anfang 0, hinter dem Ende 1 (wie Photoshop). Gleiche Punkte: überall 1.
 */
export function gradientT(kind: GradientKind, a: Point, b: Point, p: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return 1;
  const t = kind === 'linear' ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : Math.sqrt(((p.x - a.x) ** 2 + (p.y - a.y) ** 2) / len2);
  return Math.min(1, Math.max(0, t));
}

export function lerpColor(c0: RGBA, c1: RGBA, t: number): RGBA {
  return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t, c0[3] + (c1[3] - c0[3]) * t];
}

/**
 * Verlauf in eine Ebene (`w`×`h`, Versatz `ox`/`oy` im Dokument) malen: `a`/`b` in Dokument-Koordinaten, Farben mit Alpha 0–1,
 * Deckkraft 0–1, beschränkt auf die Auswahl `sel` (gleiche Ebene). Abtastung in der Pixelmitte.
 */
export function renderGradient(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  o: { ox: number; oy: number; kind: GradientKind; a: Point; b: Point; from: RGBA; to: RGBA; opacity: number; sel?: Uint8Array | null },
): void {
  const p = { x: 0, y: 0 };
  for (let y = 0; y < h; y++) {
    p.y = y + 0.5 + o.oy;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const s = o.sel ? o.sel[i] / 255 : 1;
      if (s === 0) continue;
      p.x = x + 0.5 + o.ox;
      const c = lerpColor(o.from, o.to, gradientT(o.kind, o.a, o.b, p));
      blendOver(rgba, i * 4, c[0], c[1], c[2], c[3] * o.opacity * s);
    }
  }
}

/** ⇧ beim Ziehen: Richtung auf 45°-Schritte einrasten. */
export function snap45(a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return b;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
}
