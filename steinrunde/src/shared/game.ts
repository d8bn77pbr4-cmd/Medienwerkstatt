import { allTileIds, isValidTileId, shuffle, tilePenalty } from './tiles.ts';
import { checkSet, mergeRuns, setKey, strictJokerError } from './rules.ts';
import { type Rules, sanitizeRules, MAX_PLAYERS, MIN_PLAYERS } from './settings.ts';

export type Phase = 'lobby' | 'playing' | 'ended';

export interface PlayerState {
  id: string;
  name: string;
  rack: number[];
  melded: boolean;
  /** Sum of all finished rounds. */
  total: number;
}

export interface TurnState {
  n: number;
  idx: number;
  startedAt: number;
  deadline: number | null;
  /** Tile drawn automatically at the start of this turn; null when the pool was empty. */
  drawn: number | null;
}

/** Cosmetic table position hint per set: [row, column] in the placing client's grid. */
export type SetPos = [number, number] | null;

export type EventType =
  | 'join' | 'leave' | 'kick' | 'rules' | 'start' | 'draw' | 'pass' | 'done'
  | 'commit' | 'timeout' | 'penalty' | 'skip' | 'end';

export interface GameEvent {
  seq: number;
  type: EventType;
  playerId: string | null;
  at: number;
  count: number;
  /** Tile ids involved; for draws only visible to the drawing player. */
  ids: number[];
  text: string;
}

export interface ResultRow {
  id: string;
  name: string;
  rack: number[];
  rackValue: number;
  score: number;
  total: number;
}

export interface RoundResult {
  reason: 'out' | 'blocked' | 'abandoned';
  winnerId: string | null;
  rows: ResultRow[];
}

export const STATE_VERSION = 2;

export interface GameState {
  v: number;
  code: string;
  phase: Phase;
  hostId: string;
  rules: Rules;
  players: PlayerState[];
  pool: number[];
  table: number[][];
  /** Layout hints aligned with `table` (cosmetic, never used for validation). */
  tablePos: SetPos[];
  turn: TurnState | null;
  turnCounter: number;
  /** Consecutive passes while the pool is empty. */
  passes: number;
  round: number;
  startIdx: number;
  seq: number;
  events: GameEvent[];
  result: RoundResult | null;
  createdAt: number;
  updatedAt: number;
}

export interface PlayerView {
  id: string;
  name: string;
  count: number;
  melded: boolean;
  connected: boolean;
  total: number;
}

export interface View {
  code: string;
  phase: Phase;
  you: string;
  hostId: string;
  rules: Rules;
  players: PlayerView[];
  table: number[][];
  tablePos: SetPos[];
  rack: number[];
  poolCount: number;
  turn: TurnView | null;
  round: number;
  result: RoundResult | null;
  events: GameEvent[];
  serverNow: number;
}

export interface TurnView {
  n: number;
  playerId: string;
  deadline: number | null;
  startedAt: number;
  /** The tile drawn at turn start – only in the view of the player whose turn it is. */
  drawn: number | null;
  /** False when the pool was empty at turn start (no tile drawn, ending without a move is a pass). */
  drew: boolean;
}

export class GameError extends Error {
  code: string;
  /** True for rule violations that may be punished with penalty tiles. */
  penalizable: boolean;
  constructor(code: string, message: string, penalizable = false) {
    super(message);
    this.code = code;
    this.penalizable = penalizable;
  }
}

export const NAME_MAX = 20;
export const MAX_SETS = 60;
const EVENT_KEEP = 30;

export function cleanName(raw: unknown): string {
  const name = typeof raw === 'string'
    ? raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)
    : '';
  if (!name) throw new GameError('name', 'Bitte gib einen Namen ein.');
  return name;
}

