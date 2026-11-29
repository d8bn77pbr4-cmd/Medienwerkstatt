import type { LayerTransform, Point, Rect } from './types';

/** Affine Matrix wie `CanvasRenderingContext2D.setTransform(a, b, c, d, e, f)`: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m1 · m2`: erst `m2`, dann `m1`. */
export function multiply(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}

export const applyMatrix = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

export function invert(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

const rad = (deg: number) => (deg * Math.PI) / 180;
export const rotate = (p: Point, deg: number): Point => {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

/** Matrix: um `c0` skalieren (`sx`, `sy`, auch negativ = spiegeln), um `rot` Grad drehen, dann Mitte nach `c1` setzen. */
export function around(c0: Point, c1: Point, sx: number, sy: number, rot: number): Matrix {
  const c = Math.cos(rad(rot));
  const s = Math.sin(rad(rot));
  const a = c * sx;
  const b = s * sx;
  const cc = -s * sy;
  const d = c * sy;
  return [a, b, cc, d, c1.x - (a * c0.x + cc * c0.y), c1.y - (b * c0.x + d * c0.y)];
}

export const rectCorners = (r: Rect): Point[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.w, y: r.y },
  { x: r.x + r.w, y: r.y + r.h },
  { x: r.x, y: r.y + r.h },
];

/** Umfassendes Rechteck von Punkten. */
export function boundsOf(pts: Point[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Matrix einer gespeicherten Transformation um die Mitte `center` des unveränderten Rahmens (identisch = `null`). */
export const layerMatrix = (tf: LayerTransform | undefined, center: Point): Matrix | null => (tf ? around(center, center, tf.sx, tf.sy, tf.rot) : null);

/** Kleinstes Rechteck um alle Pixel mit Deckung (RGBA, `w`×`h`); `null`, wenn die Ebene leer ist. */
export function contentBounds(rgba: Uint8ClampedArray, w: number, h: number): Rect | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (rgba[row + x * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ---------- Frei transformieren ----------

export type TransformHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type TransformHit = TransformHandle | 'rotate' | 'move';

/**
 * Zustand beim Frei transformieren: `box` = unveränderter Rahmen der Ebene im Dokument (zu Beginn), `cx`/`cy` = Mitte im Dokument jetzt,
 * `sx`/`sy` = Skalierung (negativ = gespiegelt), `rot` = Drehung in Grad (im Uhrzeigersinn, y zeigt nach unten).
 */
export type TransformState = { box: Rect; cx: number; cy: number; sx: number; sy: number; rot: number };

export const boxCenter = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export function startTransform(box: Rect, tf?: LayerTransform): TransformState {
  const c = boxCenter(box);
  return { box, cx: c.x, cy: c.y, sx: tf?.sx ?? 1, sy: tf?.sy ?? 1, rot: tf?.rot ?? 0 };
}

/** Matrix Dokument→Dokument des Zustands (vom unveränderten Rahmen zum jetzigen). */
export const stateMatrix = (s: TransformState): Matrix => around(boxCenter(s.box), { x: s.cx, y: s.cy }, s.sx, s.sy, s.rot);

/** Ecken des gedrehten Rahmens: links oben, rechts oben, rechts unten, links unten. */
export const stateCorners = (s: TransformState): Point[] => {
  const m = stateMatrix(s);
  return rectCorners(s.box).map((p) => applyMatrix(m, p));
};

const SIGN: Record<TransformHandle, [number, number]> = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };

/** Position eines Griffs im Dokument. */
export function handlePoint(s: TransformState, h: TransformHandle): Point {
  const [hx, hy] = SIGN[h];
  const local = { x: (hx * s.box.w * s.sx) / 2, y: (hy * s.box.h * s.sy) / 2 };
  const r = rotate(local, s.rot);
  return { x: s.cx + r.x, y: s.cy + r.y };
}

export const HANDLES: TransformHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Punkt in das (gedrehte, skalierte) Koordinatensystem des Rahmens: Ursprung = Mitte, Einheit = Dokument-Pixel. */
const toLocal = (s: TransformState, p: Point): Point => rotate({ x: p.x - s.cx, y: p.y - s.cy }, -s.rot);

/** Ist der Punkt im Rahmen (Drehung berücksichtigt)? */
export function insideState(s: TransformState, p: Point): boolean {
  const u = toLocal(s, p);
  return Math.abs(u.x) <= Math.abs(s.box.w * s.sx) / 2 && Math.abs(u.y) <= Math.abs(s.box.h * s.sy) / 2;
}

/**
 * Was liegt unter dem Zeiger? Griffe (Toleranz `tol` Dokument-Pixel), außerhalb nahe am Rahmen = Drehen, innen = Verschieben.
 * `rotateZone` = Breite des Drehbereichs außerhalb der Griffe.
 */
export function hitTransform(s: TransformState, p: Point, tol: number, rotateZone = tol * 4): TransformHit | null {
  for (const h of HANDLES) {
    const hp = handlePoint(s, h);
    if (Math.abs(hp.x - p.x) <= tol && Math.abs(hp.y - p.y) <= tol) return h;
  }
  if (insideState(s, p)) return 'move';
  const u = toLocal(s, p);
  const hw = Math.abs(s.box.w * s.sx) / 2;
  const hh = Math.abs(s.box.h * s.sy) / 2;
  const dx = Math.max(0, Math.abs(u.x) - hw);
  const dy = Math.max(0, Math.abs(u.y) - hh);
  return Math.hypot(dx, dy) <= rotateZone ? 'rotate' : null;
}

export type DragOptions = {
  /** Seitenverhältnis halten (Ecken und Kanten skalieren beide Achsen gleich). */
  proportional: boolean;
  /** ⌥: von der Mitte aus. */
  fromCenter: boolean;
  /** ⇧ beim Drehen: in 15°-Schritten. */
  snap: boolean;
};

const MIN_SCALE = 0.001;
const nonZero = (v: number) => (Math.abs(v) < MIN_SCALE ? (v < 0 ? -MIN_SCALE : MIN_SCALE) : v);

/** Zustand nach dem Ziehen eines Griffs: `start` = Zustand beim Drücken, `p` = Zeiger jetzt. Gegenüberliegende Seite bleibt stehen (⌥: die Mitte). */
export function dragHandle(start: TransformState, h: TransformHandle, p: Point, o: DragOptions): TransformState {
  const [hx, hy] = SIGN[h];
  const { box } = start;
  const u = toLocal(start, p);
  // Ankerpunkt (gegenüber) in Rahmenkoordinaten (ohne Skalierung) und im skalierten Rahmensystem.
  const va = o.fromCenter ? { x: 0, y: 0 } : { x: (-hx * box.w) / 2, y: (-hy * box.h) / 2 };
  const as = { x: va.x * start.sx, y: va.y * start.sy };
  const span = (n: number) => (o.fromCenter ? n / 2 : n);
  let sx = start.sx;
  let sy = start.sy;
  if (hx !== 0) sx = nonZero((u.x - as.x) / (hx * span(box.w)));
  if (hy !== 0) sy = nonZero((u.y - as.y) / (hy * span(box.h)));
  if (o.proportional) {
    const kx = hx !== 0 ? sx / start.sx : NaN;
    const ky = hy !== 0 ? sy / start.sy : NaN;
    const k = Number.isNaN(kx) ? ky : Number.isNaN(ky) ? kx : Math.abs(kx) >= Math.abs(ky) ? kx : ky;
    sx = nonZero(start.sx * k);
    sy = nonZero(start.sy * k);
  }
  // Der Anker bleibt im Dokument stehen.
  const anchorDoc = { x: start.cx, y: start.cy };
  if (!o.fromCenter) {
    const r = rotate(as, start.rot);
    anchorDoc.x += r.x;
    anchorDoc.y += r.y;
  }
  const off = rotate({ x: va.x * sx, y: va.y * sy }, start.rot);
  return { ...start, sx, sy, cx: anchorDoc.x - off.x, cy: anchorDoc.y - off.y };
}

/** Drehen: Winkel zwischen Mitte→Startpunkt und Mitte→Zeiger kommt zur Startdrehung; `snap` rastet auf 15° ein. */
export function dragRotate(start: TransformState, from: Point, p: Point, snap: boolean): TransformState {
  const a0 = Math.atan2(from.y - start.cy, from.x - start.cx);
  const a1 = Math.atan2(p.y - start.cy, p.x - start.cx);
  let rot = start.rot + ((a1 - a0) * 180) / Math.PI;
  if (snap) rot = Math.round(rot / 15) * 15;
  rot = ((((rot + 180) % 360) + 360) % 360) - 180;
  return { ...start, rot };
}

export const dragMove = (start: TransformState, dx: number, dy: number): TransformState => ({ ...start, cx: start.cx + dx, cy: start.cy + dy });

/** Breite, Höhe (px) und Winkel (Grad) für die Optionsleiste. */
export const stateSize = (s: TransformState) => ({ w: Math.abs(s.box.w * s.sx), h: Math.abs(s.box.h * s.sy), angle: s.rot });

/** Breite/Höhe in px setzen (Vorzeichen bleibt); mit `keep` ändert sich die andere Achse im gleichen Verhältnis. */
export function setSize(s: TransformState, which: 'w' | 'h', value: number, keep: boolean): TransformState {
  const v = Math.max(1, value);
  const sign = (n: number) => (n < 0 ? -1 : 1);
  if (which === 'w') {
    const k = v / Math.abs(s.box.w * s.sx);
    return { ...s, sx: sign(s.sx) * (v / s.box.w), sy: keep ? s.sy * k : s.sy };
  }
  const k = v / Math.abs(s.box.h * s.sy);
  return { ...s, sy: sign(s.sy) * (v / s.box.h), sx: keep ? s.sx * k : s.sx };
}

/** Gespeicherte Transformation aus dem Zustand (`undefined` = Grundzustand). */
export function toLayerTransform(s: TransformState): LayerTransform | undefined {
  const rot = Math.round(s.rot * 1000) / 1000;
  const sx = Math.round(s.sx * 10000) / 10000;
  const sy = Math.round(s.sy * 10000) / 10000;
  return sx === 1 && sy === 1 && rot === 0 ? undefined : { sx, sy, rot };
}

/** Hat sich der Zustand gegenüber dem Start geändert? */
export const stateChanged = (a: TransformState, b: TransformState): boolean =>
  Math.abs(a.cx - b.cx) > 1e-6 || Math.abs(a.cy - b.cy) > 1e-6 || Math.abs(a.sx - b.sx) > 1e-9 || Math.abs(a.sy - b.sy) > 1e-9 || Math.abs(a.rot - b.rot) > 1e-9;
