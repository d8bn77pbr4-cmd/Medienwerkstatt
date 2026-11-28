import { describe, expect, it } from 'vitest';
import { insertEdit } from '../../src/domain/timeline/ops';
import { newSequence } from '../../src/domain/timeline/sequence';
import type { Clip, MediaItem, Sequence } from '../../src/domain/timeline/types';
import { History } from '../../src/domain/timeline/history';
import { ROW_H, RULER_H, frameToX, layoutRows, viewOf } from '../../src/features/werkstatt/timelineCanvas';
import { planMediaDrop, samePlan, type DropInput } from '../../src/features/werkstatt/timelineDrop';

const FPS = 25;
const VIEW = viewOf(80, FPS, 0); // 3,2 px je Bild, Einrast-Schwelle 2,5 Bilder
// Zeilen von oben: V2, V1, A1, A2 …
const Y = { V2: RULER_H + ROW_H.video / 2, V1: RULER_H + ROW_H.video * 1.5, A1: RULER_H + 2 * ROW_H.video + ROW_H.audio / 2, A2: RULER_H + 2 * ROW_H.video + ROW_H.audio * 1.5 };

const clip = (id: string, trackId: string, start: number, duration: number, o: Partial<Clip> = {}): Clip => ({
  id, trackId, kind: 'media', mediaId: 'old', start, duration, sourceIn: 0, linkId: null, gainDb: 0, fadeIn: 0, fadeOut: 0, color: null, title: null, ...o,
});
const media = (o: Partial<MediaItem> = {}): MediaItem => ({
  id: 'm', name: 'clip.mov', path: '/m.mov', proxyPath: null, shotSize: null, kind: 'video', durationSec: 2, width: 1920, height: 1080,
  fps: 25, hasAudio: true, hdr: false, videoCodec: 'h264', audioCodec: 'aac', rotation: 0, ...o,
});
const seqWith = (clips: Clip[]): Sequence => ({ ...newSequence({ width: 1920, height: 1080, fps: FPS, name: 't' }, () => 's'), clips });

function input(seq: Sequence, frame: number, y: number, o: Partial<DropInput> = {}): DropInput {
  return {
    seq, rows: layoutRows(seq.tracks), view: VIEW, x: frameToX(frame, VIEW), y, media: media(), srcIn: 0, srcOut: 2,
    insert: false, snapping: true, playhead: 1000, uiTargets: { video: 'V1', audio: 'A1' }, ...o,
  };
}

// V1: a 0–100 ↔ A1: x 0–100 (verknüpft), V1: b 100–150
const base = seqWith([clip('a', 'V1', 0, 100, { linkId: 'L' }), clip('x', 'A1', 0, 100, { linkId: 'L' }), clip('b', 'V1', 100, 50)]);

