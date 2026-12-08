/**
 * The player's own turn, kept locally until „ICH BIN FERTIG“. Pure functions, unit-tested.
 * The server re-checks everything; this module only gives instant feedback.
 */
import { checkSet, setKey, type SetCheck } from '../../shared/rules.ts';
import { face, isJoker } from '../../shared/tiles.ts';

export interface WSet {
  k: string;
  ids: number[];
}

export interface Work {
  table: WSet[];
  rack: number[];
}

export type Target =
  | { zone: 'rack'; index: number }
  | { zone: 'set'; key: string; index: number }
  | { zone: 'new' };

let keySeq = 0;
export const newKey = (): string => `n${++keySeq}`;

/** Keeps the player's preferred order; new tiles go to the end. */
export function orderRack(ids: readonly number[], preferred: readonly number[]): number[] {
  const present = new Set(ids);
  const out = preferred.filter((id) => present.has(id));
  const seen = new Set(out);
  for (const id of ids) if (!seen.has(id)) out.push(id);
  return out;
}

export function fromServer(table: readonly (readonly number[])[], rack: readonly number[], preferred: readonly number[] = []): Work {
  return {
    table: table.map((ids, i) => ({ k: `s${i}-${ids[0] ?? 'x'}`, ids: [...ids] })),
    rack: orderRack(rack, preferred),
  };
}

export const tableIds = (w: Work): number[][] => w.table.map((s) => s.ids);

/** Real tiles of one colour with distinct numbers: removing a middle tile splits such a set. */
export function isRunLike(ids: readonly number[]): boolean {
  const real = ids.filter((id) => !isJoker(id));
  if (real.length < 2) return false;
  const c = face(real[0]).color;
  const vals = new Set(real.map((id) => face(id).value));
  return real.every((id) => face(id).color === c) && vals.size === real.length;
}

function locate(w: Work, id: number): { zone: 'rack' } | { zone: 'set'; key: string } | null {
  if (w.rack.includes(id)) return { zone: 'rack' };
  const s = w.table.find((x) => x.ids.includes(id));
  return s ? { zone: 'set', key: s.k } : null;
}

const clamp = (i: number, len: number) => Math.max(0, Math.min(len, i));

function insertAt<T>(list: readonly T[], index: number, item: T): T[] {
  const out = [...list];
  out.splice(clamp(index, out.length), 0, item);
  return out;
}

/** Takes a tile out of the rack or a set; a run loses its middle tile by splitting in two. */
export function removeTile(w: Work, id: number): Work {
  if (w.rack.includes(id)) return { table: w.table, rack: w.rack.filter((x) => x !== id) };
  const table: WSet[] = [];
  for (const s of w.table) {
    const i = s.ids.indexOf(id);
    if (i < 0) {
      table.push(s);
      continue;
    }
    const middle = i > 0 && i < s.ids.length - 1;
    if (middle && isRunLike(s.ids)) {
      table.push({ k: s.k, ids: s.ids.slice(0, i) }, { k: newKey(), ids: s.ids.slice(i + 1) });
    } else {
      const rest = s.ids.filter((x) => x !== id);
      if (rest.length) table.push({ k: s.k, ids: rest });
    }
  }
  return { table, rack: w.rack };
}

export function moveTile(w: Work, id: number, target: Target): Work {
  const src = locate(w, id);
  if (!src) return w;
  if (src.zone === 'rack' && target.zone === 'rack') {
    return { table: w.table, rack: insertAt(w.rack.filter((x) => x !== id), target.index, id) };
  }
  if (src.zone === 'set' && target.zone === 'set' && src.key === target.key) {
    return {
      table: w.table.map((s) => (s.k === target.key ? { k: s.k, ids: insertAt(s.ids.filter((x) => x !== id), target.index, id) } : s)),
      rack: w.rack,
    };
  }
  const removed = removeTile(w, id);
  if (target.zone === 'rack') return { table: removed.table, rack: insertAt(removed.rack, target.index, id) };
  if (target.zone === 'set') {
    const exists = removed.table.some((s) => s.k === target.key);
    if (exists) {
      return {
        table: removed.table.map((s) => (s.k === target.key ? { k: s.k, ids: insertAt(s.ids, target.index, id) } : s)),
        rack: removed.rack,
      };
    }
  }
  return { table: [...removed.table, { k: newKey(), ids: [id] }], rack: removed.rack };
}

