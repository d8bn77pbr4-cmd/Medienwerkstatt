import type { ColorParams, CustomLut, Sequence } from '../types';
import { edit, isLocked } from './common';

/** Bild-Clips (Medium auf Videospur) unter `ids`, nicht gesperrt. */
function videoClipIds(seq: Sequence, ids: string[]): string[] {
  return seq.clips
    .filter((c) => ids.includes(c.id) && c.kind === 'media' && !isLocked(seq, c.trackId) && seq.tracks.find((t) => t.id === c.trackId)?.kind === 'video')
    .map((c) => c.id);
}

/**
 * Farbkorrektur der Bild-Clips unter `ids` über `fn(aktuell | null)` setzen (ein Verlaufsschritt). Tonspuren, Titel und
 * gesperrte Spuren bleiben unberührt. Ändert sich nichts, kommt dieselbe Sequenz zurück.
 */
export function mapClipColor(seq: Sequence, ids: string[], fn: (c: ColorParams | null) => ColorParams): Sequence {
  const hit = videoClipIds(seq, ids);
  if (!hit.length) return seq;
  const changed = hit.filter((id) => JSON.stringify(fn(seq.clips.find((c) => c.id === id)!.color)) !== JSON.stringify(seq.clips.find((c) => c.id === id)!.color));
  if (!changed.length) return seq;
  return edit(seq, (d) => {
    for (const id of changed) {
      const c = d.clips.find((x) => x.id === id)!;
      c.color = fn(seq.clips.find((x) => x.id === id)!.color);
    }
  });
}

/** Eigene LUT der Bild-Clips setzen (`null` entfernt sie). */
export function setCustomLut(seq: Sequence, ids: string[], lut: CustomLut | null): Sequence {
  const hit = videoClipIds(seq, ids).filter((id) => JSON.stringify(seq.clips.find((c) => c.id === id)!.customLut ?? null) !== JSON.stringify(lut));
  if (!hit.length) return seq;
  return edit(seq, (d) => {
    for (const id of hit) {
      const c = d.clips.find((x) => x.id === id)!;
      if (lut) c.customLut = { ...lut };
      else delete c.customLut;
    }
  });
}

/**
 * Wo eine Überblendung hinkommt, wenn man sie auf einen Clip-Rand (`edge`) legt: der Schnitt zu dem Nachbarn auf derselben Spur.
 * `null`, wenn dort kein Clip anstößt.
 */
export function cutAtEdge(seq: Sequence, clipId: string, edge: 'start' | 'end'): { leftId: string; rightId: string } | null {
  const c = seq.clips.find((x) => x.id === clipId);
  if (!c) return null;
  const other = seq.clips.find((x) => x.trackId === c.trackId && x.id !== c.id && (edge === 'start' ? x.start + x.duration === c.start : x.start === c.start + c.duration));
  if (!other) return null;
  return edge === 'start' ? { leftId: other.id, rightId: c.id } : { leftId: c.id, rightId: other.id };
}
