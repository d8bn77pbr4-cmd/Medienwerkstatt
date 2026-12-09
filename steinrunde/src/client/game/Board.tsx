import { memo, useEffect, useRef } from 'react';
import type { SetCheck } from '../../shared/rules.ts';
import { rowsUsed, type Cell, type Side, type TableLayout } from './layout.ts';
import { cellAt, cellX, cellY, computeMetrics, useMetrics, type Geo } from './geometry.ts';
import { PosTile, type Zone } from './PosTile.tsx';

export interface BoardProps {
  layout: TableLayout;
  geo: Geo;
  ideal: number;
  onCols(cols: number): void;
  checks: Map<string, SetCheck>;
  /** Highlight valid (green) and invalid (red) sets. */
  showState: boolean;
  fresh: ReadonlySet<number>;
  selected: number | null;
  movable: (id: number) => boolean;
  /** A tile is selected and may be put on the table: frames and cells are tap targets. */
  placing: boolean;
  onDown(e: React.PointerEvent<HTMLElement>, id: number, zone: Zone): void;
  onKey(e: React.KeyboardEvent<HTMLElement>, id: number, zone: Zone): void;
  onCell(cell: Cell, side: Side): void;
  onFrame(k: string): void;
  empty: string;
}

/** The table: a grid of cells, sets are horizontal blocks, every tile absolutely positioned. */
export const Board = memo(function Board(p: BoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const m = useMetrics(scrollRef, (w, h) => computeMetrics(w, h, p.ideal, 13, 30, 60), [p.ideal]);

  useEffect(() => {
    if (!m || !scrollRef.current) return;
    p.geo.board = { ...m, el: scrollRef.current, mark: markRef.current };
    p.onCols(m.cols);
  });
  useEffect(() => () => {
    p.geo.board = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = m ? Math.max(rowsUsed(p.layout) + 2, Math.ceil((m.viewH - m.pad * 2) / m.ch)) : 0;

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!m || performance.now() - p.geo.dragEndedAt < 350) return;
    const t = e.target as HTMLElement;
    if (t.closest('[data-tid]')) return;
    const frame = t.closest<HTMLElement>('[data-frame]');
    if (frame && p.placing) return p.onFrame(frame.dataset.frame!);
    const el = scrollRef.current!;
    const hit = cellAt({ ...m, el, mark: null }, el.getBoundingClientRect(), el.scrollTop, e.clientX, e.clientY);
    if (hit) p.onCell({ r: hit.r, c: hit.c }, hit.frac < 0.5 ? 'before' : 'after');
  };

  return (
    <div className={`board${p.placing ? ' placing' : ''}`} ref={scrollRef} data-drop="board" onClick={onClick}>
      {m && (
        <div
          className="board-inner"
          style={{
            height: m.pad * 2 + rows * m.ch,
            '--tw': `${m.tw}px`,
            '--th': `${m.th}px`,
            '--cw': `${m.cw}px`,
            '--ch': `${m.ch}px`,
            '--pad': `${m.pad}px`,
          } as React.CSSProperties}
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
                aria-label={p.placing ? 'Ausgewählten Stein an diesen Satz anlegen' : undefined}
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
                selected={p.selected === id}
                fresh={p.fresh.has(id)}
                onDown={p.onDown}
                onKey={p.onKey}
              />
            )),
          )}
          {p.layout.sets.length === 0 && <p className="board-empty">{p.empty}</p>}
        </div>
      )}
    </div>
  );
});
