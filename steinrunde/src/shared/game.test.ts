import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUMBERED_TILES, seededRng, tileId } from './tiles.ts';
import {
  addPlayer, commit, createRoom, draw, GameError, removePlayer, setRules, skipTurn, startRound, timeout, viewFor,
  type GameState,
} from './game.ts';

const K = 0, R = 1, B = 2, O = 3;
const t = (c: 0 | 1 | 2 | 3, v: number, copy: 0 | 1 = 0) => tileId(c, v, copy);
const J1 = NUMBERED_TILES, J2 = NUMBERED_TILES + 1;
const NOW = 1_000_000;

function game(players = 2, rules: Record<string, unknown> = {}): GameState {
  const s = createRoom('ABCDEF', { id: 'p0', name: 'Anna' }, rules, NOW);
  for (let i = 1; i < players; i++) addPlayer(s, { id: `p${i}`, name: `Spieler ${i}` }, NOW);
  startRound(s, 'p0', seededRng(1), NOW);
  // deterministic: p0 starts, racks are set by each test
  s.turn!.idx = 0;
  s.startIdx = 0;
  return s;
}

function setup(s: GameState, racks: number[][], table: number[][] = [], pool?: number[]) {
  const used = new Set([...racks.flat(), ...table.flat()]);
  racks.forEach((r, i) => (s.players[i].rack = [...r]));
  s.table = table.map((x) => [...x]);
  s.pool = pool ?? s.pool.filter((id) => !used.has(id));
}

const n = (s: GameState) => s.turn!.n;

function expectError(fn: () => unknown, code: string) {
  assert.throws(fn, (e: unknown) => e instanceof GameError && e.code === code);
}

test('deal: 14 tiles each, the rest in the pool, nobody sees other racks', () => {
  const s = createRoom('ABCDEF', { id: 'p0', name: 'Anna' }, {}, NOW);
  addPlayer(s, { id: 'p1', name: 'Ben' }, NOW);
  addPlayer(s, { id: 'p2', name: 'Cem' }, NOW);
  startRound(s, 'p0', seededRng(3), NOW);
  assert.ok(s.players.every((p) => p.rack.length === 14));
  assert.equal(s.pool.length, 106 - 42);
  const all = [...s.pool, ...s.players.flatMap((p) => p.rack)].sort((a, b) => a - b);
  assert.deepEqual(all, Array.from({ length: 106 }, (_, i) => i));

  const v = viewFor(s, 'p1', new Set(['p1']), NOW);
  assert.deepEqual(v.rack, s.players[1].rack);
  const json = JSON.stringify(v);
  assert.ok(!json.includes('"pool"'));
  for (const id of s.players[0].rack) assert.ok(!v.rack.includes(id));
  assert.deepEqual(v.players.map((p) => p.count), [14, 14, 14]);
  assert.equal(v.poolCount, 106 - 42);
});

test('only the host starts; at least 2 players; nobody joins a running game', () => {
  const s = createRoom('ABCDEF', { id: 'p0', name: 'Anna' }, {}, NOW);
  expectError(() => startRound(s, 'p0', seededRng(1), NOW), 'few');
  addPlayer(s, { id: 'p1', name: 'anna' }, NOW);
  assert.equal(s.players[1].name, 'anna 2', 'names are unique');
  expectError(() => startRound(s, 'p1', seededRng(1), NOW), 'host');
  startRound(s, 'p0', seededRng(1), NOW);
  expectError(() => addPlayer(s, { id: 'p9', name: 'Zoe' }, NOW), 'started');
  expectError(() => setRules(s, 'p0', {}, NOW), 'playing');
});

test('draw ends the turn and moves exactly one tile', () => {
  const s = game();
  const before = s.pool.length;
  draw(s, 'p0', n(s), NOW);
  assert.equal(s.players[0].rack.length, 15);
  assert.equal(s.pool.length, before - 1);
  assert.equal(s.players[s.turn!.idx].id, 'p1');
});

test('wrong player and stale turn numbers are refused (no double moves)', () => {
  const s = game();
  const turn = n(s);
  expectError(() => draw(s, 'p1', turn, NOW), 'turn');
  draw(s, 'p0', turn, NOW);
  expectError(() => draw(s, 'p0', turn, NOW), 'turn');
  expectError(() => draw(s, 'p1', turn, NOW), 'stale');
});

test('first meld needs 30 points from own tiles', () => {
  const s = game();
  setup(s, [[t(R, 10), t(R, 11), t(R, 12), t(K, 1), t(K, 2), t(K, 3)], [t(B, 5)]]);
  expectError(() => commit(s, 'p0', n(s), [[t(K, 1), t(K, 2), t(K, 3)]], false, NOW), 'meld-low');
  commit(s, 'p0', n(s), [[t(R, 12), t(R, 10), t(R, 11)]], false, NOW);
  assert.equal(s.players[0].melded, true);
  assert.deepEqual(s.table, [[t(R, 10), t(R, 11), t(R, 12)]], 'runs are stored in order');
  assert.deepEqual(s.players[0].rack, [t(K, 1), t(K, 2), t(K, 3)]);
});

