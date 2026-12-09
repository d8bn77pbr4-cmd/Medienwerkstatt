// Table layout: a grid of cells. A set is a horizontal block of tiles with an anchor cell. Between
// two sets in the same row there is always at least one free cell, so neighbouring tiles always
// belong to the same set – just like on a real table. The layout is presentation only: the game
// state is the list of sets; positions travel as cosmetic hints (see ADR-004).
import { face, isJoker } from '../../shared/tiles.ts';
import { checkSet, joinRuns } from '../../shared/rules.ts';
import type { SetPos } from '../../shared/game.ts';

export interface LSet {
  /** Stable key (survives moves, used for React keys and drafts). */
  k: string;
  r: number;
  c: number;
  ids: number[];
}

export interface TableLayout {
  /** Hard limit: columns at the smallest zoom (ADR-006). Sets never reach beyond. */
  cols: number;
  sets: LSet[];
  /** Columns visible at the current zoom: new sets are looked for within this width first. */
  wrap?: number;
}

export interface Cell {
  r: number;
  c: number;
}

let keySeq = 0;
export const newKey = (id: number): string => `s${id}-${++keySeq}`;

const clone = (l: TableLayout): TableLayout => ({ cols: l.cols, wrap: l.wrap, sets: l.sets.map((s) => ({ ...s, ids: [...s.ids] })) });

/** True if the block (r, c … c+len-1) lies in the grid and keeps one free cell to every other set. */
export function fits(l: TableLayout, r: number, c: number, len: number, ignore?: ReadonlySet<string>): boolean {
  if (r < 0 || c < 0 || c + len > l.cols) return false;
  for (const s of l.sets) {
    if (s.r !== r || ignore?.has(s.k)) continue;
    // the other set must end before c-1 or start after c+len
    if (s.c + s.ids.length >= c && s.c <= c + len) return false;
  }
  return true;
}

/**
 * Nearest free block for a set of `len` tiles, searching outward from `near` (or row by row), within
 * the visible width (`wrap`) so that a new set does not force the table to zoom out sideways.
 */
export function findSpot(l: TableLayout, len: number, near?: Cell, ignore?: ReadonlySet<string>): Cell {
  const maxRow = l.sets.reduce((m, s) => Math.max(m, s.r), -1) + 2;
  const width = Math.max(len, Math.min(l.cols, l.wrap ?? l.cols));
  if (!near) {
    for (let r = 0; r <= maxRow; r++) {
      for (let c = 0; c + len <= width; c++) if (fits(l, r, c, len, ignore)) return { r, c };
    }
    return { r: maxRow + 1, c: 0 };
  }
  let best: Cell | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= Math.max(maxRow, near.r + 1); r++) {
    const dr = Math.abs(r - near.r) * 3; // prefer staying in the row
    if (dr > bestD) continue;
    for (let c = 0; c + len <= width; c++) {
      const d = dr + Math.abs(c - near.c);
      if (d < bestD && fits(l, r, c, len, ignore)) {
        best = { r, c };
        bestD = d;
      }
    }
  }
  return best ?? findSpot(l, len, undefined, ignore);
}

/** Moves other sets out of the way of set `k` (shift right if possible, else nearest free spot). */
function resolve(l: TableLayout, k: string): void {
  const me = l.sets.find((s) => s.k === k);
  if (!me) return;
  // keep the set itself inside the grid
  if (me.c + me.ids.length > l.cols) me.c = Math.max(0, l.cols - me.ids.length);
  const fixed = new Set([k]);
  for (let guard = 0; guard < 200; guard++) {
    const hit = l.sets.find((s) => !fixed.has(s.k) && [...fixed].some((f) => {
      const a = l.sets.find((x) => x.k === f)!;
      return a.r === s.r && s.c + s.ids.length >= a.c && s.c <= a.c + a.ids.length;
    }));
    if (!hit) return;
    const others = new Set([hit.k]);
    // try pushing it right just far enough
    const blocker = l.sets.filter((s) => fixed.has(s.k) && s.r === hit.r).reduce((m, s) => Math.max(m, s.c + s.ids.length + 1), 0);
    if (blocker > hit.c && fits(l, hit.r, blocker, hit.ids.length, others)) hit.c = blocker;
    else {
      const spot = findSpot(l, hit.ids.length, { r: hit.r, c: hit.c }, others);
      hit.r = spot.r;
      hit.c = spot.c;
    }
    fixed.add(hit.k);
  }
}

