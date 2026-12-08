import { MAX_JOKERS } from './tiles.ts';

/** A rule profile. Every field changes real game behaviour; the server clamps all values. */
export interface Rules {
  /** Tiles each player gets at the start. */
  startTiles: number;
  /** Points needed for the first meld; 0 = no first-meld rule. */
  firstMeldMin: number;
  jokerCount: number;
  /** Penalty value of a joker left on the rack. */
  jokerValue: number;
  /** Seconds per turn; 0 = no limit. */
  turnSeconds: number;
  /** Tiles drawn when the time runs out. */
  timeoutDraw: number;
  /** Extra penalty tiles when the time runs out. */
  timeoutPenalty: number;
  /** Penalty tiles for an invalid table at „ICH BIN FERTIG“; 0 = invalid moves are simply refused. */
  invalidPenalty: number;
  /** Step-by-step undo within a turn (resetting the whole turn is always possible). */
  allowUndo: boolean;
  /** Drawing a tile ends the turn immediately. */
  drawEndsTurn: boolean;
  /** Runs may continue past 13 (12-13-1, 13-1-2). At most 13 tiles, every number once. */
  allowWrap: boolean;
  /** Free text for house rules, shown to all players. */
  note: string;
}

export const DEFAULT_RULES: Rules = {
  startTiles: 14,
  firstMeldMin: 30,
  jokerCount: 2,
  jokerValue: 30,
  turnSeconds: 0,
  timeoutDraw: 1,
  timeoutPenalty: 0,
  invalidPenalty: 0,
  allowUndo: true,
  drawEndsTurn: true,
  allowWrap: false,
  note: '',
};

type NumKey = 'startTiles' | 'firstMeldMin' | 'jokerCount' | 'jokerValue' | 'turnSeconds' | 'timeoutDraw' | 'timeoutPenalty' | 'invalidPenalty';
type BoolKey = 'allowUndo' | 'drawEndsTurn' | 'allowWrap';

export const RULE_LIMITS: Record<NumKey, readonly [number, number]> = {
  startTiles: [7, 20],
  firstMeldMin: [0, 100],
  jokerCount: [0, MAX_JOKERS],
  jokerValue: [0, 100],
  turnSeconds: [0, 600],
  timeoutDraw: [0, 3],
  timeoutPenalty: [0, 5],
  invalidPenalty: [0, 5],
};

export const NOTE_MAX = 300;
export const MIN_TURN_SECONDS = 15;

const NUM_KEYS = Object.keys(RULE_LIMITS) as NumKey[];
const BOOL_KEYS: BoolKey[] = ['allowUndo', 'drawEndsTurn', 'allowWrap'];

/** Turns any input into a valid rule set (missing or broken values fall back to the defaults). */
export function sanitizeRules(input: unknown): Rules {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Rules = { ...DEFAULT_RULES };
  for (const key of NUM_KEYS) {
    const raw = src[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const [lo, hi] = RULE_LIMITS[key];
      out[key] = Math.min(hi, Math.max(lo, Math.round(raw)));
    }
  }
  if (out.turnSeconds > 0 && out.turnSeconds < MIN_TURN_SECONDS) out.turnSeconds = MIN_TURN_SECONDS;
  for (const key of BOOL_KEYS) {
    if (typeof src[key] === 'boolean') out[key] = src[key] as boolean;
  }
  if (typeof src.note === 'string') {
    out.note = src.note.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, NOTE_MAX);
  }
  return out;
}

/** Short German summary lines for lobby and game info. */
export function describeRules(r: Rules): string[] {
  const lines = [
    `${r.startTiles} Startsteine, ${r.jokerCount} Joker (je ${r.jokerValue} Strafpunkte)`,
    r.firstMeldMin > 0 ? `Erste Auslage mindestens ${r.firstMeldMin} Punkte` : 'Keine Mindestpunkte für die erste Auslage',
    r.turnSeconds > 0
      ? `${r.turnSeconds} s pro Zug, bei Zeitablauf ${r.timeoutDraw} Stein${r.timeoutDraw === 1 ? '' : 'e'} ziehen${r.timeoutPenalty ? ` + ${r.timeoutPenalty} Strafsteine` : ''}`
      : 'Kein Zeitlimit',
    r.drawEndsTurn ? 'Ziehen beendet den Zug' : 'Nach dem Ziehen darf noch gelegt werden',
  ];
  if (r.invalidPenalty > 0) lines.push(`Ungültiger Zug: ${r.invalidPenalty} Strafsteine`);
  if (r.allowWrap) lines.push('Reihen über 13 hinaus erlaubt (z. B. 12-13-1)');
  if (!r.allowUndo) lines.push('Kein schrittweises Rückgängig');
  return lines;
}

export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
