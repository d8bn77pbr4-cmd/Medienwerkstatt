// Protocol test against a running worker (default http://localhost:8787, needs TEST_HOOKS=1 for seeds).
// Run: node --experimental-strip-types tests/e2e/protocol.mjs [baseUrl]
import assert from 'node:assert/strict';
import { findSeed } from './helpers.mjs';
import { DEFAULT_RULES } from '../../src/shared/settings.ts';

const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) ?? process.env.BASE_URL ?? 'http://localhost:8787';
const LIVE = process.argv.includes('--live');
const WS_BASE = BASE.replace(/^http/, 'ws');
const results = [];
const step = async (name, fn) => {
  try { await fn(); results.push(['ok', name]); console.log(`ok   ${name}`); }
  catch (e) { results.push(['FAIL', name]); console.log(`FAIL ${name}: ${e.message}`); throw e; }
};

async function api(path, body) {
  const res = await fetch(BASE + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

class Client {
  constructor(code, token) {
    this.msgs = [];
    this.raw = [];
    this.waiters = [];
    this.closed = null;
    this.ws = new WebSocket(`${WS_BASE}/api/rooms/${code}/ws?token=${encodeURIComponent(token)}`);
    this.ws.addEventListener('message', (e) => {
      this.raw.push(String(e.data));
      const m = JSON.parse(e.data);
      this.msgs.push(m);
      if (m.t === 'state') this.view = m.view;
      this.flush();
    });
    this.ws.addEventListener('close', (e) => { this.closed = e.code; this.flush(); });
  }
  flush() { this.waiters = this.waiters.filter((w) => !w()); }
  waitFor(pred, ms = 5000, label = 'condition') {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), ms);
      const check = () => { const hit = pred(this); if (hit) { clearTimeout(t); resolve(hit); return true; } return false; };
      if (!check()) this.waiters.push(check);
    });
  }
  /** Waits for the next message matching pred that arrives after this call. */
  next(pred, ms, label) { const from = this.msgs.length; return this.waitFor((c) => c.msgs.slice(from).find(pred), ms, label); }
  send(m) { this.ws.send(JSON.stringify(m)); }
  close() { this.ws.close(); }
}

const seedInfo = findSeed();
console.log(`seed ${seedInfo.seed}, starter index ${seedInfo.starterIndex}, meld ${seedInfo.meld.points} pts`);
let A, B, code, host, guest;

