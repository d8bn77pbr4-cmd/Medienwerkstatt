import { face, isJoker, MAX_VALUE } from './tiles.ts';

export type SetKind = 'group' | 'run';

export interface SetCheck {
  ok: boolean;
  kind: SetKind | null;
  /** Tile ids in display order (runs ascending, jokers at the position they fill). */
  order: number[];
  /** Value each tile in `order` stands for, jokers included. */
  values: number[];
  points: number;
  /** Short German explanation when the set is invalid. */
  reason: string;
}

export const MIN_SET = 3;
export const MAX_GROUP = 4;
export const MAX_RUN = MAX_VALUE;

const fail = (ids: readonly number[], reason: string): SetCheck => ({
  ok: false,
  kind: null,
  order: [...ids],
  values: [],
  points: 0,
  reason,
});

function wrapValue(v: number): number {
  return ((((v - 1) % MAX_VALUE) + MAX_VALUE) % MAX_VALUE) + 1;
}

function asGroup(ids: readonly number[]): SetCheck | null {
  if (ids.length < MIN_SET || ids.length > MAX_GROUP) return null;
  const real = ids.filter((id) => !isJoker(id));
  if (real.length === 0) return null;
  const value = face(real[0]).value;
  const colors = new Set<number>();
  for (const id of real) {
    const f = face(id);
    if (f.value !== value || colors.has(f.color)) return null;
    colors.add(f.color);
  }
  const order = [...real].sort((a, b) => face(a).color - face(b).color).concat(ids.filter(isJoker));
  return { ok: true, kind: 'group', order, values: order.map(() => value), points: value * ids.length, reason: '' };
}

/** Run that keeps the order the player laid the tiles in. */
function asRunInOrder(ids: readonly number[], allowWrap: boolean): SetCheck | null {
  const first = ids.findIndex((id) => !isJoker(id));
  if (first < 0) return null;
  const color = face(ids[first]).color;
  const start = face(ids[first]).value - first;
  const values: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    const raw = start + i;
    let v: number;
    if (allowWrap) v = wrapValue(raw);
    else {
      if (raw < 1 || raw > MAX_VALUE) return null;
      v = raw;
    }
    if (!isJoker(ids[i])) {
      const f = face(ids[i]);
      if (f.color !== color || f.value !== v) return null;
    }
    values.push(v);
  }
  return { ok: true, kind: 'run', order: [...ids], values, points: values.reduce((s, v) => s + v, 0), reason: '' };
}

/**
 * Run from the multiset of tiles. Without wrap, jokers fill interior gaps first, then extend
 * the high end, then the low end. With wrap the first valid start on the 13-cycle is used.
 */
function asRunAnyOrder(ids: readonly number[], allowWrap: boolean): SetCheck | null {
  const real = ids.filter((id) => !isJoker(id));
  const jokers = ids.filter(isJoker);
  if (real.length === 0) return null;
  const color = face(real[0]).color;
  if (real.some((id) => face(id).color !== color)) return null;
  const vals = real.map((id) => face(id).value);
  if (new Set(vals).size !== vals.length) return null;
  const total = ids.length;

  let arc: number[] | null = null;
  if (!allowWrap) {
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const gaps = hi - lo + 1 - real.length;
    if (gaps > jokers.length) return null;
    let rest = jokers.length - gaps;
    const newHi = Math.min(MAX_VALUE, hi + rest);
    rest -= newHi - hi;
    const newLo = lo - rest;
    if (newLo < 1) return null;
    arc = [];
    for (let v = newLo; v <= newHi; v++) arc.push(v);
  } else {
    for (let start = 1; start <= MAX_VALUE && !arc; start++) {
      const cand = Array.from({ length: total }, (_, i) => wrapValue(start + i));
      const set = new Set(cand);
      if (vals.every((v) => set.has(v))) arc = cand;
    }
  }
  if (!arc || arc.length !== total) return null;

  const byValue = new Map(real.map((id) => [face(id).value, id] as const));
  const spare = [...jokers];
  const order = arc.map((v) => byValue.get(v) ?? (spare.shift() as number));
  return { ok: true, kind: 'run', order, values: arc, points: arc.reduce((s, v) => s + v, 0), reason: '' };
}

