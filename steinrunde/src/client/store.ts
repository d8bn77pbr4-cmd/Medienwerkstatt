import { DEFAULT_RULES, sanitizeRules, type Rules } from '../shared/settings.ts';
import { slotsFromRecord, slotsToRecord, type Slots } from './game/rack.ts';

const K = {
  name: 'sr.name',
  sessions: 'sr.sessions',
  profiles: 'sr.profiles',
  prefs: 'sr.prefs',
  lastProfile: 'sr.lastProfile',
  rack: (code: string) => `sr.rack.${code}`,
  slots: (code: string) => `sr.slots.${code}`,
  work: (code: string) => `sr.work.${code}`,
};

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the game still works, only without memory */
  }
}

/* ---------- player name ---------- */

export const getName = (): string => read<string>(K.name, '');
export const saveName = (name: string): void => write(K.name, name.trim().slice(0, 20));

/* ---------- room sessions (token per room) ---------- */

export interface Session {
  code: string;
  token: string;
  playerId: string;
  name: string;
  joinedAt: number;
}

export function getSessions(): Session[] {
  return Object.values(read<Record<string, Session>>(K.sessions, {})).sort((a, b) => b.joinedAt - a.joinedAt);
}

export function getSession(code: string): Session | null {
  return read<Record<string, Session>>(K.sessions, {})[code] ?? null;
}

export function saveSession(s: Session): void {
  const all = read<Record<string, Session>>(K.sessions, {});
  all[s.code] = s;
  write(K.sessions, all);
}

export function dropSession(code: string): void {
  const all = read<Record<string, Session>>(K.sessions, {});
  delete all[code];
  write(K.sessions, all);
  try {
    localStorage.removeItem(K.rack(code));
    localStorage.removeItem(K.slots(code));
    localStorage.removeItem(K.work(code));
  } catch {
    /* ignore */
  }
}

/* ---------- rule profiles ---------- */

export interface Profile {
  id: string;
  name: string;
  rules: Rules;
  builtin?: boolean;
  updatedAt: number;
}

export const BUILTIN_PROFILES: Profile[] = [
  { id: 'klassisch', name: 'Klassisch', builtin: true, updatedAt: 0, rules: { ...DEFAULT_RULES } },
  {
    id: 'zeitlimit', name: 'Mit Zeitlimit (1 Minute)', builtin: true, updatedAt: 0,
    rules: { ...DEFAULT_RULES, turnSeconds: 60 },
  },
  {
    id: 'locker', name: 'Locker – ohne Mindestauslage', builtin: true, updatedAt: 0,
    rules: { ...DEFAULT_RULES, firstMeldMin: 0 },
  },
  {
    id: 'streng', name: 'Streng – mit Strafsteinen', builtin: true, updatedAt: 0,
    rules: { ...DEFAULT_RULES, turnSeconds: 90, timeoutPenalty: 2, invalidPenalty: 3, allowUndo: false, jokerStrict: true },
  },
];

export function getProfiles(): Profile[] {
  const own = read<Profile[]>(K.profiles, [])
    .filter((p) => p && typeof p.id === 'string')
    .map((p) => ({ ...p, rules: sanitizeRules(p.rules), builtin: false }));
  return [...BUILTIN_PROFILES, ...own.sort((a, b) => a.name.localeCompare(b.name, 'de'))];
}

export function getProfile(id: string | null | undefined): Profile {
  return getProfiles().find((p) => p.id === id) ?? BUILTIN_PROFILES[0];
}

export function saveProfile(p: Profile): void {
  if (p.builtin) return;
  const own = read<Profile[]>(K.profiles, []).filter((x) => x.id !== p.id);
  own.push({ ...p, rules: sanitizeRules(p.rules), name: p.name.trim().slice(0, 40) || 'Eigene Regeln', updatedAt: Date.now() });
  write(K.profiles, own);
}

export function deleteProfile(id: string): void {
  write(K.profiles, read<Profile[]>(K.profiles, []).filter((x) => x.id !== id));
  if (getLastProfileId() === id) setLastProfileId('klassisch');
}

export function newProfileId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function duplicateProfile(id: string): Profile {
  const src = getProfile(id);
  const copy: Profile = { id: newProfileId(), name: `${src.name} (Kopie)`.slice(0, 40), rules: { ...src.rules }, updatedAt: Date.now() };
  saveProfile(copy);
  return copy;
}

export const getLastProfileId = (): string => read<string>(K.lastProfile, 'klassisch');
export const setLastProfileId = (id: string): void => write(K.lastProfile, id);

/* ---------- preferences ---------- */

export interface Prefs {
  motion: 'system' | 'reduced' | 'full';
  tileSize: 'normal' | 'large';
  showHints: boolean;
}

const DEFAULT_PREFS: Prefs = { motion: 'system', tileSize: 'normal', showHints: true };

export const getPrefs = (): Prefs => ({ ...DEFAULT_PREFS, ...read<Partial<Prefs>>(K.prefs, {}) });

export function savePrefs(p: Prefs): void {
  write(K.prefs, p);
  applyPrefs(p);
}

export function applyPrefs(p: Prefs = getPrefs()): void {
  const root = document.documentElement;
  root.dataset.motion = p.motion;
  root.dataset.tiles = p.tileSize;
}

export function motionReduced(): boolean {
  const m = document.documentElement.dataset.motion;
  if (m === 'reduced') return true;
  if (m === 'full') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/* ---------- rack arrangement per room (tile id → slot, gaps allowed) ---------- */

export const getRackSlots = (code: string): Slots | null => slotsFromRecord(read<Record<string, number> | null>(K.slots(code), null));
export const saveRackSlots = (code: string, slots: Slots): void => write(K.slots(code), slotsToRecord(slots));

/* ---------- the turn being built, so a reload does not lose it (ADR-009) ---------- */

export interface SavedWork {
  n: number;
  round: number;
  cols: number;
  sets: { r: number; c: number; ids: number[] }[];
  slots: Record<string, number>;
}

export const getWork = (code: string): SavedWork | null => read<SavedWork | null>(K.work(code), null);
export function saveWork(code: string, w: SavedWork | null): void {
  if (w) return write(K.work(code), w);
  try {
    localStorage.removeItem(K.work(code));
  } catch {
    /* ignore */
  }
}
