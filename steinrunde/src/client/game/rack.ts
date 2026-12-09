// The player's own rack: tiles sit in numbered slots (row-major, the number of columns depends on the
// screen). Gaps are allowed, nothing is ever re-sorted automatically. Purely personal: stored in the
// browser, never sent to the server.
import { face, isJoker } from '../../shared/tiles.ts';

export type Slots = Map<number, number>;
export type Side = 'before' | 'after';

const sortKey = (by: 'value' | 'color') => (id: number): number => {
  if (isJoker(id)) return 10_000 + id;
  const f = face(id);
  return by === 'value' ? f.value * 10 + f.color : f.color * 100 + f.value;
};

/** Slots for the current rack: keeps saved places, new tiles go behind the last used slot. */
export function reconcileRack(rack: readonly number[], saved: Slots | null): Slots {
  const out: Slots = new Map();
  const taken = new Set<number>();
  if (saved) {
    for (const id of rack) {
      const s = saved.get(id);
      if (s === undefined || s < 0 || taken.has(s)) continue;
      out.set(id, s);
      taken.add(s);
    }
  }
  const fresh = rack.filter((id) => !out.has(id));
  if (out.size === 0) fresh.sort((a, b) => sortKey('color')(a) - sortKey('color')(b));
  let next = taken.size ? Math.max(...taken) + 1 : 0;
  for (const id of fresh) {
    while (taken.has(next)) next++;
    out.set(id, next);
    taken.add(next);
  }
  return out;
}

/**
 * Drops a tile on slot `target`. A free slot takes it as is. On an occupied slot the tile is put in
 * before (or after) that tile and the neighbours move one slot to the right up to the next gap.
 */
export function dropOnRack(slots: Slots, id: number, target: number, side: Side = 'before'): Slots {
  const out: Slots = new Map(slots);
  out.delete(id);
  const byslot = new Map<number, number>();
  for (const [tid, s] of out) byslot.set(s, tid);
  let at = Math.max(0, target);
  if (!byslot.has(at)) {
    out.set(id, at);
    return out;
  }
  if (side === 'after') at++;
  // shift the block starting at `at` one slot to the right until a gap swallows it
  let end = at;
  while (byslot.has(end)) end++;
  for (let s = end - 1; s >= at; s--) out.set(byslot.get(s)!, s + 1);
  out.set(id, at);
  return out;
}

/** Explicit sorting on request: 777 (numbers) or 789 (colours, a gap between colours if it fits). */
export function sortRack(rack: readonly number[], by: 'value' | 'color', cols: number): Slots {
  const sorted = [...rack].sort((a, b) => sortKey(by)(a) - sortKey(by)(b));
  const out: Slots = new Map();
  if (by === 'value') {
    sorted.forEach((id, i) => out.set(id, i));
    return out;
  }
  const groups: number[][] = [];
  for (const id of sorted) {
    const g = isJoker(id) ? 4 : face(id).color;
    const last = groups.at(-1);
    if (last && (isJoker(last[0]) ? 4 : face(last[0]).color) === g) last.push(id);
    else groups.push([id]);
  }
  const withGaps = groups.reduce((n, g) => n + g.length + 1, -1);
  const capacity = Math.max(2, Math.ceil(rack.length / cols)) * cols;
  let slot = 0;
  for (const g of groups) {
    for (const id of g) out.set(id, slot++);
    if (withGaps <= capacity) slot++;
  }
  return out;
}

export function slotsUsed(slots: Slots): number {
  let max = -1;
  for (const s of slots.values()) max = Math.max(max, s);
  return max + 1;
}

export const slotsToRecord = (s: Slots): Record<number, number> => Object.fromEntries(s);
export const slotsFromRecord = (r: Record<string, number> | null | undefined): Slots | null =>
  r && typeof r === 'object'
    ? new Map(Object.entries(r).filter(([k, v]) => Number.isInteger(Number(k)) && Number.isInteger(v)).map(([k, v]) => [Number(k), v]))
    : null;
