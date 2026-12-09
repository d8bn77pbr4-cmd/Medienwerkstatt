// v3 acceptance in a real browser (spec 2026-12-09): zoom without scrolling on desktop sizes, stable
// positions, joker swap, multi-select, split, back-gesture guard and turn restore after a reload.
// Needs a worker with TEST_HOOKS=1 (table scenarios). Run: node --experimental-strip-types tests/e2e/v3.mjs [baseUrl]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NUMBERED_TILES, tileId } from '../../src/shared/tiles.ts';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;

const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:8787';
const results = [];
const step = async (name, fn) => {
  try { await fn(); results.push(['ok', name]); console.log(`ok   ${name}`); }
  catch (e) { results.push(['FAIL', name]); console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); throw e; }
};

const K = 0, R = 1, B = 2, O = 3;
const t = (c, v, copy = 0) => tileId(c, v, copy);
const J = NUMBERED_TILES;
const run = (c, a, b, copy = 0) => Array.from({ length: b - a + 1 }, (_, i) => t(c, a + i, copy));

const browser = await chromium.launch();
const errors = [];
const watch = (page, who) => {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|Failed to load resource/.test(m.text())) errors.push(`${who}: ${m.text()}`); });
};
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const ctxB = await browser.newContext({ ...devices['iPhone 13'] });
const A = await ctxA.newPage();
const P = await ctxB.newPage();
watch(A, 'A'); watch(P, 'P');
let code;

