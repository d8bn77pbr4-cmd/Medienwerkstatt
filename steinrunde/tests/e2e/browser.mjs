// Browser test with two real players (desktop + phone) against a running worker.
// Run: node --experimental-strip-types tests/e2e/browser.mjs [baseUrl] [--shots dir] [--no-seed]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { findSeed } from './helpers.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith('http')) ?? process.env.BASE_URL ?? 'http://localhost:8787';
const shotDir = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const seeded = !args.includes('--no-seed');
const results = [];
const step = async (name, fn) => {
  try { await fn(); results.push(['ok', name]); console.log(`ok   ${name}`); }
  catch (e) { results.push(['FAIL', name]); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); throw e; }
};

const browser = await chromium.launch();
const errors = [];
const watch = (page, who) => {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|Failed to load resource/.test(m.text())) errors.push(`${who}: ${m.text()}`); });
};
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shotDir ? 2 : 1 });
const ctxB = await browser.newContext({ ...devices['iPhone 13'] });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
watch(A, 'A'); watch(B, 'B');
const framesB = [];
B.on('websocket', (ws) => ws.on('framereceived', (f) => framesB.push(String(f.payload))));

const starterArg = args.includes('--starter') ? Number(args[args.indexOf('--starter') + 1]) : null;
const seedInfo = seeded ? findSeed({ starter: starterArg }) : null;
let code;
const rackIds = async (page) => page.$$eval('.rack [data-tid]', (els) => els.map((e) => Number(e.getAttribute('data-tid'))));
const tableCount = (page) => page.locator('.board [data-tid]').count();
const noOverflow = async (page, label) => {
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(o <= 1, `${label}: horizontal overflow ${o}px`);
};

