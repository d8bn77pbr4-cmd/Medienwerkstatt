// Live check of the move being built (same rules as the server, which decides in the end).
import { checkSet, setKey, strictJokerError, type SetCheck } from '../../shared/rules.ts';
import type { LSet } from './layout.ts';

export interface Analysis {
  checks: Map<string, SetCheck>;
  /** Own tiles that are on the table now. */
  placed: number[];
  tableChanged: boolean;
  allValid: boolean;
  meldPoints: number;
  canCommit: boolean;
  /** True when „ICH BIN FERTIG“ just ends the turn without a move. */
  endsWithoutMove: boolean;
  hint: string;
}

export interface AnalyzeOpts {
  melded: boolean;
  firstMeldMin: number;
  allowWrap: boolean;
  jokerStrict?: boolean;
}

export function analyze(
  sets: readonly LSet[],
  serverTable: readonly (readonly number[])[],
  serverRack: readonly number[],
  o: AnalyzeOpts,
): Analysis {
  const rackSet = new Set(serverRack);
  const checks = new Map<string, SetCheck>();
  for (const s of sets) checks.set(s.k, checkSet(s.ids, o.allowWrap));
  const placed = sets.flatMap((s) => s.ids).filter((id) => rackSet.has(id));
  const placedSet = new Set(placed);
  const allValid = [...checks.values()].every((c) => c.ok);

  const oldKeys = new Map<string, number>();
  for (const s of serverTable) oldKeys.set(setKey(s), (oldKeys.get(setKey(s)) ?? 0) + 1);
  const newKeys = new Map<string, number>();
  for (const s of sets) newKeys.set(setKey(s.ids), (newKeys.get(setKey(s.ids)) ?? 0) + 1);
  let tableChanged = serverTable.length !== sets.length;
  for (const [k, v] of oldKeys) if (newKeys.get(k) !== v) tableChanged = true;

  let meldPoints = 0;
  let touched = false;
  let mixed = false;
  if (!o.melded) {
    const left = new Map(oldKeys);
    for (const s of sets) {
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
  let endsWithoutMove = false;
  if (placed.length === 0) {
    if (!tableChanged) {
      canCommit = true;
      endsWithoutMove = true;
      hint = 'Lege Steine auf den Tisch – oder beende deinen Zug.';
    } else {
      hint = 'Lege mindestens einen eigenen Stein dazu – oder setze den Tisch zurück.';
    }
  } else if (!allValid) {
    hint = [...checks.values()].find((c) => !c.ok)!.reason;
  } else if (o.jokerStrict && strictJokerError(serverTable, sets.map((s) => s.ids), placedSet)) {
    hint = strictJokerError(serverTable, sets.map((s) => s.ids), placedSet)!;
  } else if (!o.melded && (touched || mixed)) {
    hint = 'Vor deiner ersten Auslage darfst du liegende Sätze nicht verändern.';
  } else if (!o.melded && meldPoints < o.firstMeldMin) {
    hint = `Erste Auslage: ${meldPoints} von ${o.firstMeldMin} Punkten.`;
  } else {
    canCommit = true;
    hint = o.melded ? 'Alles gültig – tippe auf „ICH BIN FERTIG“.' : `Erste Auslage mit ${meldPoints} Punkten – gültig!`;
  }
  return { checks, placed, tableChanged, allValid, meldPoints, canCommit, endsWithoutMove, hint };
}

/** Before the first meld only the player's own new sets may be joined (old sets must stay as they are). */
export function joinGuard(melded: boolean, rack: ReadonlySet<number>) {
  return (a: LSet, b: LSet): boolean => melded || (a.ids.every((id) => rack.has(id)) && b.ids.every((id) => rack.has(id)));
}