/** Cell → tile lookup for rendering and hit testing. */
export function tileAt(l: TableLayout, cell: Cell): { set: LSet; idx: number } | null {
  for (const s of l.sets) {
    if (s.r === cell.r && cell.c >= s.c && cell.c < s.c + s.ids.length) return { set: s, idx: cell.c - s.c };
  }
  return null;
}

export function positions(l: TableLayout): Map<number, Cell> {
  const m = new Map<number, Cell>();
  for (const s of l.sets) s.ids.forEach((id, i) => m.set(id, { r: s.r, c: s.c + i }));
  return m;
}

export function rowsUsed(l: TableLayout): number {
  return l.sets.reduce((m, s) => Math.max(m, s.r + 1), 0);
}

/** Sets in reading order, as sent to the server, with their positions as hints. */
export function toServer(l: TableLayout): { table: number[][]; pos: SetPos[] } {
  const sorted = [...l.sets].sort((a, b) => a.r - b.r || a.c - b.c);
  return { table: sorted.map((s) => [...s.ids]), pos: sorted.map((s) => [s.r, s.c]) };
}

/** Same colour, distinct numbers: removing a middle tile splits it instead of closing the gap. */
export function isRunLike(ids: readonly number[]): boolean {
  const real = ids.filter((id) => !isJoker(id));
  if (real.length < 2) return false;
  const c = face(real[0]).color;
  const vals = new Set(real.map((id) => face(id).value));
  return real.every((id) => face(id).color === c) && vals.size === real.length;
}

/**
 * Builds a layout for server sets. Positions are kept stable: a hint from the placing player is used
 * if it fits this grid, otherwise the position the tiles had before, otherwise the nearest free spot.
 */
export function reconcile(
  prev: TableLayout | null,
  table: readonly (readonly number[])[],
  hints: readonly SetPos[] | null,
  cols: number,
  wrap?: number,
): TableLayout {
  const out: TableLayout = { cols, wrap, sets: [] };
  // positions are logical cells: they stay valid whatever the zoom (ADR-006)
  const prevPos = prev ? positions(prev) : new Map<number, Cell>();
  const prevKeyOf = new Map<number, string>();
  if (prev) for (const s of prev.sets) for (const id of s.ids) prevKeyOf.set(id, s.k);
  const usedKeys = new Set<string>();

  const order = table.map((ids, i) => ({ ids: [...ids], hint: hints?.[i] ?? null, i }));
  // sets that already lay somewhere first, so they keep their place; new ones fill the gaps
  order.sort((a, b) => Number(b.ids.some((id) => prevPos.has(id))) - Number(a.ids.some((id) => prevPos.has(id))) || a.i - b.i);

  for (const { ids, hint } of order) {
    // key: the previous set sharing most tiles
    const votes = new Map<string, number>();
    for (const id of ids) {
      const k = prevKeyOf.get(id);
      if (k && !usedKeys.has(k)) votes.set(k, (votes.get(k) ?? 0) + 1);
    }
    let k = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!k) k = newKey(ids[0]);
    usedKeys.add(k);

    const cands: Cell[] = [];
    if (hint) cands.push({ r: hint[0], c: hint[1] });
    const anchors = new Map<string, { cell: Cell; n: number }>();
    ids.forEach((id, i) => {
      const p = prevPos.get(id);
      if (!p) return;
      const key = `${p.r}:${p.c - i}`;
      const a = anchors.get(key) ?? { cell: { r: p.r, c: p.c - i }, n: 0 };
      a.n++;
      anchors.set(key, a);
    });
    cands.push(...[...anchors.values()].sort((a, b) => b.n - a.n).map((a) => a.cell));
    const spot = cands.find((c) => fits(out, c.r, c.c, ids.length)) ?? findSpot(out, ids.length, cands[0]);
    out.sets.push({ k, r: spot.r, c: spot.c, ids });
  }
  return out;
}

