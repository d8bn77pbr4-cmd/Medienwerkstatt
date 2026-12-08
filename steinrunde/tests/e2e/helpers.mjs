// Shared helpers for the end-to-end tests: seed search with the real engine, meld finder.
import { createRoom, addPlayer, startRound } from '../../src/shared/game.ts';
import { checkSet } from '../../src/shared/rules.ts';
import { face, isJoker, seededRng } from '../../src/shared/tiles.ts';
import { DEFAULT_RULES } from '../../src/shared/settings.ts';

/** All jokerless groups and runs that can be built from a rack, with their points. */
export function candidateSets(rack) {
  const tiles = rack.filter((id) => !isJoker(id)).map((id) => ({ id, ...face(id) }));
  const out = [];
  for (let v = 1; v <= 13; v++) {
    const byColor = new Map();
    for (const t of tiles) if (t.value === v && !byColor.has(t.color)) byColor.set(t.color, t.id);
    const ids = [...byColor.values()];
    if (ids.length >= 3) out.push(ids.slice(0, 3), ...(ids.length === 4 ? [ids] : []));
  }
  for (let c = 0; c < 4; c++) {
    const byValue = new Map();
    for (const t of tiles) if (t.color === c && !byValue.has(t.value)) byValue.set(t.value, t.id);
    for (let start = 1; start <= 11; start++) {
      const run = [];
      for (let v = start; v <= 13 && byValue.has(v); v++) {
        run.push(byValue.get(v));
        if (run.length >= 3) out.push([...run]);
      }
    }
  }
  return out
    .map((ids) => ({ ids, check: checkSet(ids, false) }))
    .filter((s) => s.check.ok)
    .map((s) => ({ ids: s.check.order ?? s.ids, points: s.check.points }));
}

/** A set of disjoint melds worth at least `min` points, or null. */
export function findMeld(rack, min) {
  const sets = candidateSets(rack).sort((a, b) => b.points - a.points);
  const used = new Set();
  const chosen = [];
  let pts = 0;
  for (const s of sets) {
    if (s.ids.some((id) => used.has(id))) continue;
    chosen.push(s.ids);
    s.ids.forEach((id) => used.add(id));
    pts += s.points;
    if (pts >= min) return { sets: chosen, points: pts };
  }
  return null;
}

/**
 * Finds a seed for which the starting player of a 2-player game holds a meld of at least 30
 * points from a single set (so it is easy to lay out in the UI). Mirrors the server deal.
 */
export function findSeed({ singleSet = true, from = 1, starter = null } = {}) {
  for (let seed = from; seed < from + 5000; seed++) {
    const g = createRoom('TESTAA', { id: 'a', name: 'A' }, DEFAULT_RULES, 0);
    addPlayer(g, { id: 'b', name: 'B' }, 0);
    startRound(g, 'a', seededRng(seed + g.round), 0);
    if (starter !== null && g.turn.idx !== starter) continue;
    const first = g.players[g.turn.idx];
    const meld = singleSet
      ? candidateSets(first.rack).filter((s) => s.points >= 30).map((s) => ({ sets: [s.ids], points: s.points }))[0] ?? null
      : findMeld(first.rack, 30);
    if (meld) return { seed, starterIndex: g.turn.idx, rack: first.rack, meld };
  }
  throw new Error('no seed found');
}
