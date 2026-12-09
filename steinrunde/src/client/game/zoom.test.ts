import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELL, chooseZoom, contentOf, gridAt, levels, zoomAt, type Content } from './zoom.ts';

const desk = { minTw: 24, maxTw: 64 };
const C = (cols: number, rows: number, longest = 3): Content => ({ cols, rows, longest });

test('zoom levels run from the largest tile down to the smallest', () => {
  const L = levels(desk);
  assert.equal(L[0], 64 / CELL.tw);
  assert.equal(L[L.length - 1], 24 / CELL.tw);
  for (let i = 1; i < L.length; i++) assert.ok(L[i] < L[i - 1]);
});

test('a small table on a MacBook board area keeps the largest tiles', () => {
  const pick = chooseZoom(1100, 430, C(6, 2), desk, null);
  assert.equal(pick.idx, 0);
  const z = zoomAt(1100, 430, C(6, 2), desk, pick.idx);
  assert.equal(z.scroll, false);
  assert.ok(z.cols >= 13);
});

test('a growing table zooms out at once and never needs to scroll on desktop sizes', () => {
  for (const [w, h] of [[1000, 380], [1160, 470], [1200, 520], [1380, 640], [800, 330]]) {
    let prev: number | null = null;
    for (let rows = 1; rows <= 10; rows++) {
      const c = C(Math.min(40, 14 + rows), rows, 13);
      const pick = chooseZoom(w, h, c, desk, prev);
      assert.ok(prev === null || pick.zoomIn || pick.idx >= prev, 'more content never zooms in');
      const z = zoomAt(w, h, c, desk, pick.idx);
      if (rows <= 6) assert.equal(z.scroll, false, `${w}×${h}, ${rows} rows must fit`);
      prev = pick.idx;
    }
  }
});

test('zooming in waits for room to spare (hysteresis)', () => {
  const w = 1000;
  const h = 400;
  const big = chooseZoom(w, h, C(20, 5, 13), desk, null).idx;
  // one row less: still the same level (no flicker)
  const same = chooseZoom(w, h, C(20, 4, 13), desk, big);
  assert.ok(same.idx === big || same.zoomIn);
  // a nearly empty table: zoom in (delayed by the board)
  const empty = chooseZoom(w, h, C(3, 1, 3), desk, big);
  assert.equal(empty.zoomIn, true);
  assert.ok(empty.idx < big);
});

test('when even the smallest tiles do not fit, the table scrolls vertically', () => {
  const z = zoomAt(360, 200, C(14, 12, 13), { minTw: 26, maxTw: 46 }, levels({ minTw: 26, maxTw: 46 }).length - 1);
  assert.equal(z.scroll, true);
  assert.ok(z.rows >= 13);
  assert.equal(z.y, 0);
});

test('grid capacity and content measure', () => {
  const g = gridAt(1100, 430, 24 / CELL.tw);
  assert.ok(g.cols > 40);
  const c = contentOf([{ r: 0, c: 2, ids: [1, 2, 3] }, { r: 3, c: 10, ids: [4, 5, 6, 7, 8] }]);
  assert.deepEqual(c, { cols: 15, rows: 4, longest: 5 });
});
