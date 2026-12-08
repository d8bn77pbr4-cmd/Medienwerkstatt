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

export interface TileProps {
  id: number;
  /** Mark the tile for FLIP tracking (only tiles on the board and rack). */
  track?: boolean;
  className?: string;
  selected?: boolean;
  fresh?: boolean;
  lifted?: boolean;
  draggable?: boolean;
  small?: boolean;
  onPointerDown?: (e: React.PointerEvent<HTMLElement>, id: number) => void;
  onKey?: (e: React.KeyboardEvent<HTMLElement>, id: number) => void;
}

export const Tile = memo(function Tile(p: TileProps) {
  const f = face(p.id);
  const cls = [
    'tile',
    `c${f.color}`,
    f.joker ? 'joker' : '',
    p.small ? 'small' : '',
    p.selected ? 'selected' : '',
    p.fresh ? 'fresh' : '',
    p.lifted ? 'lifted' : '',
    p.draggable ? 'can-drag' : '',
    p.className ?? '',
  ].filter(Boolean).join(' ');
  const interactive = !!(p.onPointerDown || p.onKey);
  return (
    <div
      className={cls}
      data-tid={p.track ? p.id : undefined}
      role={interactive ? 'button' : 'img'}
      tabIndex={interactive ? 0 : undefined}
      aria-label={tileLabel(p.id)}
      aria-pressed={interactive ? !!p.selected : undefined}
      onPointerDown={p.onPointerDown ? (e) => p.onPointerDown!(e, p.id) : undefined}
      onKeyDown={p.onKey ? (e) => p.onKey!(e, p.id) : undefined}
    >
      <span className="face">
        {f.joker ? <JokerMark /> : <span className={`num${f.value === 6 || f.value === 9 ? ' underline' : ''}`}>{f.value}</span>}
      </span>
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
