import type { Point, Rect } from './types';

/**
 * Auswahl als Maske über das ganze Dokument: ein Byte je Pixel (0 = nicht ausgewählt, 255 = ausgewählt, dazwischen weiche Kante).
 */
export type Mask = { w: number; h: number; data: Uint8Array };
export type MaskMode = 'replace' | 'add' | 'subtract' | 'intersect';

export const emptyMask = (w: number, h: number): Mask => ({ w, h, data: new Uint8Array(w * h) });

/** Rechteck aus zwei Punkten; `square` = gleich lange Seiten (⇧), `fromCenter` = `a` ist die Mitte (⌥). */
export function dragRect(a: Point, b: Point, square = false, fromCenter = false): Rect {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (square) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s;
    dy = Math.sign(dy || 1) * s;
  }
  if (fromCenter) return { x: a.x - Math.abs(dx), y: a.y - Math.abs(dy), w: Math.abs(dx) * 2, h: Math.abs(dy) * 2 };
  return { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
}

/** Rechteckige Auswahl (auf ganze Pixel gerundet, am Dokument beschnitten). */
export function rectMask(w: number, h: number, r: Rect): Mask {
  const m = emptyMask(w, h);
  const x0 = Math.max(0, Math.round(r.x));
  const y0 = Math.max(0, Math.round(r.y));
  const x1 = Math.min(w, Math.round(r.x + r.w));
  const y1 = Math.min(h, Math.round(r.y + r.h));
  for (let y = y0; y < y1; y++) m.data.fill(255, y * w + x0, y * w + Math.max(x0, x1));
  return m;
}

/** Elliptische Auswahl mit geglätteter Kante (Abdeckung aus dem Abstand der Pixelmitte zum Rand). */
export function ellipseMask(w: number, h: number, r: Rect): Mask {
  const m = emptyMask(w, h);
  const rx = r.w / 2;
  const ry = r.h / 2;
  if (rx <= 0 || ry <= 0) return m;
  const cx = r.x + rx;
  const cy = r.y + ry;
  const y0 = Math.max(0, Math.floor(r.y));
  const y1 = Math.min(h, Math.ceil(r.y + r.h));
  const x0 = Math.max(0, Math.floor(r.x));
  const x1 = Math.min(w, Math.ceil(r.x + r.w));
  const k = Math.min(rx, ry);
  for (let y = y0; y < y1; y++) {
    const ny = (y + 0.5 - cy) / ry;
    for (let x = x0; x < x1; x++) {
      const nx = (x + 0.5 - cx) / rx;
      // Näherung des Abstands zum Rand in Pixeln (positiv = außen).
      const d = (Math.sqrt(nx * nx + ny * ny) - 1) * k;
      const cover = Math.min(1, Math.max(0, 0.5 - d));
      if (cover > 0) m.data[y * w + x] = Math.round(cover * 255);
    }
  }
  return m;
}

/** Freie Auswahl (Lasso): Vieleck nach der Gerade-Ungerade-Regel, je Pixelmitte. */
export function polygonMask(w: number, h: number, pts: Point[]): Mask {
  const m = emptyMask(w, h);
  if (pts.length < 3) return m;
  const xs: number[] = [];
  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i];
      const b = pts[j];
      if ((a.y > py) !== (b.y > py)) xs.push(a.x + ((py - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(w, Math.ceil(xs[k + 1] - 0.5));
      if (to > from) m.data.fill(255, y * w + from, y * w + to);
    }
  }
  return m;
}

/** Verbindet zwei Auswahlen: neu, hinzufügen, abziehen oder Schnittmenge. */
export function combineMasks(base: Mask | null, next: Mask, mode: MaskMode): Mask {
  if (mode === 'replace') return next;
  // Ohne bestehende Auswahl: Hinzufügen = neue Auswahl; Abziehen und Schnittmenge ergeben nichts.
  if (!base) return mode === 'add' ? next : emptyMask(next.w, next.h);
  const out = emptyMask(base.w, base.h);
  const a = base.data;
  const b = next.data;
  for (let i = 0; i < a.length; i++) {
    if (mode === 'add') out.data[i] = Math.max(a[i], b[i]);
    else if (mode === 'subtract') out.data[i] = Math.max(0, a[i] - b[i]);
    else out.data[i] = Math.min(a[i], b[i]);
  }
  return out;
}