function uniqueName(state: GameState, name: string): string {
  const taken = new Set(state.players.map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const cand = `${name.slice(0, NAME_MAX - 3)} ${i}`;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
}

function pushEvent(state: GameState, e: Omit<GameEvent, 'seq'>): void {
  state.seq++;
  state.events.push({ ...e, seq: state.seq });
  if (state.events.length > EVENT_KEEP) state.events.splice(0, state.events.length - EVENT_KEEP);
}

function nameOf(state: GameState, id: string | null): string {
  return state.players.find((p) => p.id === id)?.name ?? 'Jemand';
}

function deadlineFor(rules: Rules, now: number): number | null {
  return rules.turnSeconds > 0 ? now + rules.turnSeconds * 1000 : null;
}

export function createRoom(code: string, host: { id: string; name: string }, rules: unknown, now: number): GameState {
  return {
    v: STATE_VERSION,
    code,
    phase: 'lobby',
    hostId: host.id,
    rules: sanitizeRules(rules),
    players: [{ id: host.id, name: cleanName(host.name), rack: [], melded: false, total: 0 }],
    pool: [],
    table: [],
    tablePos: [],
    turn: null,
    turnCounter: 0,
    passes: 0,
    round: 0,
    startIdx: 0,
    seq: 0,
    events: [],
    result: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function addPlayer(state: GameState, p: { id: string; name: string }, now: number): PlayerState {
  if (state.phase !== 'lobby') throw new GameError('started', 'Das Spiel läuft bereits. Beitreten ist nur vor dem Start möglich.');
  if (state.players.length >= MAX_PLAYERS) throw new GameError('full', 'Der Raum ist voll (höchstens 4 Spieler).');
  const player: PlayerState = { id: p.id, name: uniqueName(state, cleanName(p.name)), rack: [], melded: false, total: 0 };
  state.players.push(player);
  pushEvent(state, { type: 'join', playerId: p.id, at: now, count: 0, ids: [], text: `${player.name} ist dabei.` });
  state.updatedAt = now;
  return player;
}

export function setRules(state: GameState, actorId: string, rules: unknown, now: number): void {
  if (actorId !== state.hostId) throw new GameError('host', 'Nur der Host kann die Regeln festlegen.');
  if (state.phase === 'playing') throw new GameError('playing', 'Während einer Runde bleiben die Regeln unverändert.');
  state.rules = sanitizeRules(rules);
  pushEvent(state, { type: 'rules', playerId: actorId, at: now, count: 0, ids: [], text: 'Der Host hat die Regeln geändert.' });
  state.updatedAt = now;
}

export function startRound(state: GameState, actorId: string, rng: () => number, now: number): void {
  if (actorId !== state.hostId) throw new GameError('host', 'Nur der Host kann die Runde starten.');
  if (state.phase === 'playing') throw new GameError('playing', 'Die Runde läuft bereits.');
  const n = state.players.length;
  if (n < MIN_PLAYERS) throw new GameError('few', 'Es braucht mindestens 2 Spieler.');
  const rules = state.rules;
  const ids = shuffle(allTileIds(rules.jokerCount), rng);
  if (n * rules.startTiles > ids.length) throw new GameError('tiles', 'Zu viele Startsteine für diese Spielerzahl.');
  state.players.forEach((p, i) => {
    p.rack = ids.slice(i * rules.startTiles, (i + 1) * rules.startTiles);
    p.melded = rules.firstMeldMin === 0;
  });
  state.pool = ids.slice(n * rules.startTiles);
  state.table = [];
  state.tablePos = [];
  state.passes = 0;
  state.result = null;
  state.startIdx = state.round === 0 ? Math.floor(rng() * n) : (state.startIdx + 1) % n;
  state.round++;
  state.phase = 'playing';
  pushEvent(state, {
    type: 'start', playerId: actorId, at: now, count: 0, ids: [],
    text: `Runde ${state.round} beginnt. ${state.players[state.startIdx].name} fängt an.`,
  });
  startTurn(state, state.startIdx, now);
  state.updatedAt = now;
}

/**
 * The only place where a turn begins. The player draws exactly one tile from the pool in the same
 * state change that hands them the turn, so a turn can never start without the draw, the draw can
 * never happen twice (no client command exists for it) and a reconnect just shows the stored state.
 */
function startTurn(state: GameState, idx: number, now: number): void {
  const p = state.players[idx];
  state.turnCounter++;
  const drawn = state.pool.length > 0 ? state.pool.pop()! : null;
  if (drawn !== null) p.rack.push(drawn);
  state.turn = { n: state.turnCounter, idx, startedAt: now, deadline: deadlineFor(state.rules, now), drawn };
  pushEvent(state, drawn !== null
    ? { type: 'draw', playerId: p.id, at: now, count: 1, ids: [drawn], text: `${p.name} ist dran und zieht einen Stein.` }
    : { type: 'draw', playerId: p.id, at: now, count: 0, ids: [], text: `${p.name} ist dran (der Vorrat ist leer).` });
}

export function currentPlayer(state: GameState): PlayerState | null {
  if (state.phase !== 'playing' || !state.turn) return null;
  return state.players[state.turn.idx] ?? null;
}

function assertTurn(state: GameState, pid: string, n: unknown): PlayerState {
  if (state.phase !== 'playing' || !state.turn) throw new GameError('phase', 'Gerade läuft keine Runde.');
  const cur = state.players[state.turn.idx];
  if (!cur || cur.id !== pid) throw new GameError('turn', 'Du bist gerade nicht am Zug.');
  if (n !== state.turn.n) throw new GameError('stale', 'Dieser Zug ist schon abgeschlossen.');
  return cur;
}

function advance(state: GameState, now: number): void {
  startTurn(state, (state.turn!.idx + 1) % state.players.length, now);
}

function drawFromPool(state: GameState, p: PlayerState, k: number): number[] {
  const drawn: number[] = [];
  for (let i = 0; i < k && state.pool.length > 0; i++) {
    const id = state.pool.pop()!;
    p.rack.push(id);
    drawn.push(id);
  }
  return drawn;
}

/** Registers a turn without a tile drawn or placed; ends the round when everybody passed in a row. */
function registerPass(state: GameState, now: number): void {
  state.passes++;
  if (state.passes >= state.players.length) endRound(state, 'blocked', null, now);
  else advance(state, now);
}

function parseTable(input: unknown, jokerCount: number): number[][] {
  const bad = () => new GameError('bad', 'Der Tisch konnte nicht gelesen werden.');
  if (!Array.isArray(input) || input.length > MAX_SETS) throw bad();
  return input.map((s) => {
    if (!Array.isArray(s) || s.length === 0 || s.length > 13) throw bad();
    return s.map((id) => {
      if (!isValidTileId(id, jokerCount)) throw bad();
      return id;
    });
  });
}

function keyCounts(sets: readonly (readonly number[])[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sets) {
    const k = setKey(s);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export function sameTable(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): boolean {
  if (a.length !== b.length) return false;
  const ca = keyCounts(a);
  const cb = keyCounts(b);
  if (ca.size !== cb.size) return false;
  for (const [k, v] of ca) if (cb.get(k) !== v) return false;
  return true;
}

/**
 * Validates a proposed table against the rules. Returns the points of the first meld (0 if the
 * player had already melded). Throws penalizable GameErrors for rule violations.
 */
export function validateMove(
  state: GameState,
  p: PlayerState,
  sets: readonly (readonly number[])[],
  placed: readonly number[],
): number {
  const rules = state.rules;
  if (placed.length === 0) {
    throw new GameError('none', 'Lege mindestens einen eigenen Stein – oder beende den Zug, ohne den Tisch zu verändern.', true);
  }
  for (const s of sets) {
    const c = checkSet(s, rules.allowWrap);
    if (!c.ok) throw new GameError('invalid', `Ungültiger Satz: ${c.reason}`, true);
  }
  if (rules.jokerStrict) {
    const err = strictJokerError(state.table, sets, new Set(placed));
    if (err) throw new GameError('joker-strict', err, true);
  }
  if (p.melded) return 0;

  const counts = keyCounts(sets);
  for (const old of state.table) {
    const k = setKey(old);
    const left = counts.get(k) ?? 0;
    if (left === 0) {
      throw new GameError('meld-touch', 'Vor deiner ersten Auslage darfst du liegende Sätze nicht verändern.', true);
    }
    counts.set(k, left - 1);
  }
  const placedSet = new Set(placed);
  let points = 0;
  for (const s of sets) {
    const k = setKey(s);
    const left = counts.get(k) ?? 0;
    if (left === 0) continue; // an old, unchanged set
    counts.set(k, left - 1);
    if (s.some((id) => !placedSet.has(id))) {
      throw new GameError('meld-touch', 'Für die erste Auslage zählen nur deine eigenen Steine in neuen Sätzen.', true);
    }
    points += checkSet(s, rules.allowWrap).points;
  }
  if (points < rules.firstMeldMin) {
    throw new GameError('meld-low', `Deine erste Auslage hat ${points} Punkte – nötig sind ${rules.firstMeldMin}.`, true);
  }
  return points;
}

export interface CommitResult {
  penalized: boolean;
  placed: number[];
}

/** Turns untrusted layout hints into [row, col] pairs aligned with the sets (or nulls). */
export function cleanPos(input: unknown, count: number): SetPos[] {
  const out: SetPos[] = [];
  for (let i = 0; i < count; i++) {
    const v = Array.isArray(input) ? input[i] : null;
    out.push(Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x >= 0 && x < 200) ? [v[0], v[1]] : null);
  }
  return out;
}

export function commit(
  state: GameState,
  pid: string,
  n: unknown,
  proposal: unknown,
  acceptPenalty: boolean,
  now: number,
  posHint?: unknown,
): CommitResult {
  const p = assertTurn(state, pid, n);
  const sets = parseTable(proposal, state.rules.jokerCount);

  const oldIds = new Set(state.table.flat());
  const rackIds = new Set(p.rack);
  const seen = new Set<number>();
  const placed: number[] = [];
  for (const s of sets) {
    for (const id of s) {
      if (seen.has(id)) throw new GameError('bad', 'Ein Stein liegt doppelt auf dem Tisch.');
      seen.add(id);
      if (oldIds.has(id)) continue;
      if (rackIds.has(id)) placed.push(id);
      else throw new GameError('bad', 'Dieser Stein gehört nicht dir.');
    }
  }
  for (const id of oldIds) {
    if (!seen.has(id)) throw new GameError('bad', 'Steine vom Tisch dürfen nicht zurück auf die Bank.');
  }
  state.updatedAt = now;

  // The tile for this turn was drawn at its start, so ending without a move is always allowed.
  // With an empty pool nothing was drawn: then it counts as a pass (blocked game detection).
  if (placed.length === 0 && sameTable(state.table, sets)) {
    if (state.turn!.drawn === null) {
      pushEvent(state, { type: 'pass', playerId: pid, at: now, count: 0, ids: [], text: `${p.name} passt.` });
      registerPass(state, now);
    } else {
      pushEvent(state, { type: 'done', playerId: pid, at: now, count: 0, ids: [], text: `${p.name} beendet den Zug.` });
      advance(state, now);
    }
    return { penalized: false, placed: [] };
  }

  let meldPoints = 0;
  try {
    meldPoints = validateMove(state, p, sets, placed);
  } catch (e) {
    if (e instanceof GameError && e.penalizable && acceptPenalty && state.rules.invalidPenalty > 0) {
      const drawn = drawFromPool(state, p, state.rules.invalidPenalty);
      pushEvent(state, {
        type: 'penalty', playerId: pid, at: now, count: drawn.length, ids: drawn,
        text: `${p.name}: ungültiger Zug – ${drawn.length} Strafstein${drawn.length === 1 ? '' : 'e'}.`,
      });
      advance(state, now);
      return { penalized: true, placed: [] };
    }
    throw e;
  }

  const placedSet = new Set(placed);
  p.rack = p.rack.filter((id) => !placedSet.has(id));
  const merged = mergeRuns(sets.map((s) => checkSet(s, state.rules.allowWrap).order), state.rules.allowWrap);
  const pos = cleanPos(posHint, sets.length);
  state.table = merged.sets;
  state.tablePos = merged.from.map((i) => pos[i]);
  const firstMeld = !p.melded;
  p.melded = true;
  state.passes = 0;
  pushEvent(state, {
    type: 'commit', playerId: pid, at: now, count: placed.length, ids: placed,
    text: firstMeld && meldPoints > 0
      ? `${p.name} macht die erste Auslage (${meldPoints} Punkte).`
      : `${p.name} legt ${placed.length} Stein${placed.length === 1 ? '' : 'e'}.`,
  });
  if (p.rack.length === 0) endRound(state, 'out', p.id, now);
  else advance(state, now);
  return { penalized: false, placed };
}

function applyTimeout(state: GameState, type: 'timeout' | 'skip', now: number): void {
  const p = currentPlayer(state)!;
  state.updatedAt = now;
  const label = type === 'skip' ? 'wird übersprungen' : 'Zeit abgelaufen';
  // The table was never changed on the server, so the unfinished move is simply discarded.
  if (state.turn!.drawn === null && state.rules.timeoutPenalty === 0) {
    pushEvent(state, { type, playerId: p.id, at: now, count: 0, ids: [], text: `${p.name}: ${label}, passt.` });
    registerPass(state, now);
    return;
  }
  const drawn = drawFromPool(state, p, state.rules.timeoutPenalty);
  pushEvent(state, {
    type, playerId: p.id, at: now, count: drawn.length, ids: drawn,
    text: drawn.length ? `${p.name}: ${label} – ${drawn.length} Strafstein${drawn.length === 1 ? '' : 'e'}.` : `${p.name}: ${label}.`,
  });
  advance(state, now);
}

/** Called by the room alarm. Returns true when the turn was ended. */
export function timeout(state: GameState, n: number, now: number): boolean {
  if (state.phase !== 'playing' || !state.turn || state.turn.n !== n) return false;
  if (state.turn.deadline === null || now < state.turn.deadline) return false;
  applyTimeout(state, 'timeout', now);
  return true;
}

/** Host skips the turn of a player who is offline. */
export function skipTurn(state: GameState, actorId: string, n: unknown, connected: ReadonlySet<string>, now: number): void {
  if (actorId !== state.hostId) throw new GameError('host', 'Nur der Host kann einen Zug überspringen.');
  if (state.phase !== 'playing' || !state.turn || state.turn.n !== n) throw new GameError('stale', 'Dieser Zug ist schon abgeschlossen.');
  const cur = currentPlayer(state)!;
  if (connected.has(cur.id)) throw new GameError('online', `${cur.name} ist verbunden und kann selbst spielen.`);
  applyTimeout(state, 'skip', now);
}

/** Removes a player (host kicks someone, or a player leaves). Returns the removed player. */
export function removePlayer(
  state: GameState,
  actorId: string,
  targetId: string,
  rng: () => number,
  now: number,
): PlayerState {
  if (actorId !== targetId && actorId !== state.hostId) {
    throw new GameError('host', 'Nur der Host kann Spieler entfernen.');
  }
  const idx = state.players.findIndex((p) => p.id === targetId);
  if (idx < 0) throw new GameError('missing', 'Diesen Spieler gibt es nicht.');
  const [gone] = state.players.splice(idx, 1);
  state.updatedAt = now;
  pushEvent(state, {
    type: actorId === targetId ? 'leave' : 'kick', playerId: targetId, at: now, count: 0, ids: [],
    text: actorId === targetId ? `${gone.name} hat den Raum verlassen.` : `${gone.name} wurde entfernt.`,
  });
  if (state.hostId === targetId && state.players.length > 0) state.hostId = state.players[0].id;

  if (state.phase === 'playing' && state.turn) {
    state.pool = shuffle([...state.pool, ...gone.rack], rng);
    if (state.players.length < MIN_PLAYERS) {
      endRound(state, 'abandoned', state.players[0]?.id ?? null, now);
    } else if (idx < state.turn.idx) {
      state.turn.idx--;
    } else if (idx === state.turn.idx) {
      startTurn(state, idx % state.players.length, now);
    }
    state.passes = Math.min(state.passes, state.players.length - 1);
  }
  if (state.startIdx >= state.players.length) state.startIdx = 0;
  return gone;
}

function endRound(state: GameState, reason: RoundResult['reason'], winnerId: string | null, now: number): void {
  const jv = state.rules.jokerValue;
  const values = state.players.map((p) => p.rack.reduce((s, id) => s + tilePenalty(id, jv), 0));
  let wi = winnerId ? state.players.findIndex((p) => p.id === winnerId) : -1;
  if (reason === 'blocked') {
    wi = 0;
    values.forEach((v, i) => {
      const best = values[wi];
      if (v < best || (v === best && state.players[i].rack.length < state.players[wi].rack.length)) wi = i;
    });
  }
  const scores = state.players.map(() => 0);
  if (reason !== 'abandoned' && wi >= 0) {
    const wv = values[wi];
    let sum = 0;
    state.players.forEach((_, i) => {
      if (i === wi) return;
      const pen = Math.max(0, values[i] - wv);
      scores[i] = -pen;
      sum += pen;
    });
    scores[wi] = sum;
  }
  state.players.forEach((p, i) => {
    p.total += scores[i];
  });
  const winner = wi >= 0 ? state.players[wi] : null;
  state.result = {
    reason,
    winnerId: winner?.id ?? null,
    rows: state.players.map((p, i) => ({
      id: p.id, name: p.name, rack: [...p.rack], rackValue: values[i], score: scores[i], total: p.total,
    })),
  };
  state.phase = 'ended';
  state.turn = null;
  pushEvent(state, {
    type: 'end', playerId: winner?.id ?? null, at: now, count: 0, ids: [],
    text: reason === 'out'
      ? `${winner?.name} hat alle Steine gelegt und gewinnt die Runde!`
      : reason === 'blocked'
        ? `Der Sack ist leer und niemand kann legen. ${winner?.name} gewinnt mit den wenigsten Punkten.`
        : 'Die Runde wurde abgebrochen.',
  });
  state.updatedAt = now;
}

/** The part of the state one player may see. Other racks and the pool stay hidden. */
export function viewFor(state: GameState, pid: string, connected: ReadonlySet<string>, now: number): View {
  const me = state.players.find((p) => p.id === pid);
  const cur = currentPlayer(state);
  return {
    code: state.code,
    phase: state.phase,
    you: pid,
    hostId: state.hostId,
    rules: state.rules,
    players: state.players.map((p) => ({
      id: p.id, name: p.name, count: p.rack.length, melded: p.melded, connected: connected.has(p.id), total: p.total,
    })),
    table: state.table.map((s) => [...s]),
    tablePos: state.table.map((_, i) => state.tablePos?.[i] ?? null),
    rack: me ? [...me.rack] : [],
    poolCount: state.pool.length,
    turn: state.turn && cur
      ? {
          n: state.turn.n,
          playerId: cur.id,
          deadline: state.turn.deadline,
          startedAt: state.turn.startedAt,
          drawn: cur.id === pid ? state.turn.drawn : null,
          drew: state.turn.drawn !== null,
        }
      : null,
    round: state.round,
    result: state.result,
    events: state.events.map((e) => {
      const hidden = e.playerId !== pid && (e.type === 'draw' || e.type === 'penalty' || e.type === 'timeout' || e.type === 'skip');
      return hidden ? { ...e, ids: [] } : { ...e, ids: [...e.ids] };
    }),
    serverNow: now,
  };
}

/** Brings a stored state from an older version up to date (called when a room loads). */
export function migrateState(raw: GameState): GameState {
  const s = raw;
  if (s.v === STATE_VERSION) return s;
  s.rules = sanitizeRules(s.rules);
  s.tablePos = Array.isArray(s.tablePos) ? s.tablePos : [];
  if (s.turn) {
    const t = s.turn as unknown as Record<string, unknown>;
    if (typeof t.drawn !== 'number') t.drawn = null;
    delete t.drew;
  }
  s.v = STATE_VERSION;
  return s;
}
