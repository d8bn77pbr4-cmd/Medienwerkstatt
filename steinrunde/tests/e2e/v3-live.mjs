// v3 checks against a deployed version (no test hooks there): layouts, zoom plane, no page scroll on
// desktop sizes, back-gesture guard and turn restore after a reload. Run: node --experimental-strip-types tests/e2e/v3-live.mjs URL
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;
const BASE = process.argv.slice(2).find((a) => a.startsWith('http'));
const results = [];
const step = async (name, fn) => {
  try { await fn(); results.push(['ok', name]); console.log(`ok   ${name}`); }
  catch (e) { results.push(['FAIL', name]); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); throw e; }
};
const browser = await chromium.launch();
const errors = [];
const watch = (page, who) => page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
const A = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const P = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
watch(A, 'A'); watch(P, 'P');

await step('live: room, desktop and phone layouts, zoom plane', async () => {
  await A.goto(BASE + '/neu');
  await A.getByLabel('Dein Name').fill('Anna');
  await A.getByRole('button', { name: 'Raum erstellen' }).click();
  await A.waitForURL(/\/r\/[A-Z0-9]{6}/);
  const code = A.url().split('/r/')[1].slice(0, 6);
  await P.goto(`${BASE}/r/${code}`);
  await P.getByLabel('Dein Name').fill('Ben');
  await P.getByRole('button', { name: 'Mitspielen' }).click();
  await A.getByRole('button', { name: 'Runde starten' }).click();
  await A.waitForFunction(() => document.querySelectorAll('.rack [data-tid]').length >= 14);
  await A.waitForSelector('.game.desk .seat-top', { timeout: 8000 });
  await P.waitForSelector('.game.phone', { timeout: 8000 });
  assert.equal(await A.locator('.board .board-plane').count(), 1);
});
for (const [w, h] of [[1440, 900], [1024, 768], [1280, 800]]) {
  await step(`live: ${w}×${h} without page scrolling, buttons on screen`, async () => {
    await A.setViewportSize({ width: w, height: h });
    await A.waitForTimeout(400);
    const r = await A.evaluate(() => {
      const fin = document.querySelector('.btn.finish').getBoundingClientRect();
      return { y: document.documentElement.scrollHeight - innerHeight, x: document.documentElement.scrollWidth - innerWidth, fin: fin.bottom <= innerHeight + 1 };
    });
    assert.ok(r.y <= 1 && r.x <= 1 && r.fin, JSON.stringify(r));
  });
}
await step('live: back gesture asks and keeps the game', async () => {
  const url = P.url();
  await P.evaluate(() => history.back());
  await P.getByRole('heading', { name: 'Spiel verlassen?' }).waitFor({ timeout: 3000 });
  assert.equal(P.url(), url);
  await P.getByRole('button', { name: 'Weiterspielen' }).click();
});
await step('live: a turn in progress survives a reload', async () => {
  const act = (await A.locator('.game.my-turn').count()) ? A : P;
  await act.waitForFunction(() => !document.querySelector('.game.locked'));
  const ids = await act.$$eval('.rack [data-tid]', (els) => els.slice(0, 2).map((e) => e.getAttribute('data-tid')));
  for (const id of ids) await act.locator(`.rack [data-tid="${id}"]`).click();
  await act.getByRole('button', { name: '+ Neuer Satz' }).click();
  await act.waitForFunction((x) => !!document.querySelector(`.board [data-tid="${x}"]`), ids[1]);
  await act.waitForTimeout(400);
  await act.reload();
  await act.waitForSelector('.game');
  await act.waitForFunction((x) => !!document.querySelector(`.board [data-tid="${x}"]`), ids[1], { timeout: 8000 });
  assert.equal(await act.locator(`.rack [data-tid="${ids[0]}"]`).count(), 0);
  await act.getByRole('button', { name: 'Tisch zurücksetzen' }).click();
  await act.waitForFunction((x) => !!document.querySelector(`.rack [data-tid="${x}"]`), ids[0]);
});
await step('live: no script errors', async () => assert.deepEqual(errors, []));
await browser.close();
const failed = results.filter(([s]) => s !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