test('before the first meld, table sets must stay untouched', () => {
  const s = game();
  const onTable = [t(B, 7), t(B, 8), t(B, 9)];
  setup(s, [[t(B, 10), t(O, 10), t(K, 10), t(R, 10)], [t(K, 5)]], [onTable]);
  expectError(() => commit(s, 'p0', n(s), [[...onTable, t(B, 10)], [t(O, 10), t(K, 10), t(R, 10)]], false, NOW), 'meld-touch');
  commit(s, 'p0', n(s), [onTable, [t(O, 10), t(K, 10), t(R, 10), t(B, 10)]], false, NOW);
  assert.equal(s.table.length, 2);
});

test('after the first meld, sets may be rearranged; table tiles never go back', () => {
  const s = game();
  s.players[0].melded = true;
  const run = [t(B, 3), t(B, 4), t(B, 5), t(B, 6)];
  setup(s, [[t(K, 6), t(R, 6)], [t(K, 5)]], [run]);
  // take the blue 6 and build a group with own tiles
  commit(s, 'p0', n(s), [[t(B, 3), t(B, 4), t(B, 5)], [t(B, 6), t(K, 6), t(R, 6)]], false, NOW);
  assert.equal(s.players[0].rack.length, 0);
  assert.equal(s.phase, 'ended', 'empty rack wins');

  const s2 = game();
  s2.players[0].melded = true;
  setup(s2, [[t(K, 6)], [t(K, 5)]], [run]);
  expectError(() => commit(s2, 'p0', n(s2), [[t(B, 3), t(B, 4), t(B, 5)]], false, NOW), 'bad');
});

test('a move must use at least one own tile and leave only valid sets', () => {
  const s = game();
  s.players[0].melded = true;
  const run = [t(B, 3), t(B, 4), t(B, 5), t(B, 6)];
  setup(s, [[t(K, 9), t(O, 1)], [t(K, 5)]], [run]);
  expectError(() => commit(s, 'p0', n(s), [[t(B, 3), t(B, 4)], [t(B, 5), t(B, 6)]], false, NOW), 'none');
  expectError(() => commit(s, 'p0', n(s), [run, [t(K, 9)]], false, NOW), 'invalid');
  expectError(() => commit(s, 'p0', n(s), [run, [t(R, 13)]], false, NOW), 'bad');
  expectError(() => commit(s, 'p0', n(s), [run, [t(K, 9), t(K, 9)]], false, NOW), 'bad');
});

test('joker can be swapped out and must be used again in the same turn', () => {
  const s = game();
  s.players[0].melded = true;
  const withJoker = [t(R, 4), J1, t(R, 6)];
  setup(s, [[t(R, 5), t(K, 8), t(B, 8)], [t(K, 5)]], [withJoker]);
  // joker to the rack: refused
  expectError(() => commit(s, 'p0', n(s), [[t(R, 4), t(R, 5), t(R, 6)]], false, NOW), 'bad');
  // joker reused in a new group
  commit(s, 'p0', n(s), [[t(R, 4), t(R, 5), t(R, 6)], [t(K, 8), t(B, 8), J1]], false, NOW);
  assert.equal(s.players[0].rack.length, 0);
});

test('invalid move with penalty rule: player draws penalty tiles and the table stays', () => {
  const s = game(2, { invalidPenalty: 3 });
  setup(s, [[t(K, 1), t(K, 2), t(K, 3)], [t(K, 5)]]);
  const pool = s.pool.length;
  expectError(() => commit(s, 'p0', n(s), [[t(K, 1), t(K, 2), t(K, 3)]], false, NOW), 'meld-low');
  const r = commit(s, 'p0', n(s), [[t(K, 1), t(K, 2), t(K, 3)]], true, NOW);
  assert.equal(r.penalized, true);
  assert.equal(s.players[0].rack.length, 6);
  assert.equal(s.pool.length, pool - 3);
  assert.deepEqual(s.table, []);
  assert.equal(s.players[s.turn!.idx].id, 'p1');
});

test('draw does not end the turn when the house rule says so', () => {
  const s = game(2, { drawEndsTurn: false, firstMeldMin: 0 });
  setup(s, [[t(K, 1), t(K, 2)], [t(K, 5)]]);
  draw(s, 'p0', n(s), NOW);
  assert.equal(s.players[s.turn!.idx].id, 'p0');
  expectError(() => draw(s, 'p0', n(s), NOW), 'drew');
  commit(s, 'p0', n(s), [], false, NOW); // just end the turn
  assert.equal(s.players[s.turn!.idx].id, 'p1');
});

