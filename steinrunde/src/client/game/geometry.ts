// Pixel geometry of the two tile zones (table grid and rack). Board and Rack measure themselves and
// register here; the drag engine reads it once at drag start and then works without layout reads.
import { useLayoutEffect, useState, type RefObject } from 'react';

export interface Metrics {
  cols: number;
  /** Cell width/height (tile plus gap). */
  cw: number;
  ch: number;
  /** Tile width/height. */
  tw: number;
  th: number;
  pad: number;
  /** Visible height of the zone. */
  viewH: number;
}

export interface ZoneGeo extends Metrics {
  /** The measured (scrolling) container. */
  el: HTMLElement;
  mark: HTMLElement | null;
  /** Zoom of the plane inside `el` and its offset (the board, ADR-006); 1 and 0 for the rack. */
  s: number;
  ox: number;
  oy: number;
}

export interface Geo {
  board: ZoneGeo | null;
  rack: ZoneGeo | null;
  /** Time the last drag ended – the click that follows a drop must not count as a tap. */
  dragEndedAt: number;
}

export const newGeo = (): Geo => ({ board: null, rack: null, dragEndedAt: 0 });

export function computeMetrics(width: number, height: number, ideal: number, minCols: number, maxCols: number, maxTw = 72): Metrics {
  const pad = width < 480 ? 6 : 10;
  const avail = Math.max(100, width - pad * 2);
  const cols = Math.max(minCols, Math.min(maxCols, Math.floor(avail / ideal)));
  const cw = avail / cols;
  const tw = Math.min(maxTw, Math.round(cw * 0.93 * 10) / 10);
  const th = Math.round(tw * 1.36);
  const ch = th + Math.max(6, Math.round(tw * 0.24));
  return { cols, cw, ch, tw, th, pad, viewH: height };
}

/** Top-left pixel position of a cell inside the zone. */
export const cellX = (m: Metrics, c: number): number => m.pad + c * m.cw + (m.cw - m.tw) / 2;
export const cellY = (m: Metrics, r: number): number => m.pad + r * m.ch;

/** Measures an element (and keeps measuring on resize). */
export function useMetrics(
  ref: RefObject<HTMLElement | null>,
  calc: (w: number, h: number) => Metrics,
  deps: readonly unknown[],
): Metrics | null {
  const [m, setM] = useState<Metrics | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      const next = calc(el.clientWidth, el.clientHeight);
      setM((old) => (old && old.cols === next.cols && old.tw === next.tw && old.viewH === next.viewH && old.cw === next.cw ? old : next));
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return m;
}

/** Cell under a viewport point, using a rect cached at drag start plus the live scroll offset. */
export function cellAt(g: ZoneGeo, rect: DOMRect, scrollTop: number, x: number, y: number): { c: number; r: number; frac: number } | null {
  if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
  const lx = (x - rect.left - g.ox) / g.s - g.pad;
  const ly = (y - rect.top + scrollTop - g.oy) / g.s - g.pad;
  const fc = lx / g.cw;
  const c = Math.max(0, Math.min(g.cols - 1, Math.floor(fc)));
  const r = Math.max(0, Math.floor(ly / g.ch));
  return { c, r, frac: Math.max(0, Math.min(1, fc - c)) };
}
