import { memo, useEffect, useRef } from 'react';
import { slotsUsed, type Side, type Slots } from './rack.ts';
import { cellAt, cellX, cellY, computeMetrics, useMetrics, type Geo } from './geometry.ts';
import { PosTile, type Zone } from './PosTile.tsx';

export interface RackProps {
  slots: Slots;
  geo: Geo;
  ideal: number;
  onCols(cols: number): void;
  selected: number | null;
  drawn: number | null;
  onDown(e: React.PointerEvent<HTMLElement>, id: number, zone: Zone): void;
  onKey(e: React.KeyboardEvent<HTMLElement>, id: number, zone: Zone): void;
  onSlot(slot: number, side: Side): void;
}

/** The player's own rack: numbered slots on two (or more) ledges, gaps allowed. */
export const Rack = memo(function Rack(p: RackProps) {
  const ref = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const m = useMetrics(ref, (w, h) => computeMetrics(w, h, p.ideal, 10, 30, 64), [p.ideal]);

  useEffect(() => {
    if (!m || !ref.current) return;
    p.geo.rack = { ...m, el: ref.current, mark: markRef.current };
    p.onCols(m.cols);
  });
  useEffect(() => () => {
    p.geo.rack = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = m ? Math.max(2, Math.ceil(slotsUsed(p.slots) / m.cols)) : 2;

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!m || performance.now() - p.geo.dragEndedAt < 350) return;
    if ((e.target as HTMLElement).closest('[data-tid]')) return;
    const el = ref.current!;
    const hit = cellAt({ ...m, el, mark: null }, el.getBoundingClientRect(), el.scrollTop, e.clientX, e.clientY);
    if (hit) p.onSlot(hit.r * m.cols + hit.c, hit.frac < 0.5 ? 'before' : 'after');
  };

  return (
    <div className="rack" ref={ref} data-drop="rack" onClick={onClick}>
      {m && (
        <div
          className="rack-inner"
          style={{
            height: m.pad * 2 + rows * m.ch,
            '--tw': `${m.tw}px`,
            '--th': `${m.th}px`,
            '--row': `${m.ch}px`,
            '--pad': `${m.pad}px`,
          } as React.CSSProperties}
        >
          <div className="drop-mark" ref={markRef} aria-hidden="true" />
          {[...p.slots].map(([id, s]) => (
            <PosTile
              key={id}
              id={id}
              zone="rack"
              x={cellX(m, s % m.cols)}
              y={cellY(m, Math.floor(s / m.cols))}
              movable
              selected={p.selected === id}
              drawn={p.drawn === id}
              onDown={p.onDown}
              onKey={p.onKey}
            />
          ))}
        </div>
      )}
    </div>
  );
});
