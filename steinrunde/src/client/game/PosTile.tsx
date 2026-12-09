import { memo, useLayoutEffect, useRef } from 'react';
import { TileFace, tileClass, tileLabel } from '../ui/Tile.tsx';
import { motionReduced } from '../store.ts';
import { EASE, takeHint } from './motion.ts';

export type Zone = 'board' | 'rack';

export interface PosTileProps {
  id: number;
  zone: Zone;
  x: number;
  y: number;
  movable: boolean;
  selected?: boolean;
  /** Own tile placed on the table this turn. */
  fresh?: boolean;
  /** Highlighted (just drawn at turn start, or a freed joker). */
  glow?: boolean;
  /** Extra text for screen readers. */
  note?: string;
  onDown(e: React.PointerEvent<HTMLElement>, id: number, zone: Zone): void;
  onKey(e: React.KeyboardEvent<HTMLElement>, id: number, zone: Zone): void;
}

/**
 * A tile at a fixed pixel position inside its zone. Moving it is a transform; the move itself is
 * animated with the Web Animations API (compositor only). Nothing is measured unless the tile has
 * an enter hint (it was dropped, drawn or played by someone else) – no global FLIP pass.
 */
export const PosTile = memo(function PosTile(p: PosTileProps) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const prev = last.current;
    last.current = { x: p.x, y: p.y };
    const hint = takeHint(p.id);
    if (motionReduced()) return;
    const to = `translate3d(${p.x}px, ${p.y}px, 0)`;
    let from: string | null = null;
    let duration = 190;
    let delay = 0;
    if (hint) {
      // the parent may be zoomed (the table plane): convert screen px into its own px
      const parent = el.parentElement!;
      const box = parent.getBoundingClientRect();
      const ps = box.width / (parent.offsetWidth || box.width) || 1;
      const s = hint.box.width / ((el.offsetWidth || hint.box.width) * ps);
      from = `translate3d(${(hint.box.left - box.left) / ps}px, ${(hint.box.top - box.top) / ps}px, 0) scale(${s.toFixed(3)})`;
      duration = 260;
      delay = hint.delay;
    } else if (prev && (prev.x !== p.x || prev.y !== p.y)) {
      const running = el.getAnimations();
      from = running.length ? getComputedStyle(el).transform : `translate3d(${prev.x}px, ${prev.y}px, 0)`;
    }
    if (!from) return;
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([{ transform: from }, { transform: to }], { duration, delay, easing: EASE, fill: 'backwards' });
  }, [p.x, p.y, p.id]);

  const cls = `${p.movable ? ' can-drag' : ''}${p.selected ? ' selected' : ''}${p.fresh ? ' fresh' : ''}${p.glow ? ' drawn' : ''}`;
  return (
    <div
      ref={ref}
      className={tileClass(p.id, ` pos${cls}`)}
      style={{ transform: `translate3d(${p.x}px, ${p.y}px, 0)` }}
      data-tid={p.id}
      data-zone={p.zone}
      role="button"
      tabIndex={0}
      aria-label={`${tileLabel(p.id)}${p.zone === 'rack' ? ' (Bank)' : ''}${p.note ?? ''}`}
      aria-pressed={!!p.selected}
      onPointerDown={(e) => p.onDown(e, p.id, p.zone)}
      onKeyDown={(e) => p.onKey(e, p.id, p.zone)}
    >
      <TileFace id={p.id} />
    </div>
  );
});
