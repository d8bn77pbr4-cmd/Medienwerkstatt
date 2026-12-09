import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUMBERED_TILES, tileId } from '../../shared/tiles.ts';
import {
  colsFor, findSpot, fits, mergeLayoutRuns, moveSet, placeTile, reconcile, reflow, removeTile, tileAt, toServer,
  type LSet, type TableLayout,
} from './layout.ts';

const K = 0, R = 1, B = 2;
const t = (c: 0 | 1 | 2 | 3, v: number, copy: 0 | 1 = 0) => tileId(c, v, copy);
const J = NUMBERED_TILES;
const run = (c: 0 | 1 | 2 | 3, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => t(c, from + i));
const L = (cols: number, ...sets: [string, number, number, number[]][]): TableLayout => ({
  cols,
  sets: sets.map(([k, r, c, ids]) => ({ k, r, c, ids })),
});

/** Every set inside the grid, one free cell between sets of the same row, every tile once. */
function assertValid(l: TableLayout): void {
  const seen = new Set<number>();
  for (const s of l.sets) {
    assert.ok(s.r >= 0 && s.c >= 0 && s.c + s.ids.length <= l.cols, `set ${s.k} outside the grid`);
    for (const id of s.ids) {
      assert.ok(!seen.has(id), `tile ${id} twice`);
      seen.add(id);
    }
  }
  for (const a of l.sets) {
    for (const b of l.sets) {
      if (a === b || a.r !== b.r) continue;
      assert.ok(a.c + a.ids.length < b.c || b.c + b.ids.length < a.c, `sets ${a.k} and ${b.k} touch`);
    }
  }
}
const at = (l: TableLayout, k: string): LSet => l.sets.find((s) => s.k === k)!;

test('fits keeps one free cell between sets and stays in the grid', () => {
  const l = L(13, ['a', 0, 0, run(B, 3, 5)]);
  assert.equal(fits(l, 0, 3, 1), false);
  assert.equal(fits(l, 0, 4, 3), true);
  assert.equal(fits(l, 0, 11, 3), false);
  assert.equal(fits(l, 1, 0, 13), true);
  assert.deepEqual(findSpot(l, 3), { r: 0, c: 4 });
  assert.deepEqual(findSpot(l, 3, { r: 0, c: 1 }), { r: 0, c: 4 });
});

test('placing a tile: new set, append, prepend, join two sets through the gap', () => {
  let l = L(13, ['a', 0, 0, run(B, 3, 5)], ['b', 0, 7, run(B, 7, 9)]);
  // new set in free space
  let res = placeTile(l, t(K, 1), { r: 2, c: 5 });
  assert.equal(res.layout.sets.length, 3);
  assert.deepEqual(tileAt(res.layout, { r: 2, c: 5 })?.set.ids, [t(K, 1)]);
  // right next to the end of a set → appended
  res = placeTile(l, t(B, 6), { r: 0, c: 3 });
  assert.deepEqual(at(res.layout, 'a').ids, run(B, 3, 6));
  assertValid(res.layout);
  // the gap cell between a (0..2) and b (4..6) joins both
  l = L(13, ['a', 0, 0, run(B, 3, 5)], ['b', 0, 4, run(B, 7, 9)]);
  res = placeTile(l, t(B, 6), { r: 0, c: 3 });
  assert.equal(res.layout.sets.length, 1);
  assert.deepEqual(res.layout.sets[0].ids, run(B, 3, 9));
  assert.equal(res.k, 'a');
  // in front of a set → prepended, the set grows to the left
  l = L(13, ['a', 0, 4, run(B, 3, 5)]);
  res = placeTile(l, t(B, 2), { r: 0, c: 3 });
  assert.deepEqual(at(res.layout, 'a'), { k: 'a', r: 0, c: 3, ids: run(B, 2, 5) });
});

test('placing onto a tile inserts it and pushes neighbours out of the way', () => {
  const l = L(13, ['a', 0, 0, [t(B, 3), t(B, 5)]], ['b', 0, 3, run(K, 1, 3)]);
  const res = placeTile(l, t(B, 4), { r: 0, c: 1 }, 'before');
  assert.deepEqual(at(res.layout, 'a').ids, run(B, 3, 5));
  assert.ok(at(res.layout, 'b').c >= 4);
  assertValid(res.layout);
  const after = placeTile(l, t(B, 6), { r: 0, c: 1 }, 'after');
  assert.deepEqual(at(after.layout, 'a').ids, [t(B, 3), t(B, 5), t(B, 6)]);
  assertValid(after.layout);
});

test('a set at the right edge grows to the left', () => {
  const l = L(13, ['a', 0, 10, run(B, 3, 5)]);
  const res = placeTile(l, t(B, 6), { r: 0, c: 12 }, 'after');
  assert.deepEqual(at(res.layout, 'a'), { k: 'a', r: 0, c: 9, ids: run(B, 3, 6) });
});