/** Re-flows a layout into a grid with a different number of columns, keeping reading order. */
export function reflow(l: TableLayout, cols: number): TableLayout {
  if (l.cols === cols) return l;
  const out: TableLayout = { cols, wrap: l.wrap, sets: [] };
  for (const s of [...l.sets].sort((a, b) => a.r - b.r || a.c - b.c)) {
    const want = { r: s.r, c: Math.min(s.c, Math.max(0, cols - s.ids.length)) };
    const spot = fits(out, want.r, want.c, s.ids.length) ? want : findSpot(out, s.ids.length, want);
    out.sets.push({ ...s, ids: [...s.ids], r: spot.r, c: spot.c });
  }
  return out;
}

/** Takes a tile off the table. A run split in the middle becomes two runs; other sets close the gap. */
export function removeTile(l: TableLayout, id: number): TableLayout {
  const out = clone(l);
  const si = out.sets.findIndex((s) => s.ids.includes(id));
  if (si < 0) return out;
  const s = out.sets[si];
  const idx = s.ids.indexOf(id);
  if (s.ids.length === 1) {
    out.sets.splice(si, 1);
  } else if (idx === 0) {
    s.ids.shift();
    s.c += 1;
  } else if (idx === s.ids.length - 1) {
    s.ids.pop();
  } else if (isRunLike(s.ids)) {
    const right = s.ids.slice(idx + 1);
    s.ids = s.ids.slice(0, idx);
    out.sets.push({ k: newKey(right[0]), r: s.r, c: s.c + idx + 1, ids: right });
  } else {
    s.ids.splice(idx, 1);
  }
  return out;
}

export type Side = 'before' | 'after';

/**
 * Puts a tile (not on the table yet) onto cell `cell`. On a tile: inserted before/after it.
 * Next to a set: added at that end. Into a one-cell gap between two sets: joins both. Else: new set.
 */
export function placeTile(l: TableLayout, id: number, cell: Cell, side: Side = 'before'): { layout: TableLayout; k: string } {
  const out = clone(l);
  const r = cell.r;
  const c = Math.max(0, Math.min(out.cols - 1, cell.c));
  const on = tileAt(out, { r, c });
  if (on) {
    const s = on.set;
    s.ids.splice(on.idx + (side === 'after' ? 1 : 0), 0, id);
    // grow to the right; if that runs out of the grid, grow to the left instead
    if (s.c + s.ids.length > out.cols) s.c = Math.max(0, out.cols - s.ids.length);
    resolve(out, s.k);
    return { layout: out, k: s.k };
  }
  const left = c > 0 ? tileAt(out, { r, c: c - 1 }) : null;
  const right = c < out.cols - 1 ? tileAt(out, { r, c: c + 1 }) : null;
  const leftSet = left && left.idx === left.set.ids.length - 1 ? left.set : null;
  const rightSet = right && right.idx === 0 ? right.set : null;
  if (leftSet && rightSet) {
    leftSet.ids.push(id, ...rightSet.ids);
    out.sets = out.sets.filter((s) => s !== rightSet);
    resolve(out, leftSet.k);
    return { layout: out, k: leftSet.k };
  }
  if (leftSet) {
    leftSet.ids.push(id);
    resolve(out, leftSet.k);
    return { layout: out, k: leftSet.k };
  }
  if (rightSet) {
    rightSet.ids.unshift(id);
    rightSet.c -= 1;
    resolve(out, rightSet.k);
    return { layout: out, k: rightSet.k };
  }
  const k = newKey(id);
  out.sets.push({ k, r, c, ids: [id] });
  resolve(out, k);
  return { layout: out, k };
}

