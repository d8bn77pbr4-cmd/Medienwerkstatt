import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allTileIds, face, isJoker, seededRng, shuffle, tileId, tilePenalty, NUMBERED_TILES } from './tiles.ts';
import { checkSet, joinRuns, mergeRuns, setKey } from './rules.ts';
import { DEFAULT_RULES, sanitizeRules } from './settings.ts';
import { normalizeCode } from './protocol.ts';

const K = 0, R = 1, B = 2, O = 3; // black, red, blue, orange
const t = (c: 0 | 1 | 2 | 3, v: number, copy: 0 | 1 = 0) => tileId(c, v, copy);
const J1 = NUMBERED_TILES, J2 = NUMBERED_TILES + 1;

test('106 tiles: 4 colours x 13 values x 2 copies + 2 jokers', () => {
  const ids = allTileIds(2);
  assert.equal(ids.length, 106);
  assert.equal(ids.filter(isJoker).length, 2);
  const counts = new Map<string, number>();
  for (const id of ids.filter((i) => !isJoker(i))) {
    const f = face(id);
    const k = `${f.color}-${f.value}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  assert.equal(counts.size, 52);
  assert.ok([...counts.values()].every((n) => n === 2));
  assert.equal(allTileIds(4).length, 108);
  assert.equal(allTileIds(0).length, 104);
});

test('shuffle keeps every tile and is deterministic with a seed', () => {
  const a = shuffle(allTileIds(2), seededRng(7));
  const b = shuffle(allTileIds(2), seededRng(7));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((x, y) => x - y), allTileIds(2));
  assert.notDeepEqual(a, allTileIds(2));
});

test('groups: 3 or 4 tiles, same number, different colours', () => {
  assert.equal(checkSet([t(K, 7), t(R, 7), t(B, 7)], false).kind, 'group');
  assert.equal(checkSet([t(K, 7), t(R, 7), t(B, 7), t(O, 7)], false).ok, true);
  assert.equal(checkSet([t(K, 7), t(R, 7)], false).ok, false);
  assert.equal(checkSet([t(K, 7), t(K, 7, 1), t(B, 7)], false).ok, false, 'colour twice');
  assert.equal(checkSet([t(K, 7), t(R, 8), t(B, 7)], false).ok, false);
  assert.equal(checkSet([t(K, 7), t(R, 7), t(B, 7), t(O, 7), J1], false).ok, false, 'five tiles');
  assert.equal(checkSet([t(K, 7), t(R, 7), t(B, 7)], false).points, 21);
});

test('runs: one colour, consecutive, at least 3, order of laying does not matter', () => {
  assert.equal(checkSet([t(B, 3), t(B, 4), t(B, 5)], false).kind, 'run');
  assert.deepEqual(checkSet([t(B, 5), t(B, 3), t(B, 4)], false).order, [t(B, 3), t(B, 4), t(B, 5)]);
  assert.equal(checkSet([t(B, 3), t(B, 4), t(R, 5)], false).ok, false);
  assert.equal(checkSet([t(B, 3), t(B, 5), t(B, 6)], false).ok, false);
  assert.equal(checkSet([t(B, 3), t(B, 3, 1), t(B, 4)], false).ok, false);
  const full = Array.from({ length: 13 }, (_, i) => t(O, i + 1));
  assert.equal(checkSet(full, false).ok, true);
  assert.equal(checkSet(full, false).points, 91);
});

test('jokers fill gaps and ends; joker-only sets are invalid', () => {
  const gap = checkSet([t(R, 4), J1, t(R, 6)], false);
  assert.equal(gap.ok, true);
  assert.deepEqual(gap.values, [4, 5, 6]);
  const end = checkSet([t(R, 12), t(R, 13), J1], false);
  assert.deepEqual(end.values, [11, 12, 13], 'cannot go past 13, joker goes low');
  assert.deepEqual(checkSet([J1, t(R, 12), t(R, 13)], false).values, [11, 12, 13]);
  assert.deepEqual(checkSet([J1, t(R, 1), t(R, 2)], false).values, [1, 2, 3]);
  assert.equal(checkSet([J1, J2, t(K, 9)], false).ok, true);
  assert.equal(checkSet([J1, J2], false).ok, false);
  assert.equal(checkSet([J1, J2, J1 + 2], false).ok, false);
  const grp = checkSet([t(K, 9), t(R, 9), J1], false);
  assert.equal(grp.kind, 'group');
  assert.equal(grp.points, 27);
});

test('jokers keep the position the player chose', () => {
  assert.deepEqual(checkSet([t(B, 4), t(B, 5), J1], false).values, [4, 5, 6]);
  assert.deepEqual(checkSet([J1, t(B, 4), t(B, 5)], false).values, [3, 4, 5]);
});

test('one real tile with jokers: the stronger reading counts', () => {
  const c = checkSet([t(K, 10), J1, J2], false);
  assert.equal(c.ok, true);
  assert.equal(c.points, 33, 'run 10-11-12 beats group 10-10-10');
});

test('wrap past 13 only when enabled, at most 13 tiles', () => {
  const s = [t(K, 12), t(K, 13), t(K, 1)];
  assert.equal(checkSet(s, false).ok, false);
  assert.equal(checkSet(s, true).ok, true);
  assert.equal(checkSet([t(K, 13), t(K, 1), t(K, 2)], true).ok, true);
  assert.equal(checkSet([t(K, 12), t(K, 13), t(K, 1), t(K, 2)], true).ok, true);
  assert.equal(checkSet([t(K, 1), t(K, 13), t(K, 12)], true).ok, true, 'any order');
  assert.equal(checkSet([t(K, 11), t(K, 13), t(K, 1)], true).ok, false, 'gap');
  const all = Array.from({ length: 13 }, (_, i) => t(K, ((i + 10) % 13) + 1));
  assert.equal(checkSet(all, true).ok, true);
  assert.equal(checkSet([...all, J1], true).ok, false, '14 tiles');
});

test('setKey ignores order', () => {
  assert.equal(setKey([3, 1, 2]), setKey([2, 3, 1]));
});

test('penalty values: numbers count face value, jokers the rule value', () => {
  assert.equal(tilePenalty(t(R, 9), 30), 9);
  assert.equal(tilePenalty(J1, 30), 30);
  assert.equal(tilePenalty(J1, 50), 50);
});

test('rule profiles are clamped and cleaned', () => {
  assert.deepEqual(sanitizeRules(undefined), DEFAULT_RULES);
  const r = sanitizeRules({ startTiles: 99, firstMeldMin: -5, jokerCount: 9, turnSeconds: 5, allowWrap: true, note: 'a\u0000b', x: 1 });
  assert.equal(r.startTiles, 20);
  assert.equal(r.firstMeldMin, 0);
  assert.equal(r.jokerCount, 4);
  assert.equal(r.turnSeconds, 15);
  assert.equal(r.allowWrap, true);
  assert.equal(r.note, 'ab');
  assert.equal((r as unknown as Record<string, unknown>).x, undefined);
});

test('room codes are normalised', () => {
  assert.equal(normalizeCode('k7m x2p'), 'K7MX2P');
  assert.equal(normalizeCode('K7M-X2P'), 'K7MX2P');
  assert.equal(normalizeCode('K7M0X2'), null, 'no zero in the alphabet');
  assert.equal(normalizeCode('ABC'), null);
});

test('joinRuns: continuing runs of one colour join, groups and gaps do not', () => {
  const B = 2, R = 1, K = 0;
  const t = (c: 0 | 1 | 2 | 3, v: number) => tileId(c, v, 0);
  const J = NUMBERED_TILES;
  assert.deepEqual(joinRuns([t(B, 3), t(B, 4), t(B, 5)], [t(B, 6), t(B, 7), t(B, 8)], false), [3, 4, 5, 6, 7, 8].map((v) => t(B, v)));
  assert.deepEqual(joinRuns([t(B, 6), t(B, 7), t(B, 8)], [t(B, 3), t(B, 4), t(B, 5)], false)?.length, 6, 'order does not matter');
  assert.equal(joinRuns([t(B, 3), t(B, 4), t(B, 5)], [t(B, 7), t(B, 8), t(B, 9)], false), null, 'gap');
  assert.equal(joinRuns([t(B, 3), t(B, 4), t(B, 5)], [t(R, 6), t(R, 7), t(R, 8)], false), null, 'colour');
  assert.equal(joinRuns([t(B, 5), t(R, 5), t(K, 5)], [t(B, 6), t(B, 7), t(B, 8)], false), null, 'group');
  assert.ok(joinRuns([t(B, 4), J, t(B, 6)], [t(B, 7), t(B, 8), t(B, 9)], false), 'joker inside');
  const long = [1, 2, 3, 4, 5, 6, 7].map((v) => t(B, v));
  assert.ok(joinRuns(long, [8, 9, 10, 11, 12, 13].map((v) => t(B, v)), false), '13 tiles is fine');
  assert.equal(joinRuns([t(B, 11), t(B, 12), t(B, 13)], [t(B, 1), t(B, 2), t(B, 3)], false), null, 'no wrap');
  assert.ok(joinRuns([t(B, 11), t(B, 12), t(B, 13)], [t(B, 1), t(B, 2), t(B, 3)], true), 'wrap house rule');
});

test('mergeRuns joins chains and respects a veto', () => {
  const t = (v: number) => tileId(2, v, 0);
  const sets = [[t(1), t(2), t(3)], [t(7), t(8), t(9)], [t(4), t(5), t(6)]];
  const all = mergeRuns(sets, false);
  assert.equal(all.sets.length, 1);
  assert.equal(all.sets[0].length, 9);
  const none = mergeRuns(sets, false, () => false);
  assert.equal(none.sets.length, 3);
});

test('strict joker check: retrieved jokers need two tiles from the rack in their set', async () => {
  const { strictJokerError } = await import('./rules.ts');
  const { NUMBERED_TILES: N, tileId: id } = await import('./tiles.ts');
  const J = N;
  const old = [[id(1, 4), J, id(1, 6)]];
  // the joker stays with its set (it was extended): not retrieved
  assert.equal(strictJokerError(old, [[id(1, 4), J, id(1, 6), id(1, 7)]], new Set([id(1, 7)])), null);
  // retrieved into a set with one own tile
  assert.ok(strictJokerError(old, [[id(1, 4), id(1, 5), id(1, 6)], [id(0, 9), id(2, 9), J]], new Set([id(1, 5), id(0, 9)])));
  // retrieved with two own tiles
  assert.equal(strictJokerError(old, [[id(1, 4), id(1, 5), id(1, 6)], [id(0, 9), id(2, 9), J]], new Set([id(1, 5), id(0, 9), id(2, 9)])), null);
});