await step('home page loads with manifest and version', async () => {
  await A.goto(BASE + '/');
  await A.getByRole('button', { name: 'Neues Spiel' }).waitFor();
  const manifest = await A.evaluate(() => fetch('/manifest.webmanifest').then((r) => r.json()));
  assert.equal(manifest.display, 'standalone');
  assert.match(await A.locator('body').innerText(), /Seitenversion/);
  await noOverflow(A, 'home desktop');
});
await step('service worker registers', async () => {
  const ok = await A.evaluate(async () => {
    for (let i = 0; i < 40; i++) {
      const r = await navigator.serviceWorker.getRegistration();
      if (r?.active || r?.installing || r?.waiting) return true;
      await new Promise((res) => setTimeout(res, 250));
    }
    return false;
  });
  assert.ok(ok);
});
await step('app shell opens offline', async () => {
  await A.reload();
  const ctl = await A.evaluate(async () => {
    for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 250));
    const r = await navigator.serviceWorker.getRegistration();
    return { ctrl: !!navigator.serviceWorker.controller, a: r?.active?.state ?? null, i: r?.installing?.state ?? null, w: r?.waiting?.state ?? null };
  });
  assert.ok(ctl.ctrl, `no controlling worker: ${JSON.stringify(ctl)}`);
  await ctxA.setOffline(true);
  try {
    await A.goto(BASE + '/');
    await A.getByRole('button', { name: 'Neues Spiel' }).waitFor({ timeout: 5000 });
  } finally {
    await ctxA.setOffline(false);
  }
});
await step('host creates a room', async () => {
  await A.goto(BASE + '/neu' + (seedInfo ? `?seed=${seedInfo.seed}` : ''));
  await A.getByLabel('Dein Name').fill('Anna');
  await A.getByRole('button', { name: 'Raum erstellen' }).click();
  await A.waitForURL(/\/r\/[A-Z0-9]{6}/);
  code = A.url().split('/r/')[1].slice(0, 6);
  await A.getByText('Warte auf Mitspieler').waitFor();
});
await step('guest joins by link on a phone', async () => {
  await B.goto(`${BASE}/r/${code}`);
  await B.getByLabel('Dein Name').fill('Ben');
  await B.getByRole('button', { name: 'Mitspielen' }).click();
  await A.getByRole('button', { name: 'Runde starten' }).waitFor();
  await noOverflow(B, 'lobby phone');
});
await step('host starts: 14 tiles each, the starter draws the 15th', async () => {
  await A.getByRole('button', { name: 'Runde starten' }).click();
  await A.waitForFunction(() => document.querySelectorAll('.rack [data-tid]').length >= 14);
  await B.waitForFunction(() => document.querySelectorAll('.rack [data-tid]').length >= 14);
  await A.waitForTimeout(300);
  const [ra, rb] = [await rackIds(A), await rackIds(B)];
  assert.deepEqual([ra.length, rb.length].sort(), [14, 15]);
  assert.deepEqual(ra.filter((id) => rb.includes(id)), []);
  for (const raw of framesB) for (const id of ra) assert.ok(!new RegExp(`"rack":\\[[^\\]]*\\b${id}\\b`).test(raw) || rb.includes(id), 'A rack id leaked to B');
});
let act, wait;
const tileSlot = (page) => page.$$eval('.rack [data-tid]', (els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-tid'), e.style.transform])));
await step('active player is shown with the drawn tile highlighted', async () => {
  const aTurn = await A.locator('.game.my-turn').count();
  [act, wait] = aTurn ? [A, B] : [B, A];
  assert.equal((await rackIds(act)).length, 15);
  await act.locator('.turn-banner', { hasText: 'Du bist dran' }).waitFor({ timeout: 3000 });
  assert.equal(await act.locator('.rack .tile.drawn').count(), 1, 'drawn tile is highlighted');
  assert.equal(await wait.locator('.game.my-turn').count(), 0);
  assert.ok(await wait.locator('.btn.finish').isDisabled());
  assert.equal(await act.getByRole('button', { name: /Stein ziehen/ }).count(), 0, 'no draw button any more');
});
if (seedInfo) {
  await step('lay first meld by drag and tap, other player sees it live', async () => {
    const ids = seedInfo.meld.sets[0];
    const rack = await rackIds(act);
    assert.ok(ids.every((id) => rack.includes(id)), 'meld tiles are in the active rack');
    await act.waitForFunction(() => !document.querySelector('.game.locked'));
    const tile = act.locator(`.rack [data-tid="${ids[0]}"]`);
    if (act === A) {
      // first tile by dragging onto the table
      const box = await tile.boundingBox();
      const tbl = await act.locator('.board').boundingBox();
      await act.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await act.mouse.down();
      await act.mouse.move(box.x + 40, box.y - 60, { steps: 6 });
      await act.mouse.move(tbl.x + tbl.width / 3, tbl.y + 60, { steps: 12 });
      await act.waitForFunction(() => getComputedStyle(document.querySelector('.board .drop-mark')).opacity === '1');
      await act.mouse.up();
    } else {
      await tile.click();
      await act.getByRole('button', { name: '+ Neuer Satz' }).click();
    }
    await act.waitForFunction((id) => !!document.querySelector(`.board [data-tid="${id}"]`), ids[0]);
    // remaining tiles: tap in the rack, then tap a tile of the set on the table
    for (const id of ids.slice(1)) {
      await act.locator(`.rack [data-tid="${id}"]`).click();
      await act.locator(`.board [data-tid="${ids[0]}"]`).click();
      await act.waitForFunction((x) => !!document.querySelector(`.board [data-tid="${x}"]`), id);
    }
    assert.equal(await act.locator('.set-frame.good').count(), 1, 'the new set is marked valid');
    await wait.waitForFunction((n) => document.querySelectorAll('.board [data-tid]').length === n, ids.length, { timeout: 4000 });
    await act.getByRole('button', { name: /ICH BIN FERTIG/ }).click();
    await act.waitForFunction((n) => document.querySelectorAll('.rack [data-tid]').length === 15 - n, ids.length);
    assert.equal(await tableCount(wait), ids.length);
    // the table looks the same for both: same rows and order
    const order = (page) => page.$$eval('.board [data-tid]', (els) => els.map((e) => e.getAttribute('data-tid')).join(','));
    assert.equal(await order(wait), await order(act));
  });
  [act, wait] = [wait, act];
  await step('next player drew at turn start', async () => {
    await act.locator('.game.my-turn').waitFor({ timeout: 4000 });
    assert.equal((await rackIds(act)).length, 15);
    assert.equal(await act.locator('.rack .tile.drawn').count(), 1);
  });
}
await step('ending the turn without a move: no extra tile for me, the next player draws', async () => {
  await act.waitForFunction(() => !document.querySelector('.game.locked'));
  const mine = (await rackIds(act)).length;
  const theirs = (await rackIds(wait)).length;
  await act.getByRole('button', { name: /ICH BIN FERTIG/ }).click();
  await wait.locator('.game.my-turn').waitFor({ timeout: 4000 });
  await wait.waitForFunction((n) => document.querySelectorAll('.rack [data-tid]').length === n + 1, theirs);
  assert.equal((await rackIds(act)).length, mine);
  [act, wait] = [wait, act];
});
await step('rack order is free and survives a reload', async () => {
  const ids = await rackIds(A);
  const id = ids[0];
  const tile = A.locator(`.rack [data-tid="${id}"]`);
  const box = await tile.boundingBox();
  const rk = await A.locator('.rack').boundingBox();
  // drop it at the far right of the second ledge (a free slot, leaving a gap)
  await A.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await A.mouse.down();
  await A.mouse.move(box.x + 30, box.y + 10, { steps: 4 });
  await A.mouse.move(rk.x + rk.width - box.width, rk.y + rk.height - box.height * 0.8, { steps: 10 });
  await A.mouse.up();
  await A.waitForTimeout(400);
  const before = await tileSlot(A);
  assert.notEqual(before[id], undefined);
  await A.reload();
  await A.waitForFunction((n) => document.querySelectorAll('.rack [data-tid]').length === n, ids.length);
  await A.waitForTimeout(300);
  assert.deepEqual(await tileSlot(A), before);
});
await step('layouts fit phone, tablet and desktop', async () => {
  await noOverflow(A, 'game desktop');
  await noOverflow(B, 'game phone');
  const ctxT = await browser.newContext({ ...devices['iPad (gen 7)'] });
  const T = await ctxT.newPage();
  watch(T, 'T');
  await T.goto(BASE + '/anleitung');
  await T.getByText('Installieren', { exact: false }).first().waitFor();
  await noOverflow(T, 'help tablet');
  await ctxT.close();
  const ok = await B.evaluate(() => {
    const r = document.querySelector('.rack')?.getBoundingClientRect();
    const f = document.querySelector('.btn.finish')?.getBoundingClientRect();
    return !!r && !!f && f.bottom <= window.innerHeight + 1 && r.width > 0;
  });
  assert.ok(ok, 'phone: rack and finish button visible');
});
if (shotDir) {
  await A.screenshot({ path: `${shotDir}/desktop.png` });
  await B.screenshot({ path: `${shotDir}/phone.png` });
}
await step('no script errors', async () => { if (errors.length) console.log(errors.slice(0, 6).join('\n')); assert.deepEqual(errors, []); });
await browser.close();
console.log(`\n${results.filter((r) => r[0] === 'ok').length}/${results.length} browser steps passed`);