test('timeout draws tiles (plus penalty) and passes the turn; stale alarms do nothing', () => {
  const s = game(2, { turnSeconds: 60, timeoutPenalty: 2 });
  const turn = n(s);
  assert.equal(s.turn!.deadline, NOW + 60_000);
  assert.equal(timeout(s, turn, NOW + 30_000), false, 'too early');
  assert.equal(timeout(s, turn, NOW + 60_000), true);
  assert.equal(s.players[0].rack.length, 14 + 3);
  assert.equal(timeout(s, turn, NOW + 120_000), false, 'old turn');
});

test('host may skip only offline players', () => {
  const s = game();
  expectError(() => skipTurn(s, 'p1', n(s), new Set(), NOW), 'host');
  expectError(() => skipTurn(s, 'p0', n(s), new Set(['p0']), NOW), 'online');
  skipTurn(s, 'p0', n(s), new Set(), NOW);
  assert.equal(s.players[s.turn!.idx].id, 'p1');
});

test('round end by empty rack: winner gets the others’ points, jokers count 30', () => {
  const s = game(3);
  s.players[0].melded = true;
  setup(s, [[t(K, 1), t(K, 2), t(K, 3)], [t(R, 9), J1], [t(B, 2), t(B, 4)]]);
  commit(s, 'p0', n(s), [[t(K, 1), t(K, 2), t(K, 3)]], false, NOW);
  const r = s.result!;
  assert.equal(r.reason, 'out');
  assert.equal(r.winnerId, 'p0');
  assert.deepEqual(r.rows.map((x) => x.score), [45, -39, -6]);
  assert.deepEqual(s.players.map((p) => p.total), [45, -39, -6]);
  // next round keeps totals and rotates the start player
  startRound(s, 'p0', seededRng(2), NOW);
  assert.equal(s.round, 2);
  assert.equal(s.turn!.idx, 1);
  assert.equal(s.players[0].total, 45);
});

test('empty pool: draws become passes, a full round of passes ends the game', () => {
  const s = game(2);
  setup(s, [[t(K, 5), t(K, 6)], [t(R, 1)]], [], []);
  draw(s, 'p0', n(s), NOW);
  draw(s, 'p1', n(s), NOW);
  assert.equal(s.phase, 'ended');
  assert.equal(s.result!.reason, 'blocked');
  assert.equal(s.result!.winnerId, 'p1');
  assert.deepEqual(s.result!.rows.map((x) => x.score), [-10, 10]);
});

test('kick during a game returns the rack to the pool and keeps turn order', () => {
  const s = game(3);
  const pool = s.pool.length;
  removePlayer(s, 'p0', 'p1', seededRng(1), NOW);
  assert.equal(s.players.length, 2);
  assert.equal(s.pool.length, pool + 14);
  assert.equal(s.players[s.turn!.idx].id, 'p0');
  expectError(() => removePlayer(s, 'p2', 'p0', seededRng(1), NOW), 'host');
  removePlayer(s, 'p2', 'p2', seededRng(1), NOW);
  assert.equal(s.phase, 'ended', 'one player left');
  assert.equal(s.result!.reason, 'abandoned');
});

test('host leaving hands the room to the next player', () => {
  const s = createRoom('ABCDEF', { id: 'p0', name: 'Anna' }, {}, NOW);
  addPlayer(s, { id: 'p1', name: 'Ben' }, NOW);
  removePlayer(s, 'p0', 'p0', seededRng(1), NOW);
  assert.equal(s.hostId, 'p1');
});

test('other players see that someone drew, but not which tile', () => {
  const s = game();
  draw(s, 'p0', n(s), NOW);
  const mine = viewFor(s, 'p0', new Set(), NOW).events.at(-1)!;
  const theirs = viewFor(s, 'p1', new Set(), NOW).events.at(-1)!;
  assert.equal(mine.ids.length, 1);
  assert.equal(theirs.ids.length, 0);
  assert.equal(theirs.count, 1);
});

test('wrap rule snapshot: wrap runs only count when the running game allows it', () => {
  const s = game(2, { allowWrap: true, firstMeldMin: 0 });
  setup(s, [[t(O, 12), t(O, 13), t(O, 1), t(K, 4)], [t(K, 5)]]);
  commit(s, 'p0', n(s), [[t(O, 12), t(O, 13), t(O, 1)]], false, NOW);
  const s2 = game(2, { firstMeldMin: 0 });
  setup(s2, [[t(O, 12), t(O, 13), t(O, 1), t(K, 4)], [t(K, 5)]]);
  expectError(() => commit(s2, 'p0', n(s2), [[t(O, 12), t(O, 13), t(O, 1)]], false, NOW), 'invalid');
});