/** Moves a whole set so that it starts at `cell` (clamped into the grid). */
export function moveSet(l: TableLayout, k: string, cell: Cell): TableLayout {
  const out = clone(l);
  const s = out.sets.find((x) => x.k === k);
  if (!s) return out;
  s.r = Math.max(0, cell.r);
  s.c = Math.max(0, Math.min(out.cols - s.ids.length, cell.c));
  resolve(out, k);
  return out;
}

/**
 * Joins runs that continue each other (B3-B5 and B6-B8 → B3…B8). The joined run takes the place of
 * its lower part; tiles of the other part slide over. `canJoin` can veto (first-meld rule).
 */
export function mergeLayoutRuns(
  l: TableLayout,
  allowWrap: boolean,
  canJoin: (a: LSet, b: LSet) => boolean = () => true,
  /** Only joins involving this set (and what it grows into); all runs when omitted. */
  focus?: string,
): { layout: TableLayout; merged: boolean } {
  const out = clone(l);
  const keys = focus ? new Set([focus]) : null;
  let merged = false;
  for (let guard = 0; guard < 50; guard++) {
    let done = true;
    search: for (const a of out.sets) {
      for (const b of out.sets) {
        if (a === b || (keys && !keys.has(a.k) && !keys.has(b.k)) || !canJoin(a, b)) continue;
        const joined = joinRuns(a.ids, b.ids, allowWrap);
        if (!joined) continue;
        const lower = a.ids.includes(joined[0]) ? a : b;
        const other = lower === a ? b : a;
        lower.ids = joined;
        keys?.add(lower.k);
        out.sets = out.sets.filter((s) => s !== other);
        resolve(out, lower.k);
        merged = true;
        done = false;
        break search;
      }
    }
    if (done) break;
  }
  return { layout: out, merged };
}

/** Number of grid columns for a table of the given width (at least 13, so a full run always fits). */
export function colsFor(width: number, cell: number): number {
  return Math.max(13, Math.min(30, Math.floor(width / cell)));
}

/** Adds a tile to set `k` where it makes the set valid (runs are put in order), else at the end. */
export function insertBest(l: TableLayout, k: string, id: number, allowWrap: boolean): TableLayout {
  const out = clone(l);
  const s = out.sets.find((x) => x.k === k);
  if (!s) return out;
  const ids = [...s.ids, id];
  const check = checkSet(ids, allowWrap);
  s.ids = check.ok ? check.order : ids;
  if (s.c + s.ids.length > out.cols) s.c = Math.max(0, out.cols - s.ids.length);
  resolve(out, k);
  return out;
}

/** True when both layouts put the same tiles in the same places. */
export function sameLayout(a: TableLayout, b: TableLayout): boolean {
  if (a.cols !== b.cols || a.sets.length !== b.sets.length) return false;
  const pa = positions(a);
  const pb = positions(b);
  if (pa.size !== pb.size) return false;
  for (const [id, p] of pa) {
    const q = pb.get(id);
    if (!q || q.r !== p.r || q.c !== p.c) return false;
  }
  return true;
}

/* ---------- v3: snapping, blocks, splitting, joker swap (spec 2026-12-09) ---------- */

/** Unfinished same-colour pieces of a run are kept in number order (R7 R5 R6 → R5 R6 R7). */
function tidy(ids: readonly number[]): number[] {
  if (ids.some(isJoker)) return [...ids];
  const f = ids.map(face);
  if (!f.every((x) => x.color === f[0].color) || new Set(f.map((x) => x.value)).size !== f.length) return [...ids];
  return [...ids].sort((a, b) => face(a).value - face(b).value);
}

/** Best order of a set: as it is if valid, else a valid order, else unfinished runs sorted. */
export function ordered(raw: readonly number[], allowWrap: boolean): number[] {
  if (validInOrder(raw, allowWrap)) return [...raw];
  const any = checkSet(raw, allowWrap);
  return any.ok ? any.order : tidy(raw);
}

/** A new set at the free spot nearest to `near` (at least one free cell to every other set). */
export function addSet(l: TableLayout, ids: readonly number[], near: Cell, allowWrap: boolean): DropResult {
  const out = clone(l);
  const spot = findSpot(out, ids.length, near);
  const k = newKey(ids[0]);
  out.sets.push({ k, r: spot.r, c: spot.c, ids: ordered(ids, allowWrap) });
  return { layout: out, k, freed: null, mark: { r: spot.r, c: spot.c, len: ids.length } };
}

