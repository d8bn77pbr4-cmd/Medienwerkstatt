import type { SetPos, View } from './game.ts';
import type { Rules } from './settings.ts';

/** Messages the browser sends over the room WebSocket. */
export type ClientMsg =
  | { t: 'commit'; n: number; table: number[][]; pos?: SetPos[]; acceptPenalty?: boolean }
  | { t: 'draft'; n: number; table: number[][]; pos?: SetPos[] }
  | { t: 'start' }
  | { t: 'rules'; rules: Rules }
  | { t: 'kick'; id: string }
  | { t: 'skip'; n: number }
  | { t: 'leave' };

/** Messages the room sends. */
export type ServerMsg =
  | { t: 'state'; view: View }
  | { t: 'draft'; n: number; table: number[][]; pos: SetPos[]; by: string }
  | { t: 'error'; code: string; message: string }
  | { t: 'removed'; reason: string };

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/** Normalises user input like „k7m x2p“ to „K7MX2P“; returns null when it cannot be a room code. */
export function normalizeCode(raw: string): string | null {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return CODE_RE.test(c) ? c : null;
}

export function formatCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** WebSocket close codes used by the room. */
export const CLOSE_UNAUTHORIZED = 4001;
export const CLOSE_REMOVED = 4003;
export const CLOSE_GONE = 4004;
