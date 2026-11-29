import { describe, expect, it } from 'vitest';
import { applyColor } from '../../src/domain/render/color';
import { EXPOSURE_PRESETS, LOOKS, NEUTRAL_COLOR, addColor } from '../../src/domain/render/looks';
import { cutAtEdge, insertEdit, mapClipColor, setCustomLut } from '../../src/domain/timeline/ops';
import { sanitizeClip, sanitizeProject } from '../../src/domain/timeline/schema';
import { newSequence } from '../../src/domain/timeline/sequence';
import type { MediaItem, Sequence } from '../../src/domain/timeline/types';
import { FOLDERS, dragIdOf, effectIdOf, effectsFor, fold, isEffectId, matches } from '../../src/features/werkstatt/effectsCatalog';
import { CUT_GRAB_PX, planEffectDrop, virtualSound } from '../../src/features/werkstatt/effectsDrop';
import { layoutRows, viewOf } from '../../src/features/werkstatt/timelineCanvas';
import { parseIndex, type LibraryEntry } from '../../src/features/werkstatt/library';

const media = (id: string, o: Partial<MediaItem> = {}): MediaItem => ({
  kind: 'video', durationSec: 10, width: 1920, height: 1080, fps: 25, hasAudio: true, hdr: false, videoCodec: 'h264', audioCodec: 'aac',
  rotation: 0, id, name: id, path: `/p/${id}.mov`, proxyPath: null, shotSize: null, ...o,
});
const A = media('a');
const B = media('b');
let n = 0;
const idGen = () => `i${++n}`;
/** A 0–50, B 50–100 auf V1 (mit Ton auf A1). */
function seq(): Sequence {
  let s = newSequence({ width: 1920, height: 1080, fps: 25, name: 'x' }, idGen);
  s = insertEdit(s, A, 2, 4, 0, { video: 'V1', audio: 'A1' }, 'overwrite', { idGen });
  s = insertEdit(s, B, 2, 4, 50, { video: 'V1', audio: 'A1' }, 'overwrite', { idGen });
  return s;
}
const v1 = (s: Sequence) => s.clips.filter((c) => c.trackId === 'V1').sort((a, b) => a.start - b.start);