/** Kleinstes Rechteck um alle ausgewählten Pixel, oder `null` (leer). */
export function maskBounds(m: Mask): Rect | null {
  let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
  for (let y = 0; y < m.h; y++) {
    const row = y * m.w;
    let first = -1;
    let last = -1;
    for (let x = 0; x < m.w; x++) {
      if (m.data[row + x] > 0) {
        if (first < 0) first = x;
        last = x;
      }
    }
    if (first < 0) continue;
    x0 = Math.min(x0, first);
    x1 = Math.max(x1, last);
    y0 = Math.min(y0, y);
    y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export const maskEmpty = (m: Mask | null): boolean => !m || maskBounds(m) === null;

/** Alles auswählen (⌘A). */
export function fullMask(w: number, h: number): Mask {
  const m = emptyMask(w, h);
  m.data.fill(255);
  return m;
}

/** Wert der Maske an einem Dokumentpunkt (außerhalb 0). */
export function maskAt(m: Mask, x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  return ix < 0 || iy < 0 || ix >= m.w || iy >= m.h ? 0 : m.data[iy * m.w + ix];
}

/** Ein Kantenstück der Auswahl für die „laufenden Ameisen“ (waagerecht oder senkrecht). */
export type Edge = { x1: number; y1: number; x2: number; y2: number };

/**
 * Umriss der Auswahl (Schwelle 50 %) als zusammengefasste waagerechte und senkrechte Kantenstücke auf Pixelgrenzen.
 * Wird einmal je Auswahl berechnet; die Ameisen zeichnen nur diese Linien.
 */
export function maskEdges(m: Mask, threshold = 128): Edge[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && m.data[y * m.w + x] >= threshold;
  const edges: Edge[] = [];
  // Waagerechte Kanten zwischen Zeile y-1 und y.
  for (let y = 0; y <= m.h; y++) {
    let start = -1;
    for (let x = 0; x <= m.w; x++) {
      const edge = x < m.w && on(x, y) !== on(x, y - 1);
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) {
        edges.push({ x1: start, y1: y, x2: x, y2: y });
        start = -1;
      }
    }
  }
  // Senkrechte Kanten zwischen Spalte x-1 und x.
  for (let x = 0; x <= m.w; x++) {
    let start = -1;
    for (let y = 0; y <= m.h; y++) {
      const edge = y < m.h && on(x, y) !== on(x - 1, y);
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) {
        edges.push({ x1: x, y1: start, x2: x, y2: y });
        start = -1;
      }
    }
  }
  return edges;
}

/**
 * Maske auf eine Ebene übertragen: Ausschnitt `w`×`h` ab Dokumentpunkt (`ox`, `oy`) (Ebenenversatz). Außerhalb des Dokuments 0.
 */
export function maskForLayer(m: Mask, ox: number, oy: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const dx = Math.round(ox);
  const dy = Math.round(oy);
  for (let y = 0; y < h; y++) {
    const sy = y + dy;
    if (sy < 0 || sy >= m.h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x + dx;
      if (sx >= 0 && sx < m.w) out[y * w + x] = m.data[sy * m.w + sx];
    }
  }
  return out;
}

/** Ausgewählte Pixel löschen (Entf/⌫): Alpha × (1 − Auswahl). `rgba` und `sel` gehören zur selben Ebene. */
export function clearMasked(rgba: Uint8ClampedArray, sel: Uint8Array): void {
  for (let i = 0; i < sel.length; i++) {
    const s = sel[i];
    if (s === 0) continue;
    rgba[i * 4 + 3] = Math.round((rgba[i * 4 + 3] * (255 - s)) / 255);
  }
}

/** Nur die ausgewählten Pixel behalten (für „Ebene durch Kopie“, ⌘J mit Auswahl). */
export function keepMasked(rgba: Uint8ClampedArray, sel: Uint8Array): void {
  for (let i = 0; i < sel.length; i++) rgba[i * 4 + 3] = Math.round((rgba[i * 4 + 3] * sel[i]) / 255);
}
