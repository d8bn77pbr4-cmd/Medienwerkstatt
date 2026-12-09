// Enter hints: where a tile should fly in from the next time it is laid out (bag, an opponent's
// seat, or the spot where a dragged tile was released). Positioned tiles consume them once; stale
// hints expire, so a tile never jumps from an old place later (see ADR-005).
import { motionReduced } from '../store.ts';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface Hint {
  box: Box;
  delay: number;
  at: number;
}

const hints = new Map<number, Hint>();
const MAX_AGE = 1200;

export function setHint(id: number, box: Box, delay = 0): void {
  hints.set(id, { box: { left: box.left, top: box.top, width: box.width, height: box.height }, delay, at: performance.now() });
}

export function takeHint(id: number): { box: Box; delay: number } | null {
  const h = hints.get(id);
  if (!h) return null;
  hints.delete(id);
  return performance.now() - h.at > MAX_AGE ? null : h;
}

export function hasHint(id: number): boolean {
  return hints.has(id);
}

export function dropHint(id: number): void {
  hints.delete(id);
}

/** Tiles that appear from `box` (bag or seat), slightly staggered so a deal looks like a deal. */
export function spawnFrom(ids: readonly number[], box: Box | null | undefined, stagger = 0): void {
  if (!box || motionReduced()) return;
  ids.forEach((id, i) => setHint(id, box, Math.min(i * stagger, 600)));
}

export const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Short haptic feedback – only after the user has interacted (browsers refuse it before). */
export function buzz(pattern: number | number[]): void {
  if ((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive === false) return;
  navigator.vibrate?.(pattern);
}