describe('Looks und Belichtung', () => {
  it('acht Looks mit den geforderten Namen, alle im Reglerbereich, alle nicht neutral', () => {
    expect(LOOKS.map((l) => l.name)).toEqual(['Warm', 'Kalt', 'Teal & Orange', 'Schwarzweiß', 'Kontrast+', 'Vintage', 'Nacht', 'Entsättigt']);
    for (const l of LOOKS) {
      expect(l.params).not.toEqual(NEUTRAL_COLOR);
      expect(Math.abs(l.params.exposure)).toBeLessThanOrEqual(2);
      for (const k of ['contrast', 'highlights', 'shadows', 'temperature', 'tint', 'saturation'] as const) expect(Math.abs(l.params[k]), `${l.name} ${k}`).toBeLessThanOrEqual(100);
    }
  });
  it('Looks wirken wie beschrieben (über applyColor)', () => {
    const look = (id: string) => LOOKS.find((l) => l.id === id)!.params;
    const gray: [number, number, number] = [0.5, 0.5, 0.5];
    const warm = applyColor(look('warm'), gray);
    expect(warm[0]).toBeGreaterThan(warm[2]);
    const kalt = applyColor(look('kalt'), gray);
    expect(kalt[2]).toBeGreaterThan(kalt[0]);
    const sw = applyColor(look('sw'), [0.8, 0.3, 0.2]);
    expect(sw[0]).toBeCloseTo(sw[1], 6);
    expect(sw[1]).toBeCloseTo(sw[2], 6);
    // Vintage: Schwarz wird angehoben (ausgeblichen), weniger Sättigung, warm.
    expect(applyColor(look('vintage'), [0, 0, 0])[1]).toBeGreaterThan(0.08);
    // Nacht: dunkler und kühl.
    const nacht = applyColor(look('nacht'), gray);
    expect(nacht[1]).toBeLessThan(0.45);
    expect(nacht[2]).toBeGreaterThan(nacht[0]);
    // Kontrast+: dunkle Töne dunkler, helle heller.
    expect(applyColor(look('kontrast'), [0.3, 0.3, 0.3])[0]).toBeLessThan(0.3);
    expect(applyColor(look('kontrast'), [0.7, 0.7, 0.7])[0]).toBeGreaterThan(0.7);
    // Entsättigt: Abstand zum Grau kleiner.
    const e = applyColor(look('entsaettigt'), [0.9, 0.4, 0.2]);
    expect(e[0] - e[2]).toBeLessThan(0.7 - 0.1);
  });
  it('Belichtung addiert zu den aktuellen Werten und begrenzt auf ±2 Blenden', () => {
    const plus = EXPOSURE_PRESETS.find((p) => p.id === 'plus1')!;
    expect(addColor(null, plus.delta).exposure).toBe(1);
    expect(addColor({ ...NEUTRAL_COLOR, exposure: 0.5, contrast: 10 }, plus.delta)).toEqual({ ...NEUTRAL_COLOR, exposure: 1.5, contrast: 10 });
    expect(addColor({ ...NEUTRAL_COLOR, exposure: 1.5 }, plus.delta).exposure).toBe(2);
    expect(addColor({ ...NEUTRAL_COLOR, exposure: -1.8 }, EXPOSURE_PRESETS.find((p) => p.id === 'minus1')!.delta).exposure).toBe(-2);
    expect(addColor({ ...NEUTRAL_COLOR, exposure: 0.1 }, EXPOSURE_PRESETS.find((p) => p.id === 'minus-half')!.delta).exposure).toBe(-0.4);
    const auto = EXPOSURE_PRESETS.find((p) => p.id === 'auto-kontrast')!;
    expect(addColor({ ...NEUTRAL_COLOR, contrast: 95 }, auto.delta).contrast).toBe(100);
    expect(EXPOSURE_PRESETS.map((p) => p.name)).toEqual(['+1 Blende', '−1 Blende', '+½ Blende', '−½ Blende', 'Auto-Kontrast leicht']);
  });
});

describe('Operationen', () => {
  it('mapClipColor färbt nur Bild-Clips (ein Schritt), Ton und gesperrte Spuren bleiben', () => {
    const s = seq();
    const [a] = v1(s);
    const audio = s.clips.find((c) => c.trackId === 'A1')!;
    const warm = LOOKS[0].params;
    const next = mapClipColor(s, [a.id, audio.id], () => warm);
    expect(next.clips.find((c) => c.id === a.id)!.color).toEqual(warm);
    expect(next.clips.find((c) => c.id === audio.id)!.color).toBeNull();
    expect(mapClipColor(next, [a.id], () => warm)).toBe(next);
    expect(mapClipColor(s, [audio.id], () => warm)).toBe(s);
    const locked = { ...s, tracks: s.tracks.map((t) => (t.id === 'V1' ? { ...t, locked: true } : t)) };
    expect(mapClipColor(locked, [a.id], () => warm)).toBe(locked);
  });
  it('setCustomLut setzt und entfernt die LUT, Clips ohne Änderung geben dieselbe Sequenz zurück', () => {
    const s = seq();
    const [a, b] = v1(s);
    const lut = { name: 'Look', path: 'LUTs/Look.cube' };
    const on = setCustomLut(s, [a.id, b.id], lut);
    expect(on.clips.find((c) => c.id === a.id)!.customLut).toEqual(lut);
    expect(setCustomLut(on, [a.id], lut)).toBe(on);
    const off = setCustomLut(on, [a.id], null);
    expect(off.clips.find((c) => c.id === a.id)).not.toHaveProperty('customLut');
    expect(off.clips.find((c) => c.id === b.id)!.customLut).toEqual(lut);
  });
  it('cutAtEdge: Schnitt am Ende bzw. Anfang eines Clips mit Nachbar', () => {
    const s = seq();
    const [a, b] = v1(s);
    expect(cutAtEdge(s, a.id, 'end')).toEqual({ leftId: a.id, rightId: b.id });
    expect(cutAtEdge(s, b.id, 'start')).toEqual({ leftId: a.id, rightId: b.id });
    expect(cutAtEdge(s, a.id, 'start')).toBeNull();
    expect(cutAtEdge(s, b.id, 'end')).toBeNull();
  });
});

