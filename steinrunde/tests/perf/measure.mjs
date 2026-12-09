// Performance measurement: phone emulation with CPU throttling against a running worker (TEST_HOOKS=1).
// Scenarios: (1) dragging a tile while it is my turn, (2) watching an opponent's live drafts,
// (3) idling on my turn with a running turn clock. Prints frame stats and CDP layout/style/script metrics.
// Run: node --experimental-strip-types tests/perf/measure.mjs [baseUrl] [--rate 4] [--json out.json]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { createRoom, addPlayer, startRound } from '../../src/shared/game.ts';
import { NUMBERED_TILES, seededRng, tileId } from '../../src/shared/tiles.ts';
import { DEFAULT_RULES, sanitizeRules } from '../../src/shared/settings.ts';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;
const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith('http')) ?? 'http://localhost:8787';
const RATE = args.includes('--rate') ? Number(args[args.indexOf('--rate') + 1]) : 4;
const OUT = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;

const browser = await chromium.launch();
const RULES = sanitizeRules({ ...DEFAULT_RULES, startTiles: 20, turnSeconds: 120 });
function seedFor(starter) {
  for (let seed = 1; seed < 5000; seed++) {
    const g = createRoom('PERFAA', { id: 'a', name: 'A' }, RULES, 0);
    addPlayer(g, { id: 'b', name: 'B' }, 0);
    startRound(g, 'a', seededRng(seed + g.round), 0);
    if (g.turn.idx === starter) return seed;
  }
  throw new Error('no seed');
}
const post = (p, b) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());

async function setup(browser, starter) {
  const host = await post('/api/rooms', { name: 'Anna', rules: RULES, seed: seedFor(starter) });
  const guest = await post(`/api/rooms/${host.code}/join`, { name: 'Ben' });
  const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/api/rooms/${host.code}/ws?token=${guest.token}`);
  const bot = { ws, view: null };
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.t === 'state') bot.view = m.view; });
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(([code, s]) => {
    localStorage.setItem('sr.name', 'Anna');
    const k = 'sr.sessions';
    const all = JSON.parse(localStorage.getItem(k) || '{}');
    all[code] = s;
    localStorage.setItem(k, JSON.stringify(all));
  }, [host.code, { code: host.code, token: host.token, playerId: host.playerId, name: 'Anna', joinedAt: Date.now() }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/r/${host.code}`);
  await page.getByRole('button', { name: /Runde starten/ }).click({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('.rack [data-tid]').length >= 20, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  return { page, ctx, cdp, bot };
}

const metricsOf = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const TRACE_CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline'];
async function record(page, cdp, fn) {
  await browser.startTracing(page, { categories: TRACE_CATS });
  const m0 = await metricsOf(cdp);
  await page.evaluate(() => {
    window.__f = []; window.__rec = true; let last = performance.now();
    const loop = (t) => { window.__f.push(t - last); last = t; if (window.__rec) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    window.__lt = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ type: 'longtask' }); } catch {}
  });
  const t0 = Date.now();
  await fn();
  const secs = (Date.now() - t0) / 1000;
  const frames = await page.evaluate(() => { window.__rec = false; return { f: window.__f.slice(2), lt: window.__lt }; });
  const m1 = await metricsOf(cdp);
  const trace = JSON.parse((await browser.stopTracing()).toString());
  const sum = (names) => Math.round(trace.traceEvents.filter((e) => names.includes(e.name) && e.dur).reduce((a, e) => a + e.dur, 0) / 1000);
  const f = frames.f.sort((a, b) => a - b);
  const d = (k) => m1[k] - m0[k];
  return {
    seconds: +secs.toFixed(1),
    fps: +(f.length / secs).toFixed(1),
    p50ms: +(f[Math.floor(f.length * 0.5)] ?? 0).toFixed(1),
    p95ms: +(f[Math.floor(f.length * 0.95)] ?? 0).toFixed(1),
    jank: f.filter((x) => x > 50).length,
    longTaskMs: Math.round(frames.lt),
    layouts: d('LayoutCount'),
    styleRecalcs: d('RecalcStyleCount'),
    layoutMs: Math.round(d('LayoutDuration') * 1000),
    styleMs: Math.round(d('RecalcStyleDuration') * 1000),
    scriptMs: Math.round(d('ScriptDuration') * 1000),
    taskMs: Math.round(d('TaskDuration') * 1000),
    paintMs: sum(['Paint', 'PaintImage']),
    rasterMs: sum(['RasterTask', 'ImageDecodeTask', 'Decode Image']),
  };
}

