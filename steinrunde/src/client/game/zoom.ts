// Automatic zoom of the table (ADR-006). Tiles live in logical cells of a fixed size on a plane;
// the plane is shown with one transform. This module only decides the zoom level – pure and testable.

/** Logical size of a tile, a cell (tile plus gap) and the border of the plane, in logical px. */
export const CELL = { tw: 56, th: 76, cw: 60, ch: 88, pad: 12 } as const;

export interface ZoomOpts {
  /** Smallest and largest tile width on screen (px). */
  minTw: number;
  maxTw: number;
  /** Factor between two zoom levels. */
  step?: number;
}

/** Extent of what lies on the table: used columns/rows (from 0) and the longest set. */
export interface Content {
  cols: number;
  rows: number;
  longest: number;
}

export interface Zoom {
  /** Index into levels(); 0 = largest. */
  idx: number;
  s: number;
  /** Cells visible at this level (the grid the player works in). */
  cols: number;
  rows: number;
  /** Offset of the plane inside the board (px, screen). */
  x: number;
  y: number;
  /** Even the smallest level does not show everything: the table scrolls vertically. */
  scroll: boolean;
  /** Columns at the smallest level: positions up to here are kept, beyond they are re-flowed. */
  cap: number;
}

export function levels(o: ZoomOpts): number[] {
  const step = o.step ?? 0.9;
  const max = o.maxTw / CELL.tw;
  const min = Math.min(max, o.minTw / CELL.tw);
  const out: number[] = [];
  for (let s = max; s > min * 1.0001; s *= step) out.push(s);
  out.push(min);
  return out;
}

export function gridAt(w: number, h: number, s: number): { cols: number; rows: number } {
  return {
    cols: Math.max(1, Math.floor((w / s - CELL.pad * 2) / CELL.cw)),
    rows: Math.max(1, Math.floor((h / s - CELL.pad * 2) / CELL.ch)),
  };
}

/** Free space the table keeps beyond the content: one free row to put a new set, one column. */
function fits(w: number, h: number, s: number, c: Content, extraCols: number, extraRows: number): boolean {
  const g = gridAt(w, h, s);
  const needCols = Math.max(c.cols + 1 + extraCols, c.longest, 3);
  const needRows = Math.max(c.rows + 1 + extraRows, 2);
  return g.cols >= needCols && g.rows >= needRows;
}

export function contentOf(sets: readonly { r: number; c: number; ids: readonly unknown[] }[]): Content {
  let cols = 0;
  let rows = 0;
  let longest = 0;
  for (const s of sets) {
    cols = Math.max(cols, s.c + s.ids.length);
    rows = Math.max(rows, s.r + 1);
    longest = Math.max(longest, s.ids.length);
  }
  return { cols, rows, longest };
}

/**
 * Picks the zoom level for a board of w×h px. Without `prev` the largest level that fits.
 * With `prev`: zooms out at once when the content no longer fits; zooms in only when the content
 * also fits with a reserve (+2 columns, +1 row) – `zoomIn` tells the caller to wait before doing it,
 * so the table does not pump while tiles are moved around.
 */
export function chooseZoom(w: number, h: number, content: Content, o: ZoomOpts, prev: number | null = null): { idx: number; zoomIn: boolean } {
  const L = levels(o);
  const last = L.length - 1;
  const fit = L.findIndex((s) => fits(w, h, s, content, 0, 0));
  if (fit < 0) return { idx: last, zoomIn: false };
  if (prev === null || prev < 0 || prev > last || fit >= prev) return { idx: fit, zoomIn: false };
  const roomy = L.findIndex((s) => fits(w, h, s, content, 2, 1));
  return roomy >= 0 && roomy < prev ? { idx: roomy, zoomIn: true } : { idx: prev, zoomIn: false };
}

/** Grid size and offset at level idx: the grid fills the board and is centred. */
export function zoomAt(w: number, h: number, content: Content, o: ZoomOpts, idx: number): Zoom {
  const L = levels(o);
  const i = Math.max(0, Math.min(L.length - 1, idx));
  const s = L[i];
  const g = gridAt(w, h, s);
  const scroll = i === L.length - 1 && !fits(w, h, s, content, 0, 0);
  const rows = scroll ? Math.max(g.rows, content.rows + 1) : g.rows;
  const planeW = (CELL.pad * 2 + g.cols * CELL.cw) * s;
  const planeH = (CELL.pad * 2 + rows * CELL.ch) * s;
  return {
    idx: i,
    s,
    cols: g.cols,
    rows,
    x: Math.max(0, (w - planeW) / 2),
    y: scroll ? 0 : Math.max(0, (h - planeH) / 2),
    scroll,
    cap: gridAt(w, h, L[L.length - 1]).cols,
  };
}