describe('Katalog und Suche', () => {
  const entries: LibraryEntry[] = [
    { id: 'l1', kind: 'lut', name: 'Kodak Look', rel: 'LUTs/k.cube', path: '/L/LUTs/k.cube' },
    { id: 's1', kind: 'sound', name: 'Mein Knall', rel: 'Sounds/k.wav', path: '/L/Sounds/k.wav' },
  ];
  const all = effectsFor(entries);
  it('fünf Ordner, 12 Übergänge, 8 Looks, 5 Belichtungen, 8 Sounds und die eigenen Einträge', () => {
    expect(FOLDERS.map((f) => f.label)).toEqual(['Videoübergänge', 'Looks', 'Belichtung', 'Soundeffekte', 'Eigene (Importiert)']);
    const count = (id: string) => all.filter((e) => e.folder === id).length;
    expect([count('transitions'), count('looks'), count('exposure'), count('sounds'), count('own')]).toEqual([12, 8, 5, 8, 2]);
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
  });
  it('Suche ohne Akzente und Großschreibung, jedes Wort muss passen', () => {
    expect(fold('Überblendung ÄÖß')).toBe('uberblendung aoss');
    const names = (q: string) => all.filter((e) => matches(e, q)).map((e) => e.name);
    expect(names('wischen')).toEqual(['Wischen links', 'Wischen rechts', 'Wischen oben', 'Wischen unten']);
    expect(names('SCHWARZ')).toEqual(expect.arrayContaining(['Blende über Schwarz', 'Schwarzweiß']));
    expect(names('kreis auf')).toEqual(['Kreis auf']);
    expect(names('kodak')).toEqual(['Kodak Look']);
    expect(names('importiert')).toEqual(['Kodak Look', 'Mein Knall']);
    expect(names('   ').length).toBe(all.length);
    expect(names('qwertz')).toEqual([]);
  });
  it('Zieh-Kennung', () => {
    expect(isEffectId(dragIdOf({ id: 'tr:wipeLeft' }))).toBe(true);
    expect(isEffectId('a-media-id')).toBe(false);
    expect(effectIdOf('fx:tr:wipeLeft')).toBe('tr:wipeLeft');
  });
  it('Verzeichnis der Bibliothek: kaputte Einträge und Dateien fallen weg', () => {
    expect(parseIndex(null)).toEqual([]);
    expect(parseIndex('kein json')).toEqual([]);
    expect(parseIndex(JSON.stringify({ entries: [entries[0], { id: 1 }, 'x', { ...entries[1], kind: 'video' }] }))).toEqual([entries[0]]);
  });
});