/** Valid set with the tiles exactly in this order (groups: any order). */
export function validInOrder(ids: readonly number[], allowWrap: boolean): boolean {
  const c = checkSet(ids, allowWrap);
  return c.ok && (c.kind === 'group' || c.order.every((id, i) => id === ids[i]));
}

/**
 * Can `tile` take the place of the joker at `idx`? Only if the set stays valid with the tile exactly
 * there – in a run that is the very number the joker stands for, in a group a missing colour (ADR-008).
 */
export function jokerSwapOk(ids: readonly number[], idx: number, tile: number, allowWrap: boolean): boolean {
  if (!isJoker(ids[idx]) || isJoker(tile)) return false;
  const next = [...ids];
  next[idx] = tile;
  return validInOrder(next, allowWrap);
}

export function removeTiles(l: TableLayout, ids: readonly number[]): TableLayout {
  let out = l;
  for (const id of ids) if (out.sets.some((s) => s.ids.includes(id))) out = removeTile(out, id);
  return out;
}

/** Splits set `k` before position `at`: the right part moves one cell to the right (neighbours make room). */
export function splitSet(l: TableLayout, k: string, at: number): TableLayout {
  const out = clone(l);
  const s = out.sets.find((x) => x.k === k);
  if (!s || at <= 0 || at >= s.ids.length) return out;
  const right = s.ids.slice(at);
  s.ids = s.ids.slice(0, at);
  const nk = newKey(right[0]);
  out.sets.push({ k: nk, r: s.r, c: s.c + at + 1, ids: right });
  resolve(out, nk);
  return out;
}

export interface DropResult {
  layout: TableLayout;
  /** Set the tiles ended up in. */
  k: string;
  /** Joker that was replaced and now lies loose next to its set. */
  freed: number | null;
  /** Cells to mark: the dropped tiles where they land (the whole set if it was reordered). */
  mark: { r: number; c: number; len: number };
}

function markOf(l: TableLayout, k: string, ids: readonly number[]): DropResult['mark'] {
  const s = l.sets.find((x) => x.k === k)!;
  const idx = ids.map((id) => s.ids.indexOf(id)).sort((a, b) => a - b);
  const contiguous = idx[0] >= 0 && idx.every((v, i) => v === idx[0] + i);
  return contiguous ? { r: s.r, c: s.c + idx[0], len: ids.length } : { r: s.r, c: s.c, len: s.ids.length };
}

/** Set `k` becomes `order`; its old first tile keeps its cell where possible. */
function grow(l: TableLayout, k: string, order: number[], ids: readonly number[]): DropResult {
  const out = clone(l);
  const s = out.sets.find((x) => x.k === k)!;
  const anchor = s.ids[0];
  s.c = Math.max(0, s.c - Math.max(0, order.indexOf(anchor)));
  s.ids = order;
  if (s.c + s.ids.length > out.cols) s.c = Math.max(0, out.cols - s.ids.length);
  resolve(out, k);
  return { layout: out, k, freed: null, mark: markOf(out, k, ids) };
}

/** Best order for `set` + `block`: a valid place nearest to `want`, else any valid order, else at `want`. */
function bestInsert(set: readonly number[], block: readonly number[], want: number, allowWrap: boolean): number[] {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i <= set.length; i++) {
    const next = [...set.slice(0, i), ...block, ...set.slice(i)];
    const d = Math.abs(i - want);
    if (d < bestD && validInOrder(next, allowWrap)) {
      best = i;
      bestD = d;
    }
  }
  if (best >= 0) return [...set.slice(0, best), ...block, ...set.slice(best)];
  const any = checkSet([...set, ...block], allowWrap);
  if (any.ok) return any.order;
  const w = Math.max(0, Math.min(set.length, want));
  const raw = [...set.slice(0, w), ...block, ...set.slice(w)];
  return isRunLike(raw) ? tidy(raw) : raw;
}

