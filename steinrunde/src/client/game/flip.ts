import { useLayoutEffect, useRef, type RefObject } from 'react';
import { motionReduced } from '../store.ts';

/**
 * FLIP animations for every tile with a data-tid attribute: after each render, tiles that moved
 * glide from their old place to the new one (transform only, GPU friendly).
 * - `from`: explicit start rect (e.g. where a dragged tile was released)
 * - `spawn`: start rect for tiles that just appeared (drawn from the bag, played by an opponent)
 */
export const flipHints = {
  from: new Map<number, DOMRect>(),
  spawn: new Map<number, DOMRect>(),
  stale: false,
};

export function markLayoutStale(): void {
  flipHints.stale = true;
}

export function useFlip(rootRef: RefObject<HTMLElement | null>): void {
  const prev = useRef(new Map<number, DOMRect>());
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduce = motionReduced();
    const next = new Map<number, DOMRect>();
    root.querySelectorAll<HTMLElement>('[data-tid]').forEach((el) => {
      const id = Number(el.dataset.tid);
      const r = el.getBoundingClientRect();
      next.set(id, r);
      if (reduce || r.width === 0) return;
      let from = flipHints.from.get(id);
      let spawn = false;
      if (!from && !flipHints.stale) from = prev.current.get(id);
      if (!from) {
        from = flipHints.spawn.get(id);
        spawn = !!from;
      }
      if (!from) return;
      const dx = from.left + from.width / 2 - (r.left + r.width / 2);
      const dy = from.top + from.height / 2 - (r.top + r.height / 2);
      const s = from.width / r.width;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(s - 1) < 0.01) return;
      const dist = Math.hypot(dx, dy);
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: spawn ? 0.35 : 1 },
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        ],
        {
          duration: spawn ? 560 : Math.min(420, 200 + dist * 0.35),
          easing: spawn ? 'cubic-bezier(.2,.8,.2,1)' : 'cubic-bezier(.25,1.1,.4,1)',
        },
      );
    });
    flipHints.from.clear();
    flipHints.spawn.clear();
    flipHints.stale = false;
    prev.current = next;
  });
}
