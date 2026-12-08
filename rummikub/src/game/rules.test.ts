import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Tile, Color } from './tiles.ts';
import {
  isGroupValid,
  isRunValid,
  setPoints,
  firstMeldValid,
  rackPenalty,
  DEFAULT_RULES,
} from './rules.ts';

let nextId = 1000;
const t = (color: Color, value: number): Tile => ({ id: nextId++, color, value });
const J = (): Tile => ({ id: nextId++, color: null, value: null });

test('valid group of three and four', () => {
  assert.ok(isGroupValid([t('red', 7), t('blue', 7), t('black', 7)]));
  assert.ok(isGroupValid([t('red', 7), t('blue', 7), t('black', 7), t('orange', 7)]));
});

test('group rejects duplicate colour, mixed numbers, too few tiles', () => {
  assert.equal(isGroupValid([t('red', 7), t('red', 7), t('black', 7)]), false);
  assert.equal(isGroupValid([t('red', 7), t('blue', 8), t('black', 7)]), false);
  assert.equal(isGroupValid([t('red', 7), t('blue', 7)]), false);
});

test('group with a joker fills the missing colour', () => {
  assert.ok(isGroupValid([t('red', 9), t('blue', 9), J()]));
  assert.equal(isGroupValid([t('red', 9), t('red', 9), J()]), false);
});

test('joker-only set is not a valid group', () => {
  assert.equal(isGroupValid([J(), J(), J()]), false);
});

test('valid run of three and thirteen', () => {
  assert.ok(isRunValid([t('red', 3), t('red', 4), t('red', 5)], false));
  const full = Array.from({ length: 13 }, (_, i) => t('blue', i + 1));
  assert.ok(isRunValid(full, false));
});

test('run rejects mixed colour, gaps without jokers, duplicates, too short', () => {
  assert.equal(isRunValid([t('red', 3), t('blue', 4), t('red', 5)], false), false);
  assert.equal(isRunValid([t('red', 3), t('red', 5), t('red', 6)], false), false);
  assert.equal(isRunValid([t('red', 3), t('red', 3), t('red', 4)], false), false);
  assert.equal(isRunValid([t('red', 3), t('red', 4)], false), false);
});

test('joker fills a gap inside a run', () => {
  assert.ok(isRunValid([t('red', 3), J(), t('red', 5)], false));
});

test('joker extends a run at the high end', () => {
  assert.ok(isRunValid([t('red', 11), t('red', 12), J()], false));
  assert.equal(setPoints([t('red', 11), t('red', 12), J()], false), 11 + 12 + 13);
});

test('joker extends a run at the low end when the high end is full', () => {
  assert.ok(isRunValid([t('red', 12), t('red', 13), J()], false));
  assert.equal(setPoints([t('red', 12), t('red', 13), J()], false), 12 + 13 + 11);
});

test('run cannot exceed 13 tiles', () => {
  const tiles = Array.from({ length: 14 }, (_, i) => t('red', (i % 13) + 1));
  assert.equal(isRunValid(tiles, true), false);
});

test('wrap-around runs are rejected by default', () => {
  assert.equal(isRunValid([t('red', 12), t('red', 13), t('red', 1)], false), false);
  assert.equal(isRunValid([t('red', 13), t('red', 1), t('red', 2)], false), false);
});

test('wrap-around runs are valid when the setting is on', () => {
  assert.ok(isRunValid([t('red', 12), t('red', 13), t('red', 1)], true));
  assert.ok(isRunValid([t('red', 13), t('red', 1), t('red', 2)], true));
  assert.ok(isRunValid([t('red', 12), t('red', 13), t('red', 1), t('red', 2)], true));
  assert.equal(setPoints([t('red', 12), t('red', 13), t('red', 1)], true), 26);
});

test('wrap setting never allows duplicates in a run', () => {
  assert.equal(isRunValid([t('red', 13), t('red', 1), t('red', 1)], true), false);
});

test('first meld: 30 points is enough, 29 is not', () => {
  const thirty = [t('red', 10), t('blue', 10), t('black', 10)];
  assert.ok(firstMeldValid([thirty], DEFAULT_RULES));
  const twentyNine = [t('red', 9), t('blue', 10), t('black', 10)];
  assert.equal(firstMeldValid([twentyNine], DEFAULT_RULES), false);
});

test('first meld: 40 point rule rejects a 30 point meld', () => {
  const rules = { ...DEFAULT_RULES, firstMeldMin: 40 };
  const meld = [t('red', 10), t('blue', 10), t('black', 10)];
  assert.equal(firstMeldValid([meld], rules), false);
  const bigger = [t('red', 13), t('blue', 13), t('black', 13), t('orange', 13)]; // 52
  assert.ok(firstMeldValid([bigger], rules));
});

test('first meld: sets are summed and every set must be valid', () => {
  const a = [t('red', 5), t('red', 6), t('red', 7)]; // 18
  const b = [t('blue', 6), t('black', 6), t('orange', 6)]; // 18
  assert.ok(firstMeldValid([a, b], { ...DEFAULT_RULES, firstMeldMin: 30 }));
  const bad = [t('red', 5), t('blue', 6), t('red', 7)];
  assert.equal(firstMeldValid([a, bad], { ...DEFAULT_RULES, firstMeldMin: 30 }), false);
});

test('rack penalty counts jokers at the configured value', () => {
  assert.equal(rackPenalty([t('red', 4), J(), t('blue', 13)], { jokerPenalty: 30 }), 4 + 30 + 13);
  assert.equal(rackPenalty([J()], { jokerPenalty: 50 }), 50);
});