const scenario = async (body) => {
  const r = await fetch(`${BASE}/api/rooms/${code}/test`, { method: 'POST', body: JSON.stringify(body) });
  assert.equal(r.status, 200, `test hook answered ${r.status}`);
};
const onBoard = (page, id) => page.waitForFunction((x) => !!document.querySelector(`.board [data-tid="${x}"]`), id);
const center = async (loc) => {
  const b = await loc.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
async function drag(page, from, to) {
  const a = await center(from);
  const b = await center(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 10, a.y - 20, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.board .drop-mark')).opacity === '1');
  await page.mouse.up();
}
/** Page and board fit the window, every table tile is inside the board, rack and buttons are on screen. */
async function fits(page, label) {
  const r = await page.evaluate(() => {
    const board = document.querySelector('.board');
    const br = board.getBoundingClientRect();
    const out = [...board.querySelectorAll('[data-tid]')].filter((el) => {
      const b = el.getBoundingClientRect();
      return b.left < br.left - 1 || b.right > br.right + 1 || b.top < br.top - 1 || b.bottom > br.bottom + 1;
    }).length;
    const fin = document.querySelector('.btn.finish').getBoundingClientRect();
    const rack = document.querySelector('.rack').getBoundingClientRect();
    return {
      pageY: document.documentElement.scrollHeight - innerHeight,
      pageX: document.documentElement.scrollWidth - innerWidth,
      scroll: board.classList.contains('scroll'),
      out,
      fin: fin.bottom <= innerHeight + 1 && fin.right <= innerWidth + 1,
      rack: rack.bottom <= innerHeight + 1,
      zoom: Number(board.dataset.zoom),
      tw: board.querySelector('[data-tid]')?.getBoundingClientRect().width ?? 0,
    };
  });
  assert.ok(r.pageY <= 1 && r.pageX <= 1, `${label}: page scrolls ${r.pageX}/${r.pageY}`);
  assert.equal(r.scroll, false, `${label}: board scrolls`);
  assert.equal(r.out, 0, `${label}: ${r.out} tiles outside the board`);
  assert.ok(r.fin && r.rack, `${label}: rack or button off screen`);
  return r;
}
const logicalPos = (page, id) => page.$eval(`.board [data-tid="${id}"]`, (el) => el.style.transform);

await step('room with a desktop host and a phone guest', async () => {
  await A.goto(BASE + '/neu');
  await A.getByLabel('Dein Name').fill('Anna');
  await A.getByRole('button', { name: 'Raum erstellen' }).click();
  await A.waitForURL(/\/r\/[A-Z0-9]{6}/);
  code = A.url().split('/r/')[1].slice(0, 6);
  await P.goto(`${BASE}/r/${code}`);
  await P.getByLabel('Dein Name').fill('Ben');
  await P.getByRole('button', { name: 'Mitspielen' }).click();
  await A.getByRole('button', { name: 'Runde starten' }).click();
  await A.waitForFunction(() => document.querySelectorAll('.rack [data-tid]').length >= 14);
  assert.equal(await A.locator('.game.desk').count(), 1, 'desktop layout');
  assert.equal(await P.locator('.game.phone').count(), 1, 'phone layout');
  assert.equal(await A.locator('.seat.seat-top').count(), 1, 'opponent sits across the table');
});

const rackA = [t(R, 6, 1), t(K, 8, 1), t(B, 8, 1), t(K, 11, 1), t(K, 12, 1), t(K, 13, 1), t(O, 13, 1)];
const rackP = [t(K, 10, 1), t(R, 10, 1), t(B, 10, 1), t(O, 11, 1), t(O, 12, 1)];
const small = [run(K, 1, 3), run(R, 1, 3)];
const many = [
  ...[K, R, B, O].flatMap((c) => [run(c, 1, 3), run(c, 4, 6), run(c, 7, 9), run(c, 10, 12)]),
  ...[1, 2, 3, 4].map((v) => [t(K, v, 1), t(R, v, 1), t(B, v, 1)]),
  [t(R, 5, 1), J, t(R, 7, 1)],
];

let zoomSmall = 0;
await step('a small table shows large tiles', async () => {
  await scenario({ table: small, racks: [rackA, rackP], melded: [true, true], turn: 0 });
  await A.waitForFunction(() => document.querySelectorAll('.board [data-tid]').length === 6);
  await A.waitForTimeout(500);
  zoomSmall = (await fits(A, 'small table')).zoom;
});

let before = '';
await step('20+ sets: the table zooms out, nothing scrolls, positions stay', async () => {
  before = await logicalPos(A, t(K, 1));
  await scenario({ table: many, racks: [rackA, rackP], melded: [true, true], turn: 0 });
  await A.waitForFunction((n) => document.querySelectorAll('.board [data-tid]').length === n, many.flat().length);
  await A.waitForTimeout(500);
  const r = await fits(A, '1280×800');
  assert.ok(r.zoom < zoomSmall, `zoom ${r.zoom} < ${zoomSmall}`);
  assert.equal(await logicalPos(A, t(K, 1)), before, 'logical cell of a tile is independent of the zoom');
});

for (const [w, h] of [[1440, 900], [1512, 982], [1728, 1117], [1024, 768], [1280, 800]]) {
  await step(`desktop ${w}×${h}: everything visible without scrolling`, async () => {
    await A.setViewportSize({ width: w, height: h });
    await A.waitForTimeout(450);
    const r = await fits(A, `${w}×${h}`);
    assert.ok(r.tw >= 20, `tiles still legible (${r.tw.toFixed(1)} px)`);
  });
}

await step('the exact tile dropped on a joker swaps it; the joker lies loose and must be used', async () => {
  await A.waitForFunction(() => !document.querySelector('.game.locked'));
  await drag(A, A.locator(`.rack [data-tid="${t(R, 6, 1)}"]`), A.locator(`.board [data-tid="${J}"]`));
  await onBoard(A, t(R, 6, 1));
  await A.locator('.toast', { hasText: 'Joker befreit' }).waitFor({ timeout: 3000 });
  assert.equal(await A.locator(`.board [data-tid="${J}"].drawn`).count(), 1, 'freed joker glows');
  assert.ok(await A.locator('.btn.finish:not(.ready)').count(), 'cannot finish with a loose joker');
  // the joker is selected: tap two rack tiles to add them, then the joker → group 8-8-J
  await A.locator(`.rack [data-tid="${t(K, 8, 1)}"]`).click();
  await A.locator(`.rack [data-tid="${t(B, 8, 1)}"]`).click();
  assert.equal(await A.locator('.place-tools .chip-note').innerText(), '2 Steine');
  await A.locator(`.board [data-tid="${J}"]`).click();
  await onBoard(A, t(B, 8, 1));
  await A.locator('.btn.finish.ready').waitFor({ timeout: 3000 });
});

await step('split a run with „Trennen“ and lift the rest of a set by long press', async () => {
  await A.locator(`.board [data-tid="${t(O, 11)}"]`).click();
  await A.getByRole('button', { name: 'Trennen' }).click();
  const sets = await A.$$eval('.board .set-frame', (f) => f.length);
  assert.equal(sets, many.length + 2, 'one more set (plus the new 8-group)');
  // long press on B11 (second tile of B10-B12) lifts B11-B12
  const tile = A.locator(`.board [data-tid="${t(B, 11)}"]`);
  const a = await center(tile);
  await A.mouse.move(a.x, a.y);
  await A.mouse.down();
  await A.waitForTimeout(480);
  await A.mouse.move(a.x, a.y + 160, { steps: 12 });
  await A.waitForFunction(() => getComputedStyle(document.querySelector('.board .drop-mark')).opacity === '1');
  await A.mouse.up();
  await A.waitForTimeout(350);
  const moved = await A.evaluate(([x, y]) => {
    const p = (id) => document.querySelector(`.board [data-tid="${id}"]`).getBoundingClientRect();
    return Math.abs(p(x).top - p(y).top) < 2 && Math.abs(p(x).left - p(y).left) > 4;
  }, [t(B, 11), t(B, 12)]);
  assert.ok(moved, 'B11 and B12 moved together');
  await A.getByRole('button', { name: 'Tisch zurücksetzen' }).click();
  await A.locator('.btn.finish').click(); // nothing laid: ends the turn
  await P.locator('.game.my-turn').waitFor({ timeout: 5000 });
});

await step('phone: table fits or scrolls inside itself, the page never scrolls', async () => {
  await P.waitForTimeout(500);
  const r = await P.evaluate(() => ({
    pageY: document.documentElement.scrollHeight - innerHeight,
    tw: document.querySelector('.board [data-tid]').getBoundingClientRect().width,
  }));
  assert.ok(r.pageY <= 1, `page scrolls by ${r.pageY}`);
  assert.ok(r.tw >= 24, `tiles legible on the phone (${r.tw.toFixed(1)} px)`);
});

await step('phone: back gesture asks first and keeps the game', async () => {
  const url = P.url();
  await P.evaluate(() => history.back());
  await P.getByRole('heading', { name: 'Spiel verlassen?' }).waitFor({ timeout: 3000 });
  assert.equal(P.url(), url);
  await P.getByRole('button', { name: 'Weiterspielen' }).click();
  assert.equal(await P.locator('.game').count(), 1);
  // twice in a row still guarded
  await P.evaluate(() => history.back());
  await P.getByRole('heading', { name: 'Spiel verlassen?' }).waitFor({ timeout: 3000 });
  await P.getByRole('button', { name: 'Weiterspielen' }).click();
});

await step('phone: a turn in progress survives a reload', async () => {
  await P.waitForFunction(() => !document.querySelector('.game.locked'));
  for (const id of [t(K, 10, 1), t(R, 10, 1), t(B, 10, 1)]) await P.locator(`.rack [data-tid="${id}"]`).tap();
  await P.getByRole('button', { name: '+ Neuer Satz' }).tap();
  await onBoard(P, t(R, 10, 1));
  await P.waitForTimeout(400);
  await P.reload();
  await P.waitForSelector('.game');
  await onBoard(P, t(B, 10, 1));
  assert.equal(await P.locator(`.rack [data-tid="${t(K, 10, 1)}"]`).count(), 0, 'laid tiles are not back on the rack');
  await P.locator('.btn.finish.ready').waitFor({ timeout: 3000 });
  await P.locator('.btn.finish').tap();
  await A.locator('.game.my-turn').waitFor({ timeout: 5000 });
  await A.waitForFunction((id) => !!document.querySelector(`.board [data-tid="${id}"]`), t(K, 10, 1));
});

await step('phone sideways: own layout, nothing off screen', async () => {
  await P.setViewportSize({ width: 844, height: 390 });
  await P.waitForTimeout(500);
  assert.equal(await P.locator('.game.phone-land').count(), 1);
  const r = await P.evaluate(() => {
    const fin = document.querySelector('.btn.finish').getBoundingClientRect();
    return { pageY: document.documentElement.scrollHeight - innerHeight, fin: fin.bottom <= innerHeight + 1 && fin.right <= innerWidth + 1 };
  });
  assert.ok(r.pageY <= 1 && r.fin, JSON.stringify(r));
});

await step('no script errors', async () => {
  assert.deepEqual(errors, []);
});

await browser.close();
const failed = results.filter(([s]) => s !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
