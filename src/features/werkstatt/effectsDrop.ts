import { cutAtEdge } from '../../domain/timeline/ops';
import type { Frames, MediaItem, Sequence, TrackId } from '../../domain/timeline/types';
import type { Effect } from './effectsCatalog';
import { frameToX, rowAtY, xToFrame, type Row, type View } from './timelineCanvas';
import { planMediaDrop, type DropPlan } from './timelineDrop';

/**
 * Ablegen eines Effekts aus dem Bedienfeld „Effekte“ in der Timeline (rein, ohne React). Wie in Premiere:
 *  - Übergang: auf einen Schnitt zwischen zwei Clips derselben Spur, oder auf Anfang/Ende eines Clips (dort, wo ein Nachbar anstößt);
 *  - Look, Belichtung, LUT: auf einen Bild-Clip;
 *  - Sound: auf eine Tonspur zu einer Zeit (wie ein Medium, mit Einrasten).
 */
export type EffectDropPlan =
  | { kind: 'cut'; leftId: string; rightId: string; frame: Frames; trackId: TrackId }
  | { kind: 'clip'; clipId: string; trackId: TrackId }
  | { kind: 'sound'; plan: DropPlan; media: MediaItem };

/** Greifbreite in Pixeln um einen Schnitt, innerhalb der ein Übergang dort ankommt. */
export const CUT_GRAB_PX = 14;
/** Anteil der Clip-Breite (höchstens `EDGE_ZONE_PX`), der als Anfang bzw. Ende gilt. */
const EDGE_ZONE = 0.3;
const EDGE_ZONE_PX = 40;

export type EffectDropInput = {
  seq: Sequence;
  rows: Row[];
  view: View;
  /** Zeiger relativ zur Zeichenfläche. */
  x: number;
  y: number;
  effect: Effect;
  insert: boolean;
  snapping: boolean;
  playhead: Frames;
  uiTargets: { video: TrackId; audio: TrackId };
};

/** Vorläufiges Medium für die Planung eines Sound-Drops (das echte entsteht erst beim Ablegen durch den Import). */
export function virtualSound(e: Effect): MediaItem {
  const sec = e.kind === 'sound' ? e.sfx.seconds : 3;
  return {
    id: `virtual:${e.id}`, name: e.name, path: '', proxyPath: null, shotSize: null, kind: 'audio', durationSec: sec, width: 0, height: 0, fps: null,
    hasAudio: true, hdr: false, videoCodec: null, audioCodec: 'pcm_s16le', rotation: 0,
  };
}

/** Schnitt in der Nähe von x auf der Spur (Greifbreite), sonst ein Clip-Rand unter dem Zeiger mit Nachbar. */
function cutNear(seq: Sequence, trackId: TrackId, view: View, x: number): { leftId: string; rightId: string; frame: Frames } | null {
  const clips = seq.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
  let best: { leftId: string; rightId: string; frame: Frames } | null = null;
  let dist = CUT_GRAB_PX + 1;
  for (let i = 0; i + 1 < clips.length; i++) {
    const [l, r] = [clips[i], clips[i + 1]];
    if (l.start + l.duration !== r.start) continue;
    const d = Math.abs(frameToX(r.start, view) - x);
    if (d < dist) {
      dist = d;
      best = { leftId: l.id, rightId: r.id, frame: r.start };
    }
  }
  if (best) return best;
  const frame = xToFrame(x, view);
  const c = clips.find((k) => k.start <= frame && frame < k.start + k.duration);
  if (!c) return null;
  const zone = Math.min(EDGE_ZONE_PX, c.duration * view.pxPerFrame * EDGE_ZONE);
  const edge = x - frameToX(c.start, view) <= zone ? 'start' : frameToX(c.start + c.duration, view) - x <= zone ? 'end' : null;
  const cut = edge ? cutAtEdge(seq, c.id, edge) : null;
  if (!cut) return null;
  return { ...cut, frame: edge === 'start' ? c.start : c.start + c.duration };
}

export function planEffectDrop(d: EffectDropInput): EffectDropPlan | null {
  const row = rowAtY(d.rows, d.y);
  if (!row || row.locked) return null;
  const e = d.effect;
  if (e.kind === 'transition') {
    if (row.kind !== 'video') return null;
    const cut = cutNear(d.seq, row.trackId, d.view, d.x);
    return cut ? { kind: 'cut', ...cut, trackId: row.trackId } : null;
  }
  if (e.kind === 'look' || e.kind === 'exposure' || e.kind === 'lut') {
    if (row.kind !== 'video') return null;
    const frame = xToFrame(d.x, d.view);
    const c = d.seq.clips.find((k) => k.trackId === row.trackId && k.kind === 'media' && k.start <= frame && frame < k.start + k.duration);
    return c ? { kind: 'clip', clipId: c.id, trackId: row.trackId } : null;
  }
  if (row.kind !== 'audio') return null;
  const media = virtualSound(e);
  const plan = planMediaDrop({
    seq: d.seq, rows: d.rows, view: d.view, x: d.x, y: d.y, media, srcIn: 0, srcOut: media.durationSec, insert: d.insert,
    snapping: d.snapping, playhead: d.playhead, uiTargets: d.uiTargets,
  });
  return plan ? { kind: 'sound', plan, media } : null;
}

/** Gleiche Pläne (weniger Neuzeichnungen beim Ziehen). */
export function samePlan(a: EffectDropPlan | null, b: EffectDropPlan | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'cut' && b.kind === 'cut') return a.leftId === b.leftId && a.rightId === b.rightId;
  if (a.kind === 'clip' && b.kind === 'clip') return a.clipId === b.clipId;
  if (a.kind === 'sound' && b.kind === 'sound') return a.plan.at === b.plan.at && a.plan.trackId === b.plan.trackId && a.plan.mode === b.plan.mode && a.plan.snapAt === b.plan.snapAt;
  return false;
}
