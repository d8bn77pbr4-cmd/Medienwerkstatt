import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUMBERED_TILES, tileId } from '../../shared/tiles.ts';
import { analyze, autoIndex, fromServer, moveTile, orderRack, removeTile, sortRack, tableIds } from './workState.ts';

const K = 0, R = 1, B = 2, O = 3;
const t = (c: 0 | 1 | 2 | 3, v: number, copy: 0 | 1 = 0) => tileId(c, v, copy);
const J = NUMBERED_TILES;

test('rack keeps the preferred order and appends new tiles', () => {
  assert.deepEqual(orderRack([5, 3, 9, 1], [9, 1, 7, 3]), [9, 1, 3, 5]);
});

test('drag from rack to a new set and into an existing set', () => {
  let w = fromServer([[t(B, 3), t(B, 4), t(B, 5)]], [t(B, 6), t(K, 1)]);
  const key = w.table[0].k;
  w = moveTile(w, t(B, 6), { zone: 'set', key, index: 3 });
  assert.deepEqual(tableIds(w), [[t(B, 3), t(B, 4), t(B, 5), t(B, 6)]]);
  w = moveTile(w, t(K, 1), { zone: 'new' });
  assert.equal(w.table.length, 2);
  assert.deepEqual(w.rack, []);
});

test('taking a middle tile out of a run splits it; groups just close the gap', () => {
  const run = [t(R, 1), t(R, 2), t(R, 3), t(R, 4), t(R, 5)];
  const w = removeTile(fromServer([run], []), t(R, 3));
  assert.deepEqual(tableIds(w), [[t(R, 1), t(R, 2)], [t(R, 4), t(R, 5)]]);
  const grp = [t(K, 7), t(R, 7), t(B, 7), t(O, 7)];
  assert.deepEqual(tableIds(removeTile(fromServer([grp], []), t(R, 7))), [[t(K, 7), t(B, 7), t(O, 7)]]);
});

test('reordering inside one set does not split it', () => {
  const run = [t(R, 1), t(R, 2), t(R, 3)];
  let w = fromServer([run], []);
  w = moveTile(w, t(R, 2), { zone: 'set', key: w.table[0].k, index: 0 });
  assert.deepEqual(tableIds(w), [[t(R, 2), t(R, 1), t(R, 3)]]);
});

test('tap placement finds the spot that makes the set valid', () => {
  assert.equal(autoIndex([t(B, 4), t(B, 5)], t(B, 3), false), 0);
  assert.equal(autoIndex([t(B, 4), t(B, 5)], t(B, 6), false), 2);
  assert.equal(autoIndex([t(B, 4), t(B, 6)], t(B, 5), false), 1);
});

test('sorting by number (777) and by colour (789)', () => {
  const rack = [J, t(B, 2), t(K, 2), t(K, 1)];
  assert.deepEqual(sortRack(rack, 'value'), [t(K, 1), t(K, 2), t(B, 2), J]);
  assert.deepEqual(sortRack(rack, 'color'), [t(K, 1), t(K, 2), t(B, 2), J]);
  assert.deepEqual(sortRack([t(B, 1), t(K, 2)], 'color'), [t(K, 2), t(B, 1)]);
});

test('analysis: first meld points, touched sets and readiness', () => {
  const old = [[t(O, 1), t(O, 2), t(O, 3)]];
  const rack = [t(R, 10), t(R, 11), t(R, 12), t(K, 4)];
  const opts = { melded: false, firstMeldMin: 30, allowWrap: false, drew: false };
  let w = fromServer(old, rack);
  assert.equal(analyze(w, old, rack, opts).canCommit, false);
  w = moveTile(w, t(R, 10), { zone: 'new' });
  const k = w.table[1].k;
  w = moveTile(w, t(R, 11), { zone: 'set', key: k, index: 1 });
  let a = analyze(w, old, rack, opts);
  assert.equal(a.allValid, false);
  w = moveTile(w, t(R, 12), { zone: 'set', key: k, index: 2 });
  a = analyze(w, old, rack, opts);
  assert.equal(a.meldPoints, 33);
  assert.equal(a.canCommit, true);
  // touching the old set before melding is not allowed
  const w2 = moveTile(w, t(K, 4), { zone: 'set', key: w.table[0].k, index: 3 });
  assert.equal(analyze(w2, old, rack, opts).canCommit, false);
});
