export type Color = 'black' | 'red' | 'blue' | 'orange';

export const COLORS: readonly Color[] = ['black', 'red', 'blue', 'orange'];
export const MAX_VALUE = 13;

export interface Tile {
  id: number;
  /** null for a joker */
  color: Color | null;
  /** 1..13, null for a joker */
  value: number | null;
}

export const isJoker = (t: Tile): boolean => t.value === null;

/** Builds the full set: 4 colours x 1..13 x 2 copies, plus jokers. */
export function createTiles(jokerCount = 2): Tile[] {
  const tiles: Tile[] = [];
  let id = 0;
  for (let copy = 0; copy < 2; copy++) {
    for (const color of COLORS) {
      for (let value = 1; value <= MAX_VALUE; value++) {
        tiles.push({ id: id++, color, value });
      }
    }
  }
  for (let j = 0; j < jokerCount; j++) {
    tiles.push({ id: id++, color: null, value: null });
  }
  return tiles;
}

/** Fisher-Yates shuffle. The rng is injectable so tests stay deterministic. */
export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface Deal {
  racks: Tile[][];
  bag: Tile[];
}

/** Deals `perPlayer` tiles to each player; the remainder becomes the bag. */
export function deal(
  tiles: readonly Tile[],
  playerCount: number,
  perPlayer = 14,
  rng: () => number = Math.random,
): Deal {
  if (playerCount < 2 || playerCount > 4) throw new Error('playerCount must be 2..4');
  const shuffled = shuffle(tiles, rng);
  const needed = playerCount * perPlayer;
  if (shuffled.length < needed) throw new Error('not enough tiles to deal');
  const racks: Tile[][] = [];
  for (let p = 0; p < playerCount; p++) {
    racks.push(shuffled.slice(p * perPlayer, (p + 1) * perPlayer));
  }
  return { racks, bag: shuffled.slice(needed) };
}