/** Checks one set of tiles. Order matters only for how jokers are read and for display. */
export function checkSet(ids: readonly number[], allowWrap: boolean): SetCheck {
  if (ids.length < MIN_SET) return fail(ids, 'Ein Satz braucht mindestens 3 Steine.');
  const real = ids.filter((id) => !isJoker(id));
  if (real.length === 0) return fail(ids, 'Ein Satz nur aus Jokern ist nicht erlaubt.');
  if (ids.length > MAX_RUN) return fail(ids, 'Eine Reihe hat höchstens 13 Steine.');

  const group = asGroup(ids);
  const run = asRunInOrder(ids, allowWrap) ?? asRunAnyOrder(ids, allowWrap);
  if (group && run) return run.points > group.points ? run : group;
  if (group) return group;
  if (run) return run;

  const sameValue = real.every((id) => face(id).value === face(real[0]).value);
  if (sameValue) {
    if (ids.length > MAX_GROUP) return fail(ids, 'Eine Gruppe hat höchstens 4 Steine.');
    return fail(ids, 'In einer Gruppe darf jede Farbe nur einmal vorkommen.');
  }
  const sameColor = real.every((id) => face(id).color === face(real[0]).color);
  if (sameColor) {
    const vals = real.map((id) => face(id).value);
    if (new Set(vals).size !== vals.length) return fail(ids, 'Eine Zahl darf in einer Reihe nur einmal vorkommen.');
    return fail(ids, allowWrap ? 'Die Zahlen folgen nicht lückenlos aufeinander.' : 'Die Zahlen folgen nicht lückenlos aufeinander (nach 13 geht es nicht weiter).');
  }
  return fail(ids, 'Gruppe: gleiche Zahl in verschiedenen Farben. Reihe: eine Farbe, Zahlen der Reihe nach.');
}

export function checkTable(sets: readonly (readonly number[])[], allowWrap: boolean): SetCheck[] {
  return sets.map((s) => checkSet(s, allowWrap));
}

/** Order-independent key of a set, used to detect unchanged sets. */
export function setKey(ids: readonly number[]): string {
  return [...ids].sort((a, b) => a - b).join(',');
}

/**
 * If two valid runs together form one valid run (same colour, numbers continue, jokers allowed,
 * at most 13 tiles), returns the joined run in order; otherwise null. Groups are never joined.
 */
export function joinRuns(a: readonly number[], b: readonly number[], allowWrap: boolean): number[] | null {
  const ca = checkSet(a, allowWrap);
  const cb = checkSet(b, allowWrap);
  if (!ca.ok || !cb.ok || ca.kind !== 'run' || cb.kind !== 'run') return null;
  const both = checkSet([...ca.order, ...cb.order], allowWrap);
  return both.ok && both.kind === 'run' ? both.order : null;
}

/**
 * Joins every pair of runs that continue each other (e.g. B3-B5 + B6-B8 → B3…B8) until nothing
 * changes. `from[i]` is the index of the input set the i-th output set grew from. `canJoin` may
 * veto a pair (e.g. a player before the first meld must not extend sets that already lay).
 */
export function mergeRuns(
  sets: readonly (readonly number[])[],
  allowWrap: boolean,
  canJoin: (a: number, b: number) => boolean = () => true,
): { sets: number[][]; from: number[] } {
  const out = sets.map((s) => [...s]);
  const from = sets.map((_, i) => i);
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) {
      for (let j = 0; j < out.length; j++) {
        if (i === j || !canJoin(from[i], from[j])) continue;
        const joined = joinRuns(out[i], out[j], allowWrap);
        if (!joined) continue;
        const keep = Math.min(i, j);
        const drop = Math.max(i, j);
        out[keep] = joined;
        from[keep] = from[i];
        out.splice(drop, 1);
        from.splice(drop, 1);
        changed = true;
        break outer;
      }
    }
  }
  return { sets: out, from };
}

/**
 * House rule „streng“ (ADR-008): a joker that was taken out of its set (its new set shares no other
 * tile with the old one) must lie in a set with at least two tiles laid from the rack this turn.
 */
export function strictJokerError(
  oldSets: readonly (readonly number[])[],
  newSets: readonly (readonly number[])[],
  placed: ReadonlySet<number>,
): string | null {
  const oldOf = new Map<number, readonly number[]>();
  for (const s of oldSets) for (const id of s) if (isJoker(id)) oldOf.set(id, s);
  for (const s of newSets) {
    for (const id of s) {
      const old = oldOf.get(id);
      if (!old || s.some((x) => x !== id && old.includes(x))) continue;
      if (s.filter((x) => placed.has(x)).length < 2) {
        return 'Hausregel „streng“: Ein befreiter Joker muss mit mindestens zwei eigenen Steinen in einen neuen Satz.';
      }
    }
  }
  return null;
}
