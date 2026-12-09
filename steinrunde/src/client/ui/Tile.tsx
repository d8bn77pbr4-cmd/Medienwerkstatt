import { memo } from 'react';
import { COLOR_NAMES, face } from '../../shared/tiles.ts';

/** Own joker motif: a jester's cap with three bells (not the face of any commercial game). */
export function JokerMark() {
  return (
    <svg className="joker-mark" viewBox="0 0 48 44" aria-hidden="true">
      <path
        className="cap"
        d="M8 33 C9 24 7 17 3 12 C11 13 16 18 18 25 C19 16 21 10 24 5 C27 10 29 16 30 25 C32 18 37 13 45 12 C41 17 39 24 40 33 Z"
      />
      <rect className="band" x="7" y="32" width="34" height="6" rx="2.5" />
      <circle className="bell b1" cx="3.5" cy="11" r="3.2" />
      <circle className="bell b2" cx="24" cy="4.2" r="3.2" />
      <circle className="bell b3" cx="44.5" cy="11" r="3.2" />
    </svg>
  );
}

export function tileLabel(id: number): string {
  const f = face(id);
  return f.joker ? 'Joker' : `${COLOR_NAMES[f.color]} ${f.value}`;
}

/** Inner face of a tile (number or joker motif). */
export function TileFace({ id }: { id: number }) {
  const f = face(id);
  return (
    <span className="face">
      {f.joker ? <JokerMark /> : <span className={`num${f.value === 6 || f.value === 9 ? ' underline' : ''}`}>{f.value}</span>}
    </span>
  );
}

export function tileClass(id: number, extra: string): string {
  const f = face(id);
  return `tile c${f.color}${f.joker ? ' joker' : ''}${extra}`;
}

/** Static tile (result table, previews, rules editor). Game tiles use PosTile. */
export const Tile = memo(function Tile({ id, small, className }: { id: number; small?: boolean; className?: string }) {
  return (
    <div className={tileClass(id, `${small ? ' small' : ''}${className ? ` ${className}` : ''}`)} role="img" aria-label={tileLabel(id)}>
      <TileFace id={id} />
    </div>
  );
});

/** Back of a tile, for opponents' racks. */
export function TileBack({ count }: { count: number }) {
  const shown = Math.min(count, 5);
  return (
    <span className="tile-backs" aria-hidden="true">
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className="tile-back" style={{ transform: `translateX(${i * 4}px)` }} />
      ))}
    </span>
  );
}
