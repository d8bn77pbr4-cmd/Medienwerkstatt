import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTiles, deal, shuffle, COLORS } from './tiles.ts';

test('creates 106 tiles with 2 jokers by default', () => {
  const tiles = createTiles();
  assert.equal(tiles.length, 106);
  assert.equal(tiles.filter((t) => t.value === null).length, 2);
});

test('every colour and number exists exactly twice', () => {
  const tiles = createTiles();
  for (const color of COLORS) {
    for (let v = 1; v <= 13; v++) {
      const n = tiles.filter((t) => t.color === color && t.value === v).length;
      assert.equal(n, 2, `${color} ${v}`);
    }
  }
});

test('tile ids are unique', () => {
  const ids = createTiles().map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('jokerCount setting changes the number of jokers', () => {
  const tiles = createTiles(4);
  assert.equal(tiles.length, 108);
  assert.equal(tiles.filter((t) => t.value === null).length, 4);
});

test('shuffle keeps all elements', () => {
  const input = [1, 2, 3, 4, 5, 6];
  const out = shuffle(input, () => 0.42);
  assert.deepEqual([...out].sort(), input);
});

test('deal gives 14 tiles per player and the rest to the bag', () => {
  const { racks, bag } = deal(createTiles(), 4, 14, () => 0.5);
  assert.equal(racks.length, 4);
  for (const r of racks) assert.equal(r.length, 14);
  assert.equal(bag.length, 106 - 56);
  const all = [...racks.flat(), ...bag].map((t) => t.id);
  assert.equal(new Set(all).size, 106, 'no tile is dealt twice');
});

test('deal rejects invalid player counts', () => {
  assert.throws(() => deal(createTiles(), 1));
  assert.throws(() => deal(createTiles(), 5));
});