describe('Ablegen in der Timeline (Plan)', () => {
  const s = seq();
  const rows = layoutRows(s.tracks);
  const view = viewOf(80, 25, 0);
  const x = (f: number) => f * view.pxPerFrame;
  const y = (id: string) => rows.find((r) => r.trackId === id)!.y + 5;
  const base = { seq: s, rows, view, insert: false, snapping: false, playhead: 0, uiTargets: { video: 'V1', audio: 'A1' } };
  const fx = (id: string) => effectsFor([]).find((e) => e.id === id)!;
  const [a, b] = v1(s);

  it('Übergang: auf den Schnitt (Greifbreite) → Schnitt; knapp daneben → Rand des Clips mit Nachbar; Mitte, Rand ohne Nachbar, Tonspur → nichts', () => {
    const t = fx('tr:wipeLeft');
    expect(planEffectDrop({ ...base, x: x(50), y: y('V1'), effect: t })).toMatchObject({ kind: 'cut', leftId: a.id, rightId: b.id, frame: 50 });
    expect(planEffectDrop({ ...base, x: x(50) + CUT_GRAB_PX - 2, y: y('V1'), effect: t })).toMatchObject({ kind: 'cut' });
    expect(planEffectDrop({ ...base, x: x(47), y: y('V1'), effect: t })).toMatchObject({ kind: 'cut', frame: 50 });
    expect(planEffectDrop({ ...base, x: x(53), y: y('V1'), effect: t })).toMatchObject({ kind: 'cut', frame: 50 });
    expect(planEffectDrop({ ...base, x: x(25), y: y('V1'), effect: t })).toBeNull();
    expect(planEffectDrop({ ...base, x: x(1), y: y('V1'), effect: t })).toBeNull();
    expect(planEffectDrop({ ...base, x: x(99), y: y('V1'), effect: t })).toBeNull();
    expect(planEffectDrop({ ...base, x: x(50), y: y('A1'), effect: t })).toBeNull();
    expect(planEffectDrop({ ...base, x: x(50), y: y('V2'), effect: t })).toBeNull();
  });
  it('Look, Belichtung, LUT: nur auf einen Bild-Clip', () => {
    expect(planEffectDrop({ ...base, x: x(20), y: y('V1'), effect: fx('look:warm') })).toEqual({ kind: 'clip', clipId: a.id, trackId: 'V1' });
    expect(planEffectDrop({ ...base, x: x(70), y: y('V1'), effect: fx('exp:plus1') })).toEqual({ kind: 'clip', clipId: b.id, trackId: 'V1' });
    expect(planEffectDrop({ ...base, x: x(20), y: y('A1'), effect: fx('look:warm') })).toBeNull();
    expect(planEffectDrop({ ...base, x: x(120), y: y('V1'), effect: fx('look:warm') })).toBeNull();
  });
  it('gesperrte Spur: nichts', () => {
    const locked = { ...s, tracks: s.tracks.map((t) => (t.id === 'V1' ? { ...t, locked: true } : t)) };
    expect(planEffectDrop({ ...base, seq: locked, rows: layoutRows(locked.tracks), x: x(20), y: y('V1'), effect: fx('look:warm') })).toBeNull();
  });
  it('Sound: nur auf eine Tonspur, mit Zeit, Einrasten und ⌘ = Einfügen', () => {
    const w = fx('sfx:whoosh');
    const plan = planEffectDrop({ ...base, x: x(75), y: y('A2'), effect: w });
    expect(plan).toMatchObject({ kind: 'sound', plan: { at: 75, mode: 'overwrite', trackId: 'A2', len: 30 } });
    const snapped = planEffectDrop({ ...base, snapping: true, x: x(52), y: y('A1'), effect: w });
    expect(snapped).toMatchObject({ kind: 'sound', plan: { at: 50, snapAt: 50 } });
    expect(planEffectDrop({ ...base, insert: true, x: x(75), y: y('A1'), effect: w })).toMatchObject({ kind: 'sound', plan: { mode: 'insert' } });
    expect(planEffectDrop({ ...base, x: x(75), y: y('V1'), effect: w })).toBeNull();
    expect(virtualSound(w)).toMatchObject({ kind: 'audio', hasAudio: true, durationSec: 1.2 });
  });
});

describe('Laden: eigene LUT und Übergangsstil', () => {
  it('gültige LUT bleibt (gleiches Objekt), ungültige fällt weg, ältere Projekte ändern sich nicht', () => {
    const [a] = v1(seq());
    expect(sanitizeClip(a)).toBe(a);
    const ok = { ...a, customLut: { name: 'Look', path: 'LUTs/Look.cube' } };
    expect(sanitizeClip(ok)).toBe(ok);
    for (const bad of [{ name: 'x', path: '../../etc/passwd' }, { name: 'x', path: '/abs/a.cube' }, { name: 3, path: 'LUTs/a.cube' }, 'text', null, []]) {
      const fixed = sanitizeClip({ ...a, customLut: bad as never });
      expect(fixed).not.toHaveProperty('customLut');
      expect(fixed.id).toBe(a.id);
    }
    const s = seq();
    const project = { version: 1 as const, media: [], sequences: [s], activeSequenceId: s.id, exports: [] };
    expect(sanitizeProject(project)).toBe(project);
  });
});
