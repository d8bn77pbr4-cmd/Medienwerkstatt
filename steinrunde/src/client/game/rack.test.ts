import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUMBERED_TILES, tileId } from '../../shared/tiles.ts';
import { dropOnRack, reconcileRack, slotsFromRecord, slotsToRecord, slotsUsed, sortRack, type Slots } from './rack.ts';

const K = 0, R = 1, B = 2, O = 3;
const t = (c: 0 | 1 | 2 | 3, v: number, copy: 0 | 1 = 0) => tileId(c, v, copy);
const J = NUMBERED_TILES;
const S = (...pairs: [number, number][]): Slots => new Map(pairs);
const bySlot = (s: Slots) => [...s.entries()].sort((a, b) => a[1] - b[1]);

test('first deal is sorted by colour, later tiles go behind the last used slot', () => {
  const rack = [t(B, 2), t(K, 5), J, t(K, 1)];
  const first = reconcileRack(rack, null);
  assert.deepEqual(bySlot(first).map(([id]) => id), [t(K, 1), t(K, 5), t(B, 2), J]);
  // the player arranged with gaps; a drawn tile must not disturb that
  const saved = S([t(B, 2), 0], [t(K, 5), 4], [J, 9], [t(K, 1), 2]);
  const next = reconcileRack([...rack, t(O, 7)], saved);
  assert.equal(next.get(t(B, 2)), 0);
  assert.equal(next.get(t(K, 5)), 4);
  assert.equal(next.get(J), 9);
  assert.equal(next.get(t(O, 7)), 10);
});

test('played tiles disappear, the rest keeps its slots', () => {
  const saved = S([1, 0], [2, 1], [3, 5]);
  const next = reconcileRack([1, 3], saved);
  assert.deepEqual(bySlot(next), [[1, 0], [3, 5]]);
});

test('broken saved data (duplicate or negative slots) is repaired', () => {
  const next = reconcileRack([1, 2, 3], S([1, 0], [2, 0], [3, -4]));
  assert.equal(new Set(next.values()).size, 3);
  assert.equal(next.get(1), 0);
});

test('dropping on a free slot places the tile there, keeping gaps', () => {
  const s = dropOnRack(S([1, 0], [2, 1]), 2, 7);
  assert.deepEqual(bySlot(s), [[1, 0], [2, 7]]);
});

test('dropping on a used slot inserts and shifts only up to the next gap', () => {
  const s = S([1, 0], [2, 1], [3, 2], [4, 5], [9, 10]);
  const before = dropOnRack(s, 9, 1, 'before');
  assert.deepEqual(bySlot(before), [[1, 0], [9, 1], [2, 2], [3, 3], [4, 5]]);
  const after = dropOnRack(s, 9, 1, 'after');
  assert.deepEqual(bySlot(after), [[1, 0], [2, 1], [9, 2], [3, 3], [4, 5]]);
});

test('moving a tile within the rack does not lose or duplicate tiles', () => {
  let s = reconcileRack([1, 2, 3, 4, 5], null);
  for (const [id, to] of [[1, 3], [5, 0], [3, 3], [2, 20]] as const) s = dropOnRack(s, id, to);
  assert.equal(s.size, 5);
  assert.equal(new Set(s.values()).size, 5);
});

test('explicit sorting: by value, or by colour with gaps between colours', () => {
  const rack = [t(R, 3), t(K, 3), t(B, 1), J, t(K, 1)];
  const v = sortRack(rack, 'value', 10);
  assert.deepEqual(bySlot(v).map(([id]) => id), [t(K, 1), t(B, 1), t(K, 3), t(R, 3), J]);
  const c = sortRack(rack, 'color', 10);
  assert.deepEqual(bySlot(c), [[t(K, 1), 0], [t(K, 3), 1], [t(R, 3), 3], [t(B, 1), 5], [J, 7]]);
  assert.equal(slotsUsed(c), 8);
});

test('slots survive a JSON round trip and garbage is dropped', () => {
  const s = S([5, 0], [40, 3]);
  const back = slotsFromRecord(JSON.parse(JSON.stringify(slotsToRecord(s))));
  assert.deepEqual(back && bySlot(back), [[5, 0], [40, 3]]);
  assert.deepEqual(bySlot(slotsFromRecord({ x: 1, 3: 2.5, 4: 2 } as never)!), [[4, 2]]);
  assert.equal(slotsFromRecord(null), null);
});
