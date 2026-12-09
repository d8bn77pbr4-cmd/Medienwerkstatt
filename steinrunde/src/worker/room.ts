import { DurableObject } from 'cloudflare:workers';
import {
  addPlayer, cleanName, commit, cleanPos, createRoom, GameError, migrateState, removePlayer, setRules, skipTurn, startRound,
  timeout, viewFor, MAX_SETS, type GameState,
} from '../shared/game.ts';
import { isValidTileId, seededRng } from '../shared/tiles.ts';
import { CLOSE_GONE, CLOSE_REMOVED, CLOSE_UNAUTHORIZED, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';
import type { Env } from './index.ts';

/** Rooms without any activity are deleted after this time. */
const IDLE_MS = 14 * 24 * 3600 * 1000;
const MAX_MSG = 64 * 1024;
const DRAFT_MIN_GAP = 60;

interface Attachment {
  pid: string;
}

function randomId(bytes = 16): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Uniform random numbers from the platform CSPRNG for dealing tiles. */
function secureRng(): number {
  const a = crypto.getRandomValues(new Uint32Array(1));
  return a[0] / 4294967296;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function errorResponse(e: unknown): Response {
  if (e instanceof GameError) {
    const status = e.code === 'full' || e.code === 'started' ? 409 : 400;
    return json({ error: e.code, message: e.message }, status);
  }
  console.error('room error', e);
  return json({ error: 'internal', message: 'Interner Fehler.' }, 500);
}

/** One Durable Object per room: holds the game, validates every move, pushes personal views. */
export class Room extends DurableObject<Env> {
  private game: GameState | null = null;
  /** sha256(token) -> player id */
  private auth: Record<string, string> = {};
  private lastDraft = 0;
  private pendingDraft: { pid: string; msg: { n: number; table: number[][]; pos?: unknown } } | null = null;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  /** Fixed shuffle seed, only with TEST_HOOKS=1 (local end-to-end tests). */
  private seed: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // heartbeats are answered without waking the object from hibernation
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
    ctx.blockConcurrencyWhile(async () => {
      const stored = (await ctx.storage.get<GameState>('game')) ?? null;
      this.game = stored ? migrateState(stored) : null;
      this.auth = (await ctx.storage.get<Record<string, string>>('auth')) ?? {};
      this.seed = (await ctx.storage.get<number>('seed')) ?? null;
    });
  }

  private async save(): Promise<void> {
    if (!this.game) return;
    await this.ctx.storage.put({ game: this.game, auth: this.auth });
    await this.scheduleAlarm();
  }

  private async scheduleAlarm(): Promise<void> {
    const g = this.game;
    if (!g) return;
    let at = g.updatedAt + IDLE_MS;
    if (g.phase === 'playing' && g.turn?.deadline) at = Math.min(at, g.turn.deadline);
    await this.ctx.storage.setAlarm(at);
  }

  private connected(exclude?: WebSocket): Set<string> {
    const set = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a) set.add(a.pid);
    }
    return set;
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already closed */
    }
  }

  private broadcast(exclude?: WebSocket): void {
    const g = this.game;
    if (!g) return;
    const now = Date.now();
    const online = this.connected(exclude);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a) continue;
      this.send(ws, { t: 'state', view: viewFor(g, a.pid, online, now) });
    }
  }

  private async issueToken(pid: string): Promise<string> {
    const token = randomId(24);
    this.auth[await sha256(token)] = pid;
    return token;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      switch (url.pathname) {
        case '/create':
          return await this.handleCreate(request);
        case '/join':
          return await this.handleJoin(request);
        case '/info':
          return this.handleInfo();
        case '/ws':
          return await this.handleSocket(request, url);
        case '/test':
          return await this.handleTest(request);
        default:
          return json({ error: 'not_found' }, 404);
      }
    } catch (e) {
      return errorResponse(e);
    }
  }

  private async readBody(request: Request): Promise<Record<string, unknown>> {
    const text = await request.text();
    if (text.length > MAX_MSG) throw new GameError('bad', 'Anfrage zu groß.');
    try {
      const v = JSON.parse(text);
      return v && typeof v === 'object' ? v : {};
    } catch {
      throw new GameError('bad', 'Ungültige Anfrage.');
    }
  }

  private async handleCreate(request: Request): Promise<Response> {
    if (this.game) return json({ error: 'exists' }, 409);
    const body = await this.readBody(request);
    const code = String(body.code ?? '');
    const pid = randomId(9);
    const now = Date.now();
    this.game = createRoom(code, { id: pid, name: cleanName(body.name) }, body.rules, now);
    const token = await this.issueToken(pid);
    if (this.env.TEST_HOOKS === '1' && typeof body.seed === 'number') {
      this.seed = body.seed;
      await this.ctx.storage.put('seed', body.seed);
    }
    await this.save();
    return json({ code, playerId: pid, token });
  }

  /**
   * Local end-to-end tests only (TEST_HOOKS=1): sets table, racks, first-meld flags and whose turn it
   * is, so table scenarios (many sets, joker swaps) can be tested without playing them.
   */
  private async handleTest(request: Request): Promise<Response> {
    const g = this.game;
    if (this.env.TEST_HOOKS !== '1' || !g || g.phase !== 'playing' || !g.turn) return json({ error: 'not_found' }, 404);
    const body = await this.readBody(request);
    const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []);
    const table = Array.isArray(body.table) ? body.table.map(ids) : g.table;
    const racks = Array.isArray(body.racks) ? body.racks.map(ids) : g.players.map((p) => p.rack);
    const used = new Set([...table.flat(), ...racks.flat()]);
    const all = [...g.pool, ...g.table.flat(), ...g.players.flatMap((p) => p.rack)];
    g.table = table;
    g.tablePos = table.map(() => null);
    g.players.forEach((p, i) => {
      if (racks[i]) p.rack = racks[i];
      if (Array.isArray(body.melded) && typeof body.melded[i] === 'boolean') p.melded = body.melded[i];
    });
    g.pool = all.filter((id) => !used.has(id));
    if (typeof body.turn === 'number' && g.players[body.turn]) {
      g.turn.idx = body.turn;
      g.turn.n = ++g.turnCounter;
      g.turn.drawn = null;
      g.turn.startedAt = Date.now() - 10_000;
    }
    await this.save();
    this.broadcast();
    return json({ ok: true });
  }

  private async handleJoin(request: Request): Promise<Response> {
    const g = this.game;
    if (!g) return json({ error: 'not_found', message: 'Diesen Raum gibt es nicht (mehr).' }, 404);
    const body = await this.readBody(request);
    const pid = randomId(9);
    addPlayer(g, { id: pid, name: cleanName(body.name) }, Date.now());
    const token = await this.issueToken(pid);
    await this.save();
    this.broadcast();
    return json({ code: g.code, playerId: pid, token });
  }

  private handleInfo(): Response {
    const g = this.game;
    if (!g) return json({ exists: false });
    return json({
      exists: true,
      phase: g.phase,
      players: g.players.map((p) => p.name),
      host: g.players.find((p) => p.id === g.hostId)?.name ?? '',
    });
  }

  private async handleSocket(request: Request, url: URL): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'upgrade_required' }, 426);
    }
    const token = url.searchParams.get('token') ?? '';
    const pid = token ? this.auth[await sha256(token)] : undefined;
    const member = !!(pid && this.game?.players.some((p) => p.id === pid));
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    if (!this.game || !member) {
      // Accept and close with a reason the browser can read.
      server.accept();
      server.close(this.game ? CLOSE_UNAUTHORIZED : CLOSE_GONE, this.game ? 'unauthorized' : 'gone');
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server, [pid!]);
    server.serializeAttachment({ pid } satisfies Attachment);
    // everybody (including the new socket) gets a fresh view with the updated presence
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    const g = this.game;
    if (!a || !g) return;
    if (typeof raw !== 'string' || raw.length > MAX_MSG) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const now = Date.now();
    try {
      switch (msg.t) {
        case 'draft':
          this.relayDraft(a.pid, msg);
          return;
        case 'commit': {
          const r = commit(g, a.pid, msg.n, msg.table, msg.acceptPenalty === true, now, msg.pos);
          if (r.penalized) {
            this.send(ws, { t: 'error', code: 'penalty', message: `Ungültiger Zug – du hast ${g.rules.invalidPenalty} Strafsteine gezogen.` });
          }
          break;
        }
        case 'start':
          startRound(g, a.pid, this.seed === null ? secureRng : seededRng(this.seed + g.round), now);
          break;
        case 'rules':
          setRules(g, a.pid, msg.rules, now);
          break;
        case 'skip':
          skipTurn(g, a.pid, msg.n, this.connected(), now);
          break;
        case 'kick':
        case 'leave': {
          const target = msg.t === 'kick' ? String(msg.id) : a.pid;
          removePlayer(g, a.pid, target, secureRng, now);
          for (const s of this.ctx.getWebSockets(target)) {
            this.send(s, { t: 'removed', reason: msg.t === 'kick' ? 'Der Host hat dich aus dem Raum entfernt.' : 'Du hast den Raum verlassen.' });
            s.close(CLOSE_REMOVED, 'removed');
          }
          for (const [hash, pid] of Object.entries(this.auth)) if (pid === target) delete this.auth[hash];
          if (g.players.length === 0) {
            await this.destroy();
            return;
          }
          break;
        }
        default:
          // e.g. an old cached app that still sends „draw“ (ADR-003): tell it to update
          this.send(ws, { t: 'error', code: 'unknown', message: 'Diese Aktion gibt es nicht (mehr) – bitte die Seite neu laden.' });
          return;
      }
      await this.save();
      this.broadcast();
    } catch (e) {
      if (e instanceof GameError) this.send(ws, { t: 'error', code: e.code, message: e.message });
      else {
        console.error('message error', e);
        this.send(ws, { t: 'error', code: 'internal', message: 'Interner Fehler – bitte erneut versuchen.' });
      }
    }
  }

  /** Live preview of the active player's arrangement. Only tiles that may be public are relayed. */
  private relayDraft(pid: string, msg: { n: number; table: number[][]; pos?: unknown }): void {
    const g = this.game!;
    if (g.phase !== 'playing' || !g.turn || g.turn.n !== msg.n) return;
    const cur = g.players[g.turn.idx];
    if (cur.id !== pid || !Array.isArray(msg.table) || msg.table.length > MAX_SETS) return;
    // Rate limit with a trailing send, so the last arrangement of a burst always reaches the others.
    const now = Date.now();
    const wait = this.lastDraft + DRAFT_MIN_GAP - now;
    if (wait > 0) {
      this.pendingDraft = { pid, msg };
      if (!this.draftTimer) {
        this.draftTimer = setTimeout(() => {
          this.draftTimer = null;
          const p = this.pendingDraft;
          this.pendingDraft = null;
          if (p) this.relayDraft(p.pid, p.msg);
        }, wait);
      }
      return;
    }
    this.lastDraft = now;
    const allowed = new Set([...g.table.flat(), ...cur.rack]);
    const table: number[][] = [];
    const rawPos = Array.isArray(msg.pos) ? msg.pos : [];
    const keptPos: unknown[] = [];
    msg.table.forEach((s, i) => {
      if (!Array.isArray(s) || s.length > 13) return;
      const clean = s.filter((id) => isValidTileId(id, g.rules.jokerCount) && allowed.has(id));
      if (clean.length) {
        table.push(clean);
        keptPos.push(rawPos[i]);
      }
    });
    const out = JSON.stringify({ t: 'draft', n: msg.n, table, pos: cleanPos(keptPos, table.length), by: pid } satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a && a.pid !== pid) {
        try {
          ws.send(out);
        } catch {
          /* closed */
        }
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    // Complete the close handshake (needed before the runtime auto-replies to close frames).
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
    this.broadcast(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.broadcast(ws);
  }

  async alarm(): Promise<void> {
    const g = this.game;
    if (!g) return;
    const now = Date.now();
    if (now - g.updatedAt >= IDLE_MS) {
      await this.destroy();
      return;
    }
    if (g.phase === 'playing' && g.turn && timeout(g, g.turn.n, now)) {
      await this.save();
      this.broadcast();
      return;
    }
    await this.scheduleAlarm();
  }

  private async destroy(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) ws.close(CLOSE_GONE, 'gone');
    this.game = null;
    this.auth = {};
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