const results = {};

{ // 1) drag on my turn
  const { page, ctx, cdp, bot } = await setup(browser, 0);
  const tile = page.locator('.rack [data-tid]').nth(3);
  const b = await tile.boundingBox();
  const vw = page.viewportSize();
  results.drag = await record(page, cdp, async () => {
    for (let round = 0; round < 3; round++) {
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        await page.mouse.move(vw.width * (0.15 + 0.7 * t), vw.height * (0.7 - 0.45 * Math.sin(t * Math.PI)));
        await page.waitForTimeout(16);
      }
      await page.mouse.move(vw.width * 0.5, vw.height * 0.35);
      await page.mouse.up();
      await page.waitForTimeout(500);
    }
  });
  results.idleTurnClock = await record(page, cdp, () => page.waitForTimeout(5000));
  bot.ws.close(); await ctx.close();
}
{ // 2) watching drafts of the opponent
  const { page, ctx, cdp, bot } = await setup(browser, 1);
  for (let i = 0; i < 50 && !bot.view?.turn; i++) await new Promise((r) => setTimeout(r, 100));
  const rack = bot.view.rack;
  results.watchDrafts = await record(page, cdp, async () => {
    for (let i = 0; i < 40; i++) {
      const k = 3 + (i % 6);
      const sets = [];
      for (let s = 0; s * 3 < k * 2 && s < 6; s++) sets.push(rack.slice((s * 3 + i) % 14, ((s * 3 + i) % 14) + 3));
      bot.ws.send(JSON.stringify({ t: 'draft', n: bot.view.turn.n, table: sets }));
      await new Promise((r) => setTimeout(r, 125));
    }
    await page.waitForTimeout(600);
  });
  bot.ws.close(); await ctx.close();
}
{ // 3) big table (21 sets, needs TEST_HOOKS=1): drag across the zoomed-out table
  const { page, ctx, cdp, bot } = await setup(browser, 0);
  const code = page.url().split('/r/')[1].slice(0, 6);
  const t = (c, v, copy = 0) => tileId(c, v, copy);
  const run = (c, a, b) => Array.from({ length: b - a + 1 }, (_, i) => t(c, a + i));
  const many = [
    ...[0, 1, 2, 3].flatMap((c) => [run(c, 1, 3), run(c, 4, 6), run(c, 7, 9), run(c, 10, 12)]),
    ...[1, 2, 3, 4].map((v) => [t(0, v, 1), t(1, v, 1), t(2, v, 1)]),
    [t(1, 5, 1), NUMBERED_TILES, t(1, 7, 1)],
  ];
  const rackA = [5, 6, 7, 8, 9, 10, 11, 12, 13].map((v) => t(3, v, 1)).concat([t(0, 13), t(1, 13), t(2, 13), t(3, 13), t(0, 9, 1)]);
  const res = await post(`/api/rooms/${code}/test`, { table: many, racks: [rackA, [t(0, 10, 1), t(1, 10, 1)]], melded: [true, true], turn: 0 });
  if (!res.ok) throw new Error('test hook missing: start the worker with TEST_HOOKS=1');
  await page.waitForFunction((n) => document.querySelectorAll('.board [data-tid]').length === n, many.flat().length);
  await page.waitForTimeout(1200);
  const tile = page.locator('.rack [data-tid]').nth(3);
  const b = await tile.boundingBox();
  const vw = page.viewportSize();
  results.dragBigTable = await record(page, cdp, async () => {
    for (let round = 0; round < 3; round++) {
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      for (let i = 0; i <= 60; i++) {
        const k = i / 60;
        await page.mouse.move(vw.width * (0.15 + 0.7 * k), vw.height * (0.7 - 0.45 * Math.sin(k * Math.PI)));
        await page.waitForTimeout(16);
      }
      await page.mouse.move(vw.width * 0.5, vw.height * 0.35);
      await page.mouse.up();
      await page.waitForTimeout(500);
    }
  });
  bot.ws.close(); await ctx.close();
}
await browser.close();
console.table(results);
if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 2));