/** Best position for a tapped tile: the first spot that makes the set valid, else by number, else the end. */
export function autoIndex(ids: readonly number[], id: number, allowWrap: boolean): number {
  // 1. a spot where the set is valid and already in its natural order, 2. any valid spot
  for (const strict of [true, false]) {
    for (let i = 0; i <= ids.length; i++) {
      const cand = insertAt(ids, i, id);
      if (cand.length < 3) continue;
      const c = checkSet(cand, allowWrap);
      if (c.ok && (!strict || c.order.every((x, j) => x === cand[j]))) return i;
    }
  }
  if (!isJoker(id) && isRunLike([...ids, id])) {
    const v = face(id).value;
    const i = ids.findIndex((x) => !isJoker(x) && face(x).value > v);
    return i < 0 ? ids.length : i;
  }
  return ids.length;
}

export function sortRack(rack: readonly number[], mode: 'value' | 'color'): number[] {
  const key = (id: number) => {
    if (isJoker(id)) return 10_000 + id;
    const f = face(id);
    return mode === 'value' ? f.value * 10 + f.color : f.color * 100 + f.value;
  };
  return [...rack].sort((a, b) => key(a) - key(b) || a - b);
}

export interface Analysis {
  checks: Map<string, SetCheck>;
  /** Own tiles that are now on the table. */
  placed: number[];
  tableChanged: boolean;
  allValid: boolean;
  meldPoints: number;
  canCommit: boolean;
  /** What is missing for „ICH BIN FERTIG“ (German, empty when ready). */
  hint: string;
}

export interface AnalyzeOpts {
  melded: boolean;
  firstMeldMin: number;
  allowWrap: boolean;
  drew: boolean;
}

export function analyze(w: Work, serverTable: readonly (readonly number[])[], serverRack: readonly number[], o: AnalyzeOpts): Analysis {
  const rackSet = new Set(serverRack);
  const checks = new Map<string, SetCheck>();
  for (const s of w.table) checks.set(s.k, checkSet(s.ids, o.allowWrap));
  const placed = w.table.flatMap((s) => s.ids).filter((id) => rackSet.has(id));
  const placedSet = new Set(placed);
  const allValid = [...checks.values()].every((c) => c.ok);

  const oldKeys = new Map<string, number>();
  for (const s of serverTable) oldKeys.set(setKey(s), (oldKeys.get(setKey(s)) ?? 0) + 1);
  const newKeys = new Map<string, number>();
  for (const s of w.table) newKeys.set(setKey(s.ids), (newKeys.get(setKey(s.ids)) ?? 0) + 1);
  let tableChanged = serverTable.length !== w.table.length;
  for (const [k, v] of oldKeys) if (newKeys.get(k) !== v) tableChanged = true;

  let meldPoints = 0;
  let touched = false;
  let mixed = false;
  if (!o.melded) {
    const left = new Map(oldKeys);
    for (const s of w.table) {
      const k = setKey(s.ids);
      const n = left.get(k) ?? 0;
      if (n > 0) {
        left.set(k, n - 1);
        continue;
      }
      if (s.ids.some((id) => !placedSet.has(id))) mixed = true;
      else {
        const c = checks.get(s.k)!;
        if (c.ok) meldPoints += c.points;
      }
    }
    touched = [...left.values()].some((n) => n > 0);
  }

  let hint = '';
  let canCommit = false;
  if (placed.length === 0) {
    if (o.drew && !tableChanged) canCommit = true;
    else hint = tableChanged ? 'Lege mindestens einen eigenen Stein dazu.' : 'Ziehe Steine aus deiner Bank auf den Tisch – oder ziehe einen Stein.';
  } else if (!allValid) {
    const bad = [...checks.values()].find((c) => !c.ok)!;
    hint = bad.reason;
  } else if (!o.melded && (touched || mixed)) {
    hint = 'Vor deiner ersten Auslage darfst du liegende Sätze nicht verändern.';
  } else if (!o.melded && meldPoints < o.firstMeldMin) {
    hint = `Erste Auslage: ${meldPoints} von ${o.firstMeldMin} Punkten.`;
  } else {
    canCommit = true;
  }
  return { checks, placed, tableChanged, allValid, meldPoints, canCommit, hint };
}
