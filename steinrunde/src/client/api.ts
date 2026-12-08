import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { CLOSE_GONE, CLOSE_REMOVED, CLOSE_UNAUTHORIZED } from '../shared/protocol.ts';
import type { Rules } from '../shared/settings.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError('Keine Verbindung zum Server. Bist du online?', 0, 'network');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(String(data.message ?? 'Das hat nicht geklappt.'), res.status, String(data.error ?? 'error'));
  return data as T;
}

export interface JoinResult {
  code: string;
  playerId: string;
  token: string;
}

export function createRoom(name: string, rules: Rules, seed?: number): Promise<JoinResult> {
  return request('/api/rooms', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(seed === undefined ? { name, rules } : { name, rules, seed }),
  });
}

export function joinRoom(code: string, name: string): Promise<JoinResult> {
  return request(`/api/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export interface RoomInfo {
  exists: boolean;
  phase?: 'lobby' | 'playing' | 'ended';
  players?: string[];
  host?: string;
}

export const roomInfo = (code: string): Promise<RoomInfo> => request(`/api/rooms/${code}/info`);

export type ConnStatus = 'connecting' | 'online' | 'reconnecting' | 'unauthorized' | 'gone' | 'removed';

export interface ConnHandlers {
  onMessage(msg: ServerMsg): void;
  onStatus(status: ConnStatus): void;
}

/**
 * WebSocket to the room with automatic reconnect (exponential backoff with jitter),
 * reconnect on focus / network change and a heartbeat that the server answers without waking up.
 */
export class RoomConnection {
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private code: string;
  private token: string;
  private h: ConnHandlers;

  constructor(code: string, token: string, handlers: ConnHandlers) {
    this.code = code;
    this.token = token;
    this.h = handlers;
    window.addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.wake);
    this.open();
  }

  private wake = () => {
    if (this.stopped || document.visibilityState === 'hidden') return;
    if (!this.ws || this.ws.readyState > WebSocket.OPEN) {
      if (this.timer) clearTimeout(this.timer);
      this.retry = 0;
      this.open();
    }
  };

  private open(): void {
    if (this.stopped) return;
    this.h.onStatus(this.retry === 0 ? 'connecting' : 'reconnecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/rooms/${this.code}/ws?token=${encodeURIComponent(this.token)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.h.onStatus('online');
      if (this.ping) clearInterval(this.ping);
      this.ping = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send('{"t":"ping"}');
      }, 25_000);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string' || ev.data === '{"t":"pong"}') return;
      try {
        this.h.onMessage(JSON.parse(ev.data) as ServerMsg);
      } catch {
        /* ignore broken frames */
      }
    };
    ws.onclose = (ev) => {
      if (this.ping) clearInterval(this.ping);
      if (this.ws !== ws || this.stopped) return;
      if (ev.code === CLOSE_UNAUTHORIZED) return this.end('unauthorized');
      if (ev.code === CLOSE_GONE) return this.end('gone');
      if (ev.code === CLOSE_REMOVED) return this.end('removed');
      this.h.onStatus('reconnecting');
      const delay = Math.min(10_000, 400 * 2 ** this.retry) * (0.75 + Math.random() * 0.5);
      this.retry++;
      this.timer = setTimeout(() => this.open(), delay);
    };
  }

  private end(status: ConnStatus): void {
    this.stop();
    this.h.onStatus(status);
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(msg: ClientMsg): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.ping) clearInterval(this.ping);
    window.removeEventListener('online', this.wake);
    document.removeEventListener('visibilitychange', this.wake);
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000, 'bye');
  }
}