describe('planMediaDrop: Spur und Zeit aus dem Zeiger', () => {
  it('Video mit Ton auf V1 bei Bild 40: Überschreiben, Bild auf V1, Ton auf der Ziel-Tonspur A1', () => {
    const p = planMediaDrop(input(base, 40, Y.V1))!;
    expect(p).toMatchObject({ at: 40, len: 50, mode: 'overwrite', trackId: 'V1', trackIds: ['V1', 'A1'], targets: { video: 'V1', audio: 'A1' }, snapAt: null });
  });

  it('auf V2 legt das Bild auf V2, auf A2 den Ton auf A2 (die andere Art auf ihre Zielspur)', () => {
    expect(planMediaDrop(input(base, 40, Y.V2))!.targets).toEqual({ video: 'V2', audio: 'A1' });
    expect(planMediaDrop(input(base, 40, Y.A2))!.targets).toEqual({ video: 'V1', audio: 'A2' });
  });

  it('⌘ = Einfügen', () => {
    expect(planMediaDrop(input(base, 40, Y.V1, { insert: true }))!.mode).toBe('insert');
  });

  it('rastet Anfang oder Ende auf Clip-Kanten ein (snap.ts), ohne Einrasten nicht', () => {
    // Anfang 98 → 100 (Ende von a)
    expect(planMediaDrop(input(base, 98, Y.V1))).toMatchObject({ at: 100, snapAt: 100 });
    // Ende 48 + 50 = 98 → 100: Anfang 50
    expect(planMediaDrop(input(base, 48, Y.V1))).toMatchObject({ at: 50, snapAt: 100 });
    expect(planMediaDrop(input(base, 98, Y.V1, { snapping: false }))).toMatchObject({ at: 98, snapAt: null });
    // Abspielkopf ist ein Ziel
    expect(planMediaDrop(input(base, 61, Y.V1, { playhead: 60 }))).toMatchObject({ at: 60, snapAt: 60 });
  });

  it('nimmt nichts an: Lineal, gesperrte Spur, Ton ohne Tonspur, Bild auf Tonspur, leerer Bereich', () => {
    expect(planMediaDrop(input(base, 40, RULER_H / 2))).toBeNull();
    const locked = { ...base, tracks: base.tracks.map((t) => (t.id === 'V1' ? { ...t, locked: true } : t)) };
    expect(planMediaDrop(input(locked, 40, Y.V1))).toBeNull();
    expect(planMediaDrop(input(base, 40, Y.V1, { media: media({ kind: 'audio', width: 0, height: 0, fps: null }) }))).toBeNull();
    expect(planMediaDrop(input(base, 40, Y.A1, { media: media({ kind: 'image', hasAudio: false }) }))).toBeNull();
    expect(planMediaDrop(input(base, 40, Y.A1, { media: media({ hasAudio: false }) }))).toBeNull();
    expect(planMediaDrop(input(base, 40, Y.V1, { srcIn: 1, srcOut: 1 }))).toBeNull();
  });

  it('Ton-Datei auf A2; Bild (5 s) nur auf die Videospur; gesperrte Ziel-Tonspur fällt weg', () => {
    expect(planMediaDrop(input(base, 0, Y.A2, { media: media({ kind: 'audio', width: 0, height: 0, fps: null }) }))!.trackIds).toEqual(['A2']);
    const still = planMediaDrop(input(base, 0, Y.V2, { media: media({ kind: 'image', hasAudio: false, durationSec: 0 }), srcOut: 5 }))!;
    expect(still).toMatchObject({ len: 125, trackIds: ['V2'] });
    const a1Locked = { ...base, tracks: base.tracks.map((t) => (t.id === 'A1' ? { ...t, locked: true } : t)) };
    expect(planMediaDrop(input(a1Locked, 200, Y.V1))!.trackIds).toEqual(['V1']);
  });

  it('samePlan vergleicht den Inhalt', () => {
    const a = planMediaDrop(input(base, 40, Y.V1));
    expect(samePlan(a, planMediaDrop(input(base, 40, Y.V1)))).toBe(true);
    expect(samePlan(a, planMediaDrop(input(base, 41, Y.V1, { snapping: false })))).toBe(false);
    expect(samePlan(a, null)).toBe(false);
  });
});

describe('Ablegen mit insertEdit: ein Verlaufsschritt', () => {
  const ids = () => {
    let n = 0;
    return () => `n${++n}`;
  };
  const apply = (seq: Sequence, frame: number, y: number, insert: boolean) => {
    const p = planMediaDrop(input(seq, frame, y, { insert, snapping: false }))!;
    return insertEdit(seq, media(), 0, 2, p.at, p.targets, p.mode, { idGen: ids() });
  };

  it('Überschreiben ersetzt an der Stelle; verknüpftes Paar V1/A1; Länge der Sequenz bleibt', () => {
    const out = apply(base, 40, Y.V1, false);
    const added = out.clips.filter((c) => c.mediaId === 'm');
    expect(added.map((c) => [c.trackId, c.start, c.duration])).toEqual([['V1', 40, 50], ['A1', 40, 50]]);
    expect(added[0].linkId).not.toBeNull();
    expect(added[0].linkId).toBe(added[1].linkId);
    expect(Math.max(...out.clips.map((c) => c.start + c.duration))).toBe(150);
  });

  it('⌘-Einfügen schiebt alles ab der Stelle um die Länge nach rechts (wie ⌘-Ziehen in Premiere)', () => {
    const out = apply(base, 40, Y.V1, true);
    expect(Math.max(...out.clips.map((c) => c.start + c.duration))).toBe(200);
    expect(out.clips.find((c) => c.id === 'b')!.start).toBe(150);
  });

  it('Rückgängig nimmt das ganze Ablegen in einem Schritt zurück, Wiederholen bringt es wieder', () => {
    const h = new History<Sequence>(base);
    h.push(apply(base, 40, Y.V1, true));
    expect(h.present.clips.some((c) => c.mediaId === 'm')).toBe(true);
    expect(h.undo()).toBe(base);
    expect(h.canUndo).toBe(false);
    expect(h.redo().clips.filter((c) => c.mediaId === 'm')).toHaveLength(2);
  });
});