/** The joker at `idx` of set `k` is replaced by `tile`; the joker lies loose one cell right of the set. */
export function swapJoker(l: TableLayout, k: string, idx: number, tile: number): DropResult {
  const out = clone(l);
  const s = out.sets.find((x) => x.k === k)!;
  const joker = s.ids[idx];
  s.ids[idx] = tile;
  const want = { r: s.r, c: s.c + s.ids.length + 1 };
  const spot = fits(out, want.r, want.c, 1) ? want : findSpot(out, 1, want);
  out.sets.push({ k: newKey(joker), r: spot.r, c: spot.c, ids: [joker] });
  return { layout: out, k, freed: joker, mark: { r: s.r, c: s.c + idx, len: 1 } };
}

/**
 * Puts tiles (already taken off their old place) onto the table at `cell` – the snapping logic:
 * on a joker that the tile replaces exactly → swap; on a set → the valid place nearest to the
 * pointer (or any valid order, else exactly at the pointer); next to a set end or into the gap
 * between two sets → joined (in a valid order if there is one); up to two cells away from a set
 * the tiles continue → they snap to it; else a new set at the cell.
 */
export function dropTiles(base: TableLayout, ids: readonly number[], cell: Cell, side: Side, allowWrap: boolean): DropResult {
  const r = Math.max(0, cell.r);
  const c = Math.max(0, Math.min(base.cols - 1, cell.c));
  const len = ids.length;
  const on = tileAt(base, { r, c });
  if (on) {
    const set = on.set;
    if (len === 1 && jokerSwapOk(set.ids, on.idx, ids[0], allowWrap)) return swapJoker(base, set.k, on.idx, ids[0]);
    return grow(base, set.k, bestInsert(set.ids, ids, on.idx + (side === 'after' ? 1 : 0), allowWrap), ids);
  }
  const left = c > 0 ? tileAt(base, { r, c: c - 1 }) : null;
  const right = tileAt(base, { r, c: c + len });
  const leftSet = left && left.idx === left.set.ids.length - 1 ? left.set : null;
  const rightSet = right && right.idx === 0 ? right.set : null;
  const order = (raw: number[]) => ordered(raw, allowWrap);
  if (leftSet && rightSet && leftSet !== rightSet) {
    const out = clone(base);
    const a = out.sets.find((x) => x.k === leftSet.k)!;
    out.sets = out.sets.filter((x) => x.k !== rightSet.k);
    const res = grow(out, a.k, order([...a.ids, ...ids, ...rightSet.ids]), ids);
    return res;
  }
  if (leftSet) return grow(base, leftSet.k, order([...leftSet.ids, ...ids]), ids);
  if (rightSet) {
    // prepending: the set's first tile stays, the new tiles take the cells to its left
    return grow(base, rightSet.k, order([...ids, ...rightSet.ids]), ids);
  }
  // magnet: a set end up to two free cells away that the tiles continue validly
  for (const d of [2, 3]) {
    const l2 = c - d >= 0 ? tileAt(base, { r, c: c - d }) : null;
    if (l2 && l2.idx === l2.set.ids.length - 1 && !tileAt(base, { r, c: c - d + 1 })) {
      const next = order([...l2.set.ids, ...ids]);
      if (checkSet(next, allowWrap).ok) return grow(base, l2.set.k, next, ids);
    }
    const r2 = tileAt(base, { r, c: c + len - 1 + d });
    if (r2 && r2.idx === 0 && !tileAt(base, { r, c: c + len - 1 + d - 1 })) {
      const next = order([...ids, ...r2.set.ids]);
      if (checkSet(next, allowWrap).ok) return grow(base, r2.set.k, next, ids);
    }
  }
  const out = clone(base);
  const k = newKey(ids[0]);
  const start = Math.max(0, Math.min(out.cols - len, c));
  out.sets.push({ k, r, c: start, ids: order([...ids]) });
  resolve(out, k);
  return { layout: out, k, freed: null, mark: markOf(out, k, ids) };
}
