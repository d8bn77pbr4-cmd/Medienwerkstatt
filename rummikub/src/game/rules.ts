import { COLORS, MAX_VALUE, isJoker, type Tile } from './tiles.ts';

/** House-rule settings. Every field must change real game behaviour. */
export interface RuleSettings {
  startTiles: number;
  firstMeldMin: number;
  allowWrap: boolean; // "Zahlenfolge über 13 hinaus erlauben"
  jokerPenalty: number;
  jokerCount: number;
}

export const DEFAULT_RULES: RuleSettings = {
  startTiles: 14,
  firstMeldMin: 30,
  allowWrap: false,
  jokerPenalty: 30,
  jokerCount: 2,
};

/** Group: 3 or 4 tiles, same number, every colour at most once. Jokers fill the rest. */
export function isGroupValid(tiles: readonly Tile[]): boolean {
  if (tiles.length < 3 || tiles.length > 4) return false;
  const real = tiles.filter((t) => !isJoker(t));
  if (real.length === 0) return false; // my call: joker-only sets are not allowed
  const value = real[0].value;
  const colors = new Set<string>();
  for (const t of real) {
    if (t.value !== value) return false;
    if (colors.has(t.color!)) return false;
    colors.add(t.color!);
  }
  return true;
}

/**
 * Finds the value each tile occupies in a run, or null if the tiles cannot form one.
 * Without wrap: jokers fill interior gaps first, then extend the high end, then the low end.
 * With wrap: the first valid start on the 13-cycle is used (my call, to be confirmed).
 */
export function resolveRun(
  tiles: readonly Tile[],
  allowWrap: boolean,
): number[] | null {
  const total = tiles.length;
  if (total < 3 || total > MAX_VALUE) return null;
  const real = tiles.filter((t) => !isJoker(t));
  if (real.length === 0) return null;
  const color = real[0].color;
  if (real.some((t) => t.color !== color)) return null;

  const values = real.map((t) => t.value!);
  if (new Set(values).size !== values.length) return null; // duplicates never fit a run
  const jokers = total - real.length;

  if (!allowWrap) {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const span = hi - lo + 1;
    const gaps = span - real.length;
    if (gaps > jokers) return null;
    let rest = jokers - gaps;
    const newHi = Math.min(MAX_VALUE, hi + rest);
    rest -= newHi - hi;
    const newLo = lo - rest;
    if (newLo < 1) return null;
    const arc: number[] = [];
    for (let v = newLo; v <= newHi; v++) arc.push(v);
    return arc.length === total ? arc : null;
  }

  // Wrap-around: positions are 0..12 on a cycle, so 12-13-1 is a valid arc.
  for (let start = 0; start < MAX_VALUE; start++) {
    const arcPositions = Array.from({ length: total }, (_, i) => (start + i) % MAX_VALUE);
    const set = new Set(arcPositions);
    if (values.every((v) => set.has(v - 1))) {
      return arcPositions.map((p) => p + 1);
    }
  }
  return null;
}

/** Run: at least 3 tiles, consecutive values, one colour. Length is capped at 13. */
export function isRunValid(tiles: readonly Tile[], allowWrap: boolean): boolean {
  return resolveRun(tiles, allowWrap) !== null;
}

export function isSetValid(tiles: readonly Tile[], allowWrap: boolean): boolean {
  return isGroupValid(tiles) || isRunValid(tiles, allowWrap);
}

/** Point value of a valid set, with jokers counted as the value they replace. */
export function setPoints(tiles: readonly Tile[], allowWrap: boolean): number {
  if (isGroupValid(tiles)) {
    const real = tiles.find((t) => !isJoker(t))!;
    return real.value! * tiles.length;
  }
  const arc = resolveRun(tiles, allowWrap);
  if (!arc) throw new Error('setPoints called on an invalid set');
  return arc.reduce((sum, v) => sum + v, 0);
}

export function boardValid(sets: readonly (readonly Tile[])[], allowWrap: boolean): boolean {
  return sets.every((s) => isSetValid(s, allowWrap));
}

/**
 * First meld: every set must be valid and the points from this meld alone
 * must reach the minimum. The caller must pass only the player's own tiles.
 */
export function firstMeldValid(
  sets: readonly (readonly Tile[])[],
  rules: Pick<RuleSettings, 'firstMeldMin' | 'allowWrap'>,
): boolean {
  if (!boardValid(sets, rules.allowWrap)) return false;
  const points = sets.reduce((sum, s) => sum + setPoints(s, rules.allowWrap), 0);
  return points >= rules.firstMeldMin;
}

/** Final scoring: penalties for tiles left on the rack, jokers at jokerPenalty each. */
export function rackPenalty(rack: readonly Tile[], rules: Pick<RuleSettings, 'jokerPenalty'>): number {
  return rack.reduce((sum, t) => sum + (isJoker(t) ? rules.jokerPenalty : t.value!), 0);
}

export const ALL_COLORS = COLORS;
