import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SetCheck } from '../../shared/rules.ts';
import type { Cell, Side, TableLayout } from './layout.ts';
import { cellAt, cellX, cellY, type Geo, type Metrics } from './geometry.ts';
import { CELL, chooseZoom, contentOf, zoomAt, type ZoomOpts } from './zoom.ts';
import { PosTile, type Zone } from './PosTile.tsx';

export interface BoardProps {
  layout: TableLayout;
  geo: Geo;
  zoom: ZoomOpts;
  /** Grid the player works in: `wrap` = columns visible now, `cap` = columns at the smallest zoom. */
  onGrid(g: { cap: number; wrap: number }): void;
  checks: Map<string, SetCheck>;
  /** Highlight valid (green) and invalid (red) sets. */
  showState: boolean;
  fresh: ReadonlySet<number>;
  selected: ReadonlySet<number>;
  /** Jokers freed this turn (they glow until they are used again). */
  freed: ReadonlySet<number>;
  movable: (id: number) => boolean;
  /** Tiles are selected and may be put on the table: frames and cells are tap targets. */
  placing: boolean;
  onDown(e: React.PointerEvent<HTMLElement>, id: number, zone: Zone): void;
  onKey(e: React.KeyboardEvent<HTMLElement>, id: number, zone: Zone): void;
  onCell(cell: Cell, side: Side): void;
  onFrame(k: string): void;
  empty: string;
}

const ZOOM_IN_DELAY = 700;

/**
 * The table (ADR-006): tiles sit in logical cells of a fixed size on one plane; the plane is scaled
 * and centred with a single transform so that everything on the table stays visible. Zooming never
 * re-renders or moves a tile.
 */
export const Board = memo(function Board(p: BoardProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [level, setLevel] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((o) => (o && o.w === w && o.h === h ? o : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const content = useMemo(() => contentOf(p.layout.sets), [p.layout]);
  const choice = size ? chooseZoom(size.w, size.h, content, p.zoom, level) : null;
  // out (or the first time): at once; in: only after a calm moment (effect below)
  const idx = choice ? (choice.zoomIn && level !== null ? level : choice.idx) : 0;
  const z = size ? zoomAt(size.w, size.h, content, p.zoom, idx) : null;

  useEffect(() => {
    if (choice && !choice.zoomIn && choice.idx !== level) setLevel(choice.idx);
  });
  const wantIn = choice?.zoomIn ? choice.idx : null;
  useEffect(() => {
    if (wantIn === null) return;
    let t = 0;
    const tryIn = () => {
      // never zoom while a tile is being dragged
      if (document.body.classList.contains('is-dragging')) t = window.setTimeout(tryIn, 300);
      else setLevel(wantIn);
    };
    t = window.setTimeout(tryIn, ZOOM_IN_DELAY);
    return () => clearTimeout(t);
  }, [wantIn, content.cols, content.rows]);

  const m: Metrics | null = z && size ? { cols: z.cols, cw: CELL.cw, ch: CELL.ch, tw: CELL.tw, th: CELL.th, pad: CELL.pad, viewH: size.h } : null;

  const grid = useRef({ cap: 0, wrap: 0 });
  useEffect(() => {
    if (!z || !m || !boxRef.current) return;
    p.geo.board = { ...m, el: boxRef.current, mark: markRef.current, s: z.s, ox: z.x, oy: z.y };
    if (grid.current.cap !== z.cap || grid.current.wrap !== z.cols) {
      grid.current = { cap: z.cap, wrap: z.cols };
      p.onGrid(grid.current);
    }
  });
  useEffect(() => () => {
    p.geo.board = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const g = p.geo.board;
    if (!g || performance.now() - p.geo.dragEndedAt < 350) return;
    const t = e.target as HTMLElement;
    if (t.closest('[data-tid]')) return;
    const frame = t.closest<HTMLElement>('[data-frame]');
    if (frame && p.placing) return p.onFrame(frame.dataset.frame!);
    const el = boxRef.current!;
    const hit = cellAt(g, el.getBoundingClientRect(), el.scrollTop, e.clientX, e.clientY);
    if (hit) p.onCell({ r: hit.r, c: hit.c }, hit.frac < 0.5 ? 'before' : 'after');
  };

  return (
    <div
      className={`board${p.placing ? ' placing' : ''}${z?.scroll ? ' scroll' : ''}`}
      ref={boxRef}
      data-drop="board"
      data-zoom={z ? z.s.toFixed(3) : ''}
      onClick={onClick}
    >
      {z && m && (
        <div
          className="board-plane"
          style={{
            width: CELL.pad * 2 + z.cols * CELL.cw,
            height: CELL.pad * 2 + z.rows * CELL.ch,
            transform: `translate3d(${z.x.toFixed(1)}px, ${z.y.toFixed(1)}px, 0) scale(${z.s.toFixed(4)})`,
          }}
        >
          {p.layout.sets.map((s) => {
            const c = p.checks.get(s.k);
            const state = !p.showState || !c ? '' : !c.ok ? ' bad' : s.ids.some((id) => p.fresh.has(id)) ? ' good' : '';
            const w = (s.ids.length - 1) * m.cw + m.tw;
            return (
              <div
                key={s.k}
                className={`set-frame${state}`}
                data-frame={s.k}
                style={{ transform: `translate3d(${cellX(m, s.c)}px, ${cellY(m, s.r)}px, 0)`, width: w, height: m.th }}
                role={p.placing ? 'button' : undefined}
                tabIndex={p.placing ? 0 : undefined}
                aria-label={p.placing ? 'Ausgewählte Steine an diesen Satz anlegen' : undefined}
                onKeyDown={(e) => {
                  if (p.placing && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    p.onFrame(s.k);
                  }
                }}
              />
            );
          })}
          <div className="drop-mark" ref={markRef} aria-hidden="true" />
          {p.layout.sets.map((s) =>
            s.ids.map((id, i) => (
              <PosTile
                key={id}
                id={id}
                zone="board"
                x={cellX(m, s.c + i)}
                y={cellY(m, s.r)}
                movable={p.movable(id)}
                selected={p.selected.has(id)}
                fresh={p.fresh.has(id)}
                glow={p.freed.has(id)}
                note={p.freed.has(id) ? ', freier Joker – in diesem Zug wieder legen' : ''}
                onDown={p.onDown}
                onKey={p.onKey}
              />
            )),
          )}
        </div>
      )}
      {p.layout.sets.length === 0 && <p className="board-empty">{p.empty}</p>}
    </div>
  );
});
