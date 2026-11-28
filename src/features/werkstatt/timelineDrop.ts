import { isLocked } from '../../domain/timeline/ops/common';
import { snapTargets } from '../../domain/timeline/snap';
import type { Frames, MediaItem, Sequence, TrackId } from '../../domain/timeline/types';
import { rowAtY, snapDelta, snapThreshold, xToFrame, type Row, type View } from './timelineCanvas';

/**
 * Ablegen eines Mediums aus der Bibliothek in der Timeline (rein, ohne React): Spur und Zeit aus dem Zeiger,
 * Einrasten von Anfang und Ende auf die Ziele aus `snap.ts`. Normal Überschreiben, mit ⌘ Einfügen (wie in Premiere).
 * Bild und Ton landen verknüpft: die Art der Spur unter dem Zeiger dort, die andere Art auf ihrer Zielspur.
 */
export type DropPlan = {
  at: Frames;
  len: Frames;
  mode: 'insert' | 'overwrite';
  /** Für `insertEdit`. */
  targets: { video?: TrackId; audio?: TrackId };
  /** Spuren, auf denen der Clip landet (Anzeige). */
  trackIds: TrackId[];
  /** Spur unter dem Zeiger. */
  trackId: TrackId;
  /** Einrast-Ziel (Bild) oder `null`. */
  snapAt: Frames | null;
};

export type DropInput = {
  seq: Sequence;
  rows: Row[];
  view: View;
  /** Zeiger relativ zur Zeichenfläche (CSS-Pixel). */
  x: number;
  y: number;
  media: MediaItem;
  /** Bereich der Quelle in Sekunden (ganzes Medium oder die Marken im Quell-Monitor). */
  srcIn: number;
  srcOut: number;
  /** ⌘ gehalten: Einfügen (schiebt Späteres nach rechts). */
  insert: boolean;
  snapping: boolean;
  playhead: Frames;
  /** Zielspuren für die jeweils andere Art (wie bei „,“ und „.“). */
  uiTargets: { video: TrackId; audio: TrackId };
};

const usable = (seq: Sequence, id: TrackId | undefined, kind: 'video' | 'audio'): TrackId | undefined =>
  id !== undefined && seq.tracks.some((t) => t.id === id && t.kind === kind) && !isLocked(seq, id) ? id : undefined;

/** Was beim Loslassen an dieser Stelle entstünde, oder `null` (keine passende oder eine gesperrte Spur). */
export function planMediaDrop(d: DropInput): DropPlan | null {
  const { seq, media } = d;
  const row = rowAtY(d.rows, d.y);
  if (!row || row.locked || !(d.srcOut > d.srcIn)) return null;
  const hasPicture = media.kind !== 'audio';
  const hasSound = media.kind === 'audio' || (media.kind === 'video' && media.hasAudio);
  if (row.kind === 'video' ? !hasPicture : !hasSound) return null;
  const video = hasPicture ? usable(seq, row.kind === 'video' ? row.trackId : d.uiTargets.video, 'video') : undefined;
  const audio = hasSound ? usable(seq, row.kind === 'audio' ? row.trackId : d.uiTargets.audio, 'audio') : undefined;
  const trackIds = [video, audio].filter((t): t is TrackId => t !== undefined);
  if (!trackIds.includes(row.trackId)) return null;
  const len = Math.max(1, Math.round((d.srcOut - d.srcIn) * seq.fps));
  const raw = Math.max(0, Math.round(xToFrame(d.x, d.view)));
  let at = raw;
  let snapAt: Frames | null = null;
  if (d.snapping) {
    const s = snapDelta([raw, raw + len], 0, snapTargets(seq, d.playhead), snapThreshold(d.view));
    if (raw + s.delta >= 0) {
      at = raw + s.delta;
      snapAt = s.at;
    }
  }
  return { at, len, mode: d.insert ? 'insert' : 'overwrite', targets: { video, audio }, trackIds, trackId: row.trackId, snapAt };
}

/** Gleiche Pläne (für weniger Neuzeichnungen beim Ziehen). */
export function samePlan(a: DropPlan | null, b: DropPlan | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.at === b.at && a.len === b.len && a.mode === b.mode && a.trackId === b.trackId && a.snapAt === b.snapAt && a.trackIds.join() === b.trackIds.join();
}