await step('health', async () => { const r = await api('/api/health'); assert.equal(r.status, 200); });
await step('create room with seed', async () => {
  const r = await api('/api/rooms', { name: 'Anna', rules: DEFAULT_RULES, seed: seedInfo.seed });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  host = r.data; code = r.data.code;
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
});
await step('join room', async () => {
  const r = await api(`/api/rooms/${code}/join`, { name: 'Ben' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  guest = r.data;
  const dup = await api(`/api/rooms/${code}/join`, { name: 'Ben' });
  assert.equal(dup.status, 200, 'same name gets renamed, not refused');
});
await step('info of unknown room is 404 or exists:false', async () => {
  const r = await api('/api/rooms/ZZZZZZ/info');
  assert.ok(r.status === 404 || r.data.exists === false);
});
await step('bad token is rejected with 4001', async () => {
  const c = new Client(code, 'nope');
  await c.waitFor((x) => x.closed !== null, 5000, 'close');
  assert.equal(c.closed, 4001);
});
await step('both sockets get the lobby state', async () => {
  A = new Client(code, host.token);
  B = new Client(code, guest.token);
  await A.waitFor((c) => c.view?.players.length === 3, 5000, 'A view');
  await B.waitFor((c) => c.view?.phase === 'lobby', 5000, 'B view');
  // third player (renamed duplicate) – kick it so we play 1:1
  const extra = A.view.players.find((p) => p.id !== host.playerId && p.id !== guest.playerId);
  A.send({ t: 'kick', id: extra.id });
  await A.waitFor((c) => c.view.players.length === 2, 5000, 'kick');
});
await step('guest cannot start', async () => {
  B.send({ t: 'start' });
  const m = await B.next((m) => m.t === 'error', 3000, 'error');
  assert.ok(m.message.length > 0);
});
await step('host starts, racks are private', async () => {
  A.send({ t: 'start' });
  await A.waitFor((c) => c.view.phase === 'playing', 5000, 'A playing');
  await B.waitFor((c) => c.view.phase === 'playing', 5000, 'B playing');
  // the starter has already drawn the mandatory tile of the first turn
  const [act, wait] = A.view.turn.playerId === host.playerId ? [A, B] : [B, A];
  assert.equal(act.view.rack.length, 15);
  assert.equal(wait.view.rack.length, 14);
  assert.equal(A.view.poolCount, 106 - 29);
  assert.ok(act.view.rack.includes(act.view.turn.drawn), 'drawn tile is in the own rack');
  assert.equal(wait.view.turn.drawn, null, 'nobody else sees the drawn tile');
  const overlap = A.view.rack.filter((id) => B.view.rack.includes(id));
  assert.deepEqual(overlap, []);
  for (const raw of [...A.raw, ...B.raw]) assert.ok(!raw.includes('"pool":') && !raw.includes('"auth"') && !raw.includes('token'), 'no pool/auth/token in frames');
  for (const raw of B.raw) for (const p of JSON.parse(raw).view?.players ?? []) assert.ok(!('rack' in p));
});
const starter = () => (A.view.turn.playerId === host.playerId ? [A, B] : [B, A]);
await step(LIVE ? 'seed is ignored in production' : 'deal matches the seeded engine', async () => {
  const [act] = starter();
  const same = JSON.stringify([...act.view.rack].sort((a, b) => a - b)) === JSON.stringify([...seedInfo.rack].sort((a, b) => a - b));
  if (LIVE) { assert.ok(!same, 'production must not honour test seeds'); return; }
  const order = [host.playerId, guest.playerId];
  assert.equal(order.indexOf(act.view.turn.playerId), seedInfo.starterIndex);
  assert.ok(same);
});
await step('there is no draw command any more', async () => {
  const [act] = starter();
  const rack = act.view.rack.length;
  act.send({ t: 'draw', n: act.view.turn.n });
  await act.next((m) => m.t === 'error', 3000, 'error');
  assert.equal(act.view.rack.length, rack);
});
await step('player not on turn is refused', async () => {
  const [, wait] = starter();
  wait.send({ t: 'commit', n: wait.view.turn.n, table: wait.view.table });
  const m = await wait.next((m) => m.t === 'error', 3000, 'error');
  assert.match(m.message, /nicht am Zug/i);
});
await step('invalid set is refused without penalty', async () => {
  const [act] = starter();
  const before = act.view.rack.length;
  act.send({ t: 'commit', n: act.view.turn.n, table: [act.view.rack.slice(0, 2)] });
  await act.next((m) => m.t === 'error', 3000, 'error');
  assert.equal(act.view.rack.length, before);
  assert.equal(act.view.table.length, 0);
});
await step('stealing a tile not in the rack is refused', async () => {
  const [act, wait] = starter();
  act.send({ t: 'commit', n: act.view.turn.n, table: [wait.view.rack.slice(0, 3)] });
  await act.next((m) => m.t === 'error', 3000, 'error');
  assert.equal(act.view.table.length, 0);
});
await step('draft is relayed to the other player', async () => {
  const [act, wait] = starter();
  const ids = LIVE ? act.view.rack.slice(0, 3) : seedInfo.meld.sets[0];
  act.send({ t: 'draft', n: act.view.turn.n, table: [ids], pos: [[1, 2]] });
  const d = await wait.next((m) => m.t === 'draft', 3000, 'draft');
  assert.deepEqual(d.table, [ids]);
  assert.deepEqual(d.pos, [[1, 2]]);
});
if (!LIVE) await step('valid first meld is accepted', async () => {
  const [act, wait] = starter();
  const n = act.view.turn.n;
  act.send({ t: 'commit', n, table: seedInfo.meld.sets, pos: seedInfo.meld.sets.map((_, i) => [i * 2, 3]) });
  await wait.waitFor((c) => c.view.table.length === seedInfo.meld.sets.length && c.view.turn.n !== n, 5000, 'table update');
  await act.waitFor((c) => c.view.turn.n !== n, 5000, 'own update');
  assert.equal(act.view.rack.length, 15 - seedInfo.meld.sets.flat().length);
  assert.deepEqual(wait.view.tablePos, seedInfo.meld.sets.map((_, i) => [i * 2, 3]), 'position hints travel with the table');
  assert.equal(wait.view.rack.length, 15, 'the next player drew at turn start');
  assert.ok(wait.view.players.find((p) => p.id === act.view.you).melded);
});
await step('stale turn number is refused', async () => {
  const [act] = starter();
  act.send({ t: 'commit', n: act.view.turn.n - 1, table: act.view.table });
  await act.next((m) => m.t === 'error', 3000, 'error');
});
await step('ending the turn without a move: no extra tile, the next player draws', async () => {
  const [act, wait] = starter();
  const n = act.view.turn.n;
  const mine = act.view.rack.length;
  const theirs = wait.view.rack.length;
  const pool = act.view.poolCount;
  act.send({ t: 'commit', n, table: act.view.table });
  await wait.waitFor((c) => c.view.turn.n !== n, 5000, 'turn change');
  await act.waitFor((c) => c.view.turn.n !== n, 5000, 'own update');
  assert.equal(act.view.rack.length, mine, 'no draw after the turn');
  assert.equal(wait.view.rack.length, theirs + 1, 'draw at the start of the next turn');
  assert.equal(act.view.poolCount, pool - 1);
  assert.ok(wait.view.rack.includes(wait.view.turn.drawn));
  assert.equal(act.view.turn.drawn, null);
});
await step('reconnect with same token restores the rack', async () => {
  const rack = [...A.view.rack].sort();
  A.close();
  await A.waitFor((c) => c.closed !== null, 3000, 'closed');
  await B.waitFor((c) => c.view.players.find((p) => p.id === host.playerId).connected === false, 5000, 'offline shown');
  A = new Client(code, host.token);
  await A.waitFor((c) => c.view?.phase === 'playing', 5000, 'state again');
  assert.deepEqual([...A.view.rack].sort(), rack);
});
await step('room info shows players', async () => {
  const r = await api(`/api/rooms/${code}/info`);
  assert.equal(r.data.exists, true);
  assert.equal(r.data.phase, 'playing');
});
await step('host kicks guest, guest socket closes with 4003', async () => {
  A.send({ t: 'kick', id: guest.playerId });
  await B.waitFor((c) => c.closed !== null, 5000, 'guest closed');
  assert.equal(B.closed, 4003);
  const again = new Client(code, guest.token);
  await again.waitFor((c) => c.closed !== null, 5000, 'reject');
  assert.ok([4001, 4003].includes(again.closed));
});
A.close();
console.log(`\n${results.filter((r) => r[0] === 'ok').length}/${results.length} protocol steps passed`);
process.exit(0);
