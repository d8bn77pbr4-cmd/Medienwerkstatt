/**
 * Tile model. A tile is identified only by its id; the face follows from the id:
 *   0..103  numbered tiles: copy = id / 52, colour = (id % 52) / 13, value = id % 13 + 1
 *   104..   jokers
 * The server only ever sends ids the viewer may see, so ids carry no hidden information.
 */
export type Color = 0 | 1 | 2 | 3;

export const COLOR_KEYS = ['black', 'red', 'blue', 'orange'] as const;
export const COLOR_NAMES = ['Schwarz', 'Rot', 'Blau', 'Orange'] as const;
export const MAX_VALUE = 13;
export const NUMBERED_TILES = 104;
export const MAX_JOKERS = 4;

export interface Face {
  joker: boolean;
  /** Colour of the number; for jokers only a decorative variant. */
  color: Color;
  /** 1..13, 0 for jokers */
  value: number;
}

export function isJoker(id: number): boolean {
  return id >= NUMBERED_TILES;
}

export function face(id: number): Face {
  if (id >= NUMBERED_TILES) {
    return { joker: true, color: ((id - NUMBERED_TILES) % 2 === 0 ? 1 : 0) as Color, value: 0 };
  }
  const k = id % 52;
  return { joker: false, color: Math.floor(k / 13) as Color, value: (k % 13) + 1 };
}

export function isValidTileId(id: unknown, jokerCount: number): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < NUMBERED_TILES + jokerCount;
}

/** All tile ids of a game: 4 colours x 1..13 x 2 copies, plus jokers. */
export function allTileIds(jokerCount: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < NUMBERED_TILES + jokerCount; i++) ids.push(i);
  return ids;
}

/** Fisher-Yates shuffle with an injectable random source (0 <= rng() < 1). */
export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** Penalty value of a tile left on the rack. */
export function tilePenalty(id: number, jokerValue: number): number {
  return isJoker(id) ? jokerValue : face(id).value;
}

export function describeTile(id: number): string {
  const f = face(id);
  return f.joker ? 'Joker' : `${COLOR_NAMES[f.color]} ${f.value}`;
}

/** Deterministic pseudo random generator for tests (mulberry32). */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds a tile id from colour, value and copy (handy for tests and tools). */
export function tileId(color: Color, value: number, copy: 0 | 1 = 0): number {
  return copy * 52 + color * 13 + (value - 1);
}