test('removing tiles: shrink at the ends, split runs, close gaps in groups', () => {
  const l = L(13, ['a', 0, 0, run(B, 3, 7)], ['g', 1, 0, [t(K, 9), t(R, 9), t(B, 9), t(B, 9, 1)]]);
  let r = removeTile(l, t(B, 3));
  assert.deepEqual(at(r, 'a'), { k: 'a', r: 0, c: 1, ids: run(B, 4, 7) });
  r = removeTile(l, t(B, 7));
  assert.deepEqual(at(r, 'a').ids, run(B, 3, 6));
  r = removeTile(l, t(B, 5));
  assert.deepEqual(at(r, 'a').ids, run(B, 3, 4));
  const right = r.sets.find((s) => s.ids.includes(t(B, 6)))!;
  assert.deepEqual(right.ids, run(B, 6, 7));
  assert.equal(right.c, 3);
  assertValid(r);
  r = removeTile(l, t(R, 9));
  assert.deepEqual(at(r, 'g').ids, [t(K, 9), t(B, 9), t(B, 9, 1)]);
  r = removeTile(L(13, ['x', 0, 0, [t(K, 1)]]), t(K, 1));
  assert.equal(r.sets.length, 0);
});

test('moveSet clamps into the grid and moves colliding sets away', () => {
  const l = L(13, ['a', 0, 0, run(B, 3, 5)], ['b', 1, 0, run(K, 1, 4)]);
  const m = moveSet(l, 'b', { r: 0, c: 2 });
  assert.equal(at(m, 'b').r, 0);
  assertValid(m);
  const edge = moveSet(l, 'a', { r: 3, c: 12 });
  assert.deepEqual([at(edge, 'a').r, at(edge, 'a').c], [3, 10]);
});

test('reconcile keeps keys and places, uses hints for new sets and avoids overlaps', () => {
  const prev = L(13, ['a', 0, 0, run(B, 3, 5)], ['b', 2, 4, run(K, 7, 9)]);
  // same table → identical positions and keys
  const same = reconcile(prev, [run(K, 7, 9), run(B, 3, 5)], null, 13);
  assert.deepEqual(same.sets.map((s) => [s.k, s.r, s.c]).sort(), [['a', 0, 0], ['b', 2, 4]]);
  // a new set with a hint
  const next = reconcile(prev, [run(B, 3, 5), run(K, 7, 9), run(R, 1, 3)], [[0, 0], [2, 4], [1, 6]], 13);
  const n = next.sets.find((s) => s.ids.includes(t(R, 1)))!;
  assert.deepEqual([n.r, n.c], [1, 6]);
  // a hint that collides is ignored, the set still gets a free place
  const clash = reconcile(prev, [run(B, 3, 5), run(K, 7, 9), run(R, 1, 3)], [null, null, [0, 1]], 13);
  assertValid(clash);
  // a set extended by another player keeps its key and anchor
  const grown = reconcile(prev, [run(B, 3, 6), run(K, 7, 9)], null, 13);
  assert.deepEqual([at(grown, 'a').r, at(grown, 'a').c, at(grown, 'a').ids.length], [0, 0, 4]);
  // a different grid width (other device): everything still fits
  const narrow = reconcile(null, [run(B, 1, 13), run(K, 1, 13), run(R, 1, 3), run(R, 5, 7)], null, 13);
  assertValid(narrow);
});

test('reflow to fewer columns keeps every set inside the grid', () => {
  const wide = L(24, ['a', 0, 0, run(B, 1, 9)], ['b', 0, 11, run(K, 1, 12)]);
  const narrow = reflow(wide, 13);
  assertValid(narrow);
  assert.equal(narrow.sets.length, 2);
});

test('toServer lists sets in reading order with positions', () => {
  const l = L(13, ['b', 1, 0, run(K, 1, 3)], ['a', 0, 5, run(B, 3, 5)]);
  assert.deepEqual(toServer(l), { table: [run(B, 3, 5), run(K, 1, 3)], pos: [[0, 5], [1, 0]] });
});

test('runs that continue each other are merged (B3-5 + B6-8 → B3…B8), jokers included', () => {
  const l = L(13, ['lo', 0, 0, run(B, 3, 5)], ['hi', 1, 4, run(B, 6, 8)]);
  const m = mergeLayoutRuns(l, false);
  assert.equal(m.merged, true);
  assert.deepEqual(m.layout.sets, [{ k: 'lo', r: 0, c: 0, ids: run(B, 3, 8) }]);
  // joker at the end of the lower part counts as the 6
  const j = mergeLayoutRuns(L(13, ['lo', 0, 0, [t(B, 4), t(B, 5), J]], ['hi', 2, 0, run(B, 7, 9)]), false);
  assert.deepEqual(j.layout.sets.map((s) => s.ids), [[t(B, 4), t(B, 5), J, ...run(B, 7, 9)]]);
  // groups and gaps are left alone
  const none = mergeLayoutRuns(L(13, ['a', 0, 0, run(B, 3, 5)], ['b', 1, 0, run(B, 7, 9)]), false);
  assert.equal(none.merged, false);
  // a veto (first-meld rule) keeps them apart
  const veto = mergeLayoutRuns(l, false, () => false);
  assert.equal(veto.merged, false);
  assert.equal(veto.layout.sets.length, 2);
});

test('colsFor never goes below a full run', () => {
  assert.equal(colsFor(200, 40), 13);
  assert.equal(colsFor(900, 40), 22);
  assert.equal(colsFor(5000, 40), 30);
});
