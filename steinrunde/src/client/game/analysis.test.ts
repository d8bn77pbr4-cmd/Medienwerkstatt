import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tileId } from '../../shared/tiles.ts';
import { analyze, joinGuard } from './analysis.ts';
import type { LSet } from './layout.ts';

const K = 0, R = 1, B = 2;
const t = (c: 0 | 1 | 2 | 3, v: number, copy: 0 | 1 = 0) => tileId(c, v, copy);
const run = (c: 0 | 1 | 2 | 3, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => t(c, from + i));
const sets = (...ids: number[][]): LSet[] => ids.map((s, i) => ({ k: `k${i}`, r: i, c: 0, ids: s }));
const first = { melded: false, firstMeldMin: 30, allowWrap: false };
const later = { melded: true, firstMeldMin: 30, allowWrap: false };

test('no change: ICH BIN FERTIG ends the turn without a move', () => {
  const a = analyze(sets(run(B, 3, 5)), [run(B, 3, 5)], [t(K, 1)], later);
  assert.equal(a.canCommit, true);
  assert.equal(a.endsWithoutMove, true);
  assert.equal(a.tableChanged, false);
});

test('rearranging without an own tile is not a move', () => {
  const a = analyze(sets(run(B, 3, 4), [t(B, 5)]), [run(B, 3, 5)], [t(K, 1)], later);
  assert.equal(a.canCommit, false);
  assert.equal(a.endsWithoutMove, false);
  assert.match(a.hint, /mindestens einen eigenen Stein/);
});

test('first meld counts points of own new sets only', () => {
  const rack = [...run(R, 10, 12), ...run(K, 1, 3)];
  const low = analyze(sets(run(K, 1, 3)), [], rack, first);
  assert.equal(low.canCommit, false);
  assert.equal(low.meldPoints, 6);
  assert.match(low.hint, /6 von 30/);
  const ok = analyze(sets(run(R, 10, 12)), [], rack, first);
  assert.equal(ok.canCommit, true);
  assert.equal(ok.meldPoints, 33);
});

test('before the first meld, sets on the table must stay untouched', () => {
  const table = [run(B, 3, 5)];
  const rack = [t(B, 6), ...run(R, 10, 12)];
  const a = analyze(sets(run(B, 3, 6), run(R, 10, 12)), table, rack, first);
  assert.equal(a.canCommit, false);
  assert.match(a.hint, /nicht verändern/);
  // after the first meld it is fine
  const b = analyze(sets(run(B, 3, 6)), table, [t(B, 6)], later);
  assert.equal(b.canCommit, true);
});

test('an invalid set blocks and explains why', () => {
  const a = analyze(sets([t(B, 3), t(B, 4)]), [], [t(B, 3), t(B, 4)], later);
  assert.equal(a.canCommit, false);
  assert.equal(a.allValid, false);
  assert.match(a.hint, /mindestens 3/);
});

test('joinGuard: before the first meld only own new sets may be joined', () => {
  const rack = new Set([...run(B, 6, 8)]);
  const own: LSet = { k: 'a', r: 0, c: 0, ids: run(B, 6, 8) };
  const old: LSet = { k: 'b', r: 1, c: 0, ids: run(B, 3, 5) };
  assert.equal(joinGuard(false, rack)(own, old), false);
  assert.equal(joinGuard(true, rack)(own, old), true);
  assert.equal(joinGuard(false, new Set([...run(B, 3, 8)]))(own, old), true);
});
