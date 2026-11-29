import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addMarker, canRedo, canUndo, newTonDoc, nextStepPath, pushStep, redoStep, removeMarker, sanitizeTonDoc, undoLabel, undoStep } from '../../src/domain/ton/doc';
import {
  defaultEffect, effectFilter, exportArgs, extractArgs, filterArgs, previewRange, rangeArgs, type EffectKind, type EffectSpec,
} from '../../src/domain/ton/effects';
import { buildPeaks, crop, curve, fade, gain, insert, normalize, overwrite, peak, peaksForView, remove, silence, slice, toDb } from '../../src/domain/ton/pcm';
import { encodeWav, frames, parseWav, seconds, type Pcm } from '../../src/domain/ton/wav';
import { TON_HISTORY_MAX } from '../../src/domain/ton/types';
import { freeProjectsOf, newTonProject, appOf } from '../../src/domain/projects';
import { matchTonKey, TON_KEYMAP } from '../../src/features/ton/tonKeymap';

const SR = 1000;
/** 1 s Rechteck-Signal mit Betrag 0,5, zwei Kanäle. */
const buf = (n = SR, v = 0.5): Pcm => ({ sampleRate: SR, channels: [new Float32Array(n).fill(v), new Float32Array(n).fill(-v)] });
const doc = () => newTonDoc('Interview.wav', 48000, 2, 'Bearbeitung/original.wav');

describe('Ton: Dokument', () => {
  it('neues Dokument: Original als einziger Schritt', () => {
    const d = doc();
    expect(d.history).toEqual([{ label: 'Original', path: 'Bearbeitung/original.wav' }]);
    expect(d.current).toBe('Bearbeitung/original.wav');
    expect(sanitizeTonDoc(d)).toEqual(d);
  });

  it('Validierung lehnt Unbrauchbares ab und bereinigt den Rest', () => {
    const d = doc();
    for (const bad of [
      null, 'x', { ...d, version: 2 }, { ...d, sampleRate: 100 }, { ...d, sampleRate: 44100.5 }, { ...d, channels: 0 }, { ...d, channels: 9 },
      { ...d, current: 'Bearbeitung/anders.wav' }, { ...d, history: [] }, { ...d, history: [{ label: 'x', path: '../x.wav' }], current: '../x.wav' },
      { ...d, history: [{ label: 'x', path: 'Bearbeitung/a/b.wav' }], current: 'Bearbeitung/a/b.wav' },
    ]) expect(sanitizeTonDoc(bad), JSON.stringify(bad)).toBeNull();
    const dirty = sanitizeTonDoc({ ...d, markers: [{ t: 3, name: 'b' }, { t: -1, name: 'x' }, { t: 1, name: 'a' }, 'kaputt'], selection: { start: 5, end: 2 }, extra: 1 });
    expect(dirty?.markers).toEqual([{ t: 1, name: 'a' }, { t: 3, name: 'b' }]);
    expect(dirty?.selection).toEqual({ start: 2, end: 5 });
    expect(sanitizeTonDoc({ ...d, selection: { start: 2, end: 2 } })?.selection).toBeUndefined();
  });

  it('Verlauf und Rückgängig-Zeiger: Schritt, zurück, vor, neuer Zweig verwirft Wiederholen', () => {
    let d = doc();
    expect([canUndo(d), canRedo(d)]).toEqual([false, false]);
    d = pushStep(d, { label: 'Ausschneiden', path: nextStepPath(d) });
    d = pushStep(d, { label: 'Einblenden', path: nextStepPath(d) });
    expect(d.history.map((h) => h.path)).toEqual(['Bearbeitung/original.wav', 'Bearbeitung/schritt-2.wav', 'Bearbeitung/schritt-3.wav']);
    expect(d.current).toBe('Bearbeitung/schritt-3.wav');
    expect(undoLabel(d)).toBe('Einblenden');
    d = undoStep(d);
    expect([d.current, canUndo(d), canRedo(d)]).toEqual(['Bearbeitung/schritt-2.wav', true, true]);
    d = undoStep(undoStep(undoStep(d)));
    expect(d.current).toBe('Bearbeitung/original.wav');
    d = redoStep(d);
    expect(d.current).toBe('Bearbeitung/schritt-2.wav');
    // Neuer Schritt nach Rückgängig: der Wiederholen-Zweig entfällt; die Nummer wird nicht erneut vergeben
    const next = nextStepPath(d);
    expect(next).toBe('Bearbeitung/schritt-4.wav');
    d = pushStep(d, { label: 'Normalisieren', path: next });
    expect(d.history.map((h) => h.label)).toEqual(['Original', 'Ausschneiden', 'Normalisieren']);
    expect(canRedo(d)).toBe(false);
  });

  it('Verlauf hält höchstens 20 Schritte; der älteste fällt weg', () => {
    let d = doc();
    for (let i = 0; i < 25; i++) d = pushStep(d, { label: `S${i}`, path: nextStepPath(d) });
    expect(d.history).toHaveLength(TON_HISTORY_MAX);
    expect(d.history[0].label).toBe('S5');
    expect(d.history.at(-1)?.path).toBe(d.current);
    expect(sanitizeTonDoc(d)?.history).toHaveLength(TON_HISTORY_MAX);
  });

  it('Marken bleiben sortiert; entfernen und Projektliste', () => {
    let d = addMarker(addMarker(doc(), 5), 2);
    expect(d.markers.map((m) => m.t)).toEqual([2, 5]);
    d = removeMarker(d, 0);
    expect(d.markers).toEqual([{ t: 5, name: 'Marke 1' }]);
    const p = newTonProject('Podcast', 1000, 'p-1');
    expect(appOf(p)).toBe('ton');
    expect(freeProjectsOf([p, { id: 'x', name: 'y', app: 'unbekannt' }])).toEqual([p]);
  });

  it('Kürzel nach Audition: Leertaste, ⌘X/C/V, Entf, M, =/−, ⌘0', () => {
    const k = (key: string, o: Partial<KeyboardEvent> = {}) => matchTonKey({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o })?.command;
    expect(k(' ')).toBe('play');
    expect([k('x', { metaKey: true }), k('c', { metaKey: true }), k('v', { metaKey: true })]).toEqual(['cut', 'copy', 'paste']);
    expect([k('Delete'), k('Backspace'), k('m'), k('-'), k('0', { metaKey: true })]).toEqual(['remove', 'remove', 'marker', 'zoomOut', 'zoomFull']);
    expect([k('=', { shiftKey: true }), k('+')]).toEqual(['zoomIn', 'zoomIn']);
    expect(k('z', { metaKey: true, shiftKey: true })).toBe('redo');
    expect(k('x')).toBeUndefined();
    expect(k('x', { ctrlKey: true })).toBeUndefined();
    expect(new Set(TON_KEYMAP.map((b) => b.command)).size).toBe(TON_KEYMAP.length);
  });
});

describe('Ton: WAV', () => {
  it('Float32 und PCM 24 Bit überstehen Schreiben und Lesen', () => {
    const p: Pcm = { sampleRate: 44100, channels: [Float32Array.from([0, 0.5, -0.5, 1]), Float32Array.from([0.25, -0.25, 0, -1])] };
    const f = parseWav(encodeWav(p))!;
    expect(f.sampleRate).toBe(44100);
    expect(Array.from(f.channels[0])).toEqual([0, 0.5, -0.5, 1]);
    const q = parseWav(encodeWav(p, 'pcm24'))!;
    Array.from(q.channels[1]).forEach((v, i) => expect(v).toBeCloseTo(p.channels[1][i], 5));
    expect([frames(f), seconds(f)]).toEqual([4, 4 / 44100]);
    expect(parseWav(new Uint8Array(10))).toBeNull();
    expect(parseWav(new TextEncoder().encode('x'.repeat(100)))).toBeNull();
  });
});

describe('Ton: PCM-Bearbeitung', () => {
  it('Ausschneiden, Einfügen, Zuschneiden und Stille ändern die Länge richtig', () => {
    const p = buf();
    expect(frames(slice(p, 0.25, 0.5))).toBe(250);
    expect(frames(remove(p, 0.25, 0.5))).toBe(750);
    expect(frames(crop(p, 0.1, 0.3))).toBe(200);
    const ins = insert(p, 0.5, silence(p, 0.2));
    expect(frames(ins)).toBe(1200);
    expect(ins.channels[0][500]).toBe(0);
    expect(ins.channels[0][699]).toBe(0);
    expect(ins.channels[0][700]).toBe(0.5);
    // Schnipsel mit weniger Kanälen füllt die fehlenden mit dem letzten auf
    const mono: Pcm = { sampleRate: SR, channels: [new Float32Array(10).fill(0.1)] };
    expect(insert(p, 0, mono).channels[1][5]).toBeCloseTo(0.1);
    const ow = overwrite(p, 0.5, silence(p, 0.1));
    expect([frames(ow), ow.channels[0][550], ow.channels[0][600]]).toEqual([1000, 0, 0.5]);
    expect(frames(remove(p, 2, 3))).toBe(1000);
  });

  it('Verstärken in dB auf Auswahl oder alles', () => {
    const p = buf();
    expect(gain(p, 6.0206).channels[0][0]).toBeCloseTo(1, 3);
    const part = gain(p, -6.0206, 0.5, 1);
    expect([part.channels[0][0], part.channels[0][499]]).toEqual([0.5, 0.5]);
    expect(part.channels[0][600]).toBeCloseTo(0.25, 3);
    expect(p.channels[0][600]).toBe(0.5); // Eingabe bleibt unverändert
  });

  it('Ein- und Ausblenden: Anfang und Ende, linear und logarithmisch', () => {
    const p = buf();
    const lin = fade(p, 'in', 'linear', 0, 1);
    expect(lin.channels[0][0]).toBe(0);
    expect(lin.channels[0][500]).toBeCloseTo(0.25, 2);
    expect(lin.channels[0][999]).toBeCloseTo(0.5, 5);
    const out = fade(p, 'out', 'linear', 0.5, 1);
    expect(out.channels[0][499]).toBe(0.5);
    expect(out.channels[0][999]).toBeCloseTo(0, 5);
    const log = fade(p, 'in', 'log', 0, 1);
    expect(log.channels[0][0]).toBeCloseTo(0, 5);
    expect(log.channels[0][500]).toBeLessThan(lin.channels[0][500]); // logarithmisch bleibt länger leise
    expect(log.channels[0][999]).toBeCloseTo(0.5, 5);
    expect([curve('linear', 0.3), curve('log', 0), curve('log', 1)]).toEqual([0.3, 0, 1]);
  });

  it('Normalisieren: Spitze genau −1 dBFS, Auswahl begrenzt, Stille bleibt', () => {
    const p = buf(SR, 0.25);
    const n = normalize(p, -1);
    expect(toDb(peak(n))).toBeCloseTo(-1, 5);
    expect(n.channels[1][0]).toBeCloseTo(-(10 ** (-1 / 20)), 5);
    const sel = normalize(p, -1, 0, 0.5);
    expect(sel.channels[0][100]).toBeCloseTo(10 ** (-1 / 20), 5);
    expect(sel.channels[0][700]).toBe(0.25);
    const quiet = buf(100, 0);
    expect(normalize(quiet, -1)).toBe(quiet);
    expect(toDb(0)).toBe(-Infinity);
  });

  it('Spitzen-Pyramide: Min/Max je Pixel stimmen mit den Rohdaten überein', () => {
    const n = 64 * 100;
    const ch = new Float32Array(n);
    ch[64 * 10 + 3] = 0.9;
    ch[64 * 50] = -0.7;
    const levels = buildPeaks({ sampleRate: 6400, channels: [ch] });
    expect(levels[0].block).toBe(64);
    expect(levels.length).toBeGreaterThan(2);
    const v = peaksForView(levels, 6400, 0, 1, 100); // 1 Pixel = 64 Abtastwerte
    expect(v.max[10]).toBeCloseTo(0.9);
    expect(v.min[50]).toBeCloseTo(-0.7);
    expect(v.max[11]).toBe(0);
    const coarse = peaksForView(levels, 6400, 0, 1, 4); // grober: Spitzen bleiben erhalten
    expect(Math.max(...coarse.max)).toBeCloseTo(0.9);
    expect(Math.min(...coarse.min)).toBeCloseTo(-0.7);
  });
});

const allow = JSON.parse(readFileSync('src-tauri/ffmpeg-options.json', 'utf8')) as { flags: string[]; valueOptions: string[]; filters: string[] };
/** Jede Option und jeder Filter eines Argumentfeldes muss in der gemeinsamen Positivliste stehen (wie `validate_ffmpeg_args`). */
function checkAllowed(args: string[]) {
  for (let i = 0; i < args.length - 1; i++) {
    const a = args[i];
    if (!a.startsWith('-')) continue;
    if (allow.flags.includes(a)) continue;
    expect(allow.valueOptions, a).toContain(a.slice(1).split(':')[0]);
    if (a === '-af') for (const name of args[i + 1].split(',').map((s) => s.split('=')[0])) expect(allow.filters, name).toContain(name);
    i++;
  }
  expect(args.at(-1)).toMatch(/^\/p\/.+\.(wav|m4a)$/);
}

describe('Ton: ffmpeg-Argumente je Effekt', () => {
  const measure = { integratedLufs: -20.5, truePeakDbtp: -3.2 };
  const cases: [string, EffectSpec, RegExp][] = [
    ['eq', { kind: 'eq', lowCut: 80, highCut: 12000, bands: [{ freq: 120, gain: 0, q: 1 }, { freq: 1000, gain: 3, q: 1.5 }, { freq: 6000, gain: -2.5, q: 1 }] }, /^highpass=f=80,lowpass=f=12000,equalizer=f=1000:t=q:w=1\.5:g=3,equalizer=f=6000:t=q:w=1:g=-2\.5$/],
    ['kompressor', { kind: 'compressor', thresholdDb: -20, ratio: 4, attackMs: 10, releaseMs: 200, makeupDb: 6 }, /^acompressor=threshold=0\.1:ratio=4:attack=10:release=200:makeup=1\.995$/],
    ['rauschminderung', { kind: 'denoise', strength: 50 }, /^afftdn=nr=16:nf=-50$/],
    ['deesser', { kind: 'deesser', intensity: 0.6, frequency: 0.4 }, /^deesser=i=0\.6:m=0\.5:f=0\.4:s=o$/],
    ['hall', { kind: 'reverb', preset: 'kirche' }, /^aecho=0\.8:0\.9:500\|900\|1400:0\.45\|0\.35\|0\.25$/],
    ['lautheit online', { kind: 'loudness', target: 'online' }, /^loudnorm=I=-14:TP=-1:LRA=11:measured_I=-20\.5:measured_TP=-3\.2:measured_LRA=7:measured_thresh=-30\.5:offset=0:linear=true$/],
    ['lautheit rundfunk', { kind: 'loudness', target: 'broadcast' }, /^loudnorm=I=-23:TP=-1:/],
  ];
  it.each(cases)('%s: Filterkette und Positivliste', (_n, spec, re) => {
    const f = effectFilter(spec, measure);
    expect(f).toMatch(re);
    const args = filterArgs('/p/in.wav', '/p/out.wav', f, 48000);
    checkAllowed(args);
    expect(args).toContain('pcm_f32le');
    expect(args.slice(args.indexOf('-ar'), args.indexOf('-ar') + 2)).toEqual(['-ar', '48000']);
  });

  it('Standardwerte jedes Effekts ergeben eine zulässige Kette; unsinnige Werte werden begrenzt', () => {
    for (const k of ['eq', 'compressor', 'denoise', 'deesser', 'reverb', 'loudness'] as EffectKind[]) {
      const f = effectFilter(defaultEffect(k), measure);
      checkAllowed(filterArgs('/p/a.wav', '/p/b.wav', f, 44100));
    }
    expect(effectFilter({ kind: 'compressor', thresholdDb: -999, ratio: 500, attackMs: -1, releaseMs: 1e9, makeupDb: 99 })).toBe('acompressor=threshold=0.001:ratio=20:attack=0.01:release=9000:makeup=63.096');
    expect(effectFilter({ kind: 'eq', lowCut: null, highCut: null, bands: defaultEffect('eq').kind === 'eq' ? (defaultEffect('eq') as Extract<EffectSpec, { kind: 'eq' }>).bands : ([] as never) })).toBe('anull');
    expect(effectFilter({ kind: 'denoise', strength: NaN })).toBe('afftdn=nr=6:nf=-50');
    expect(() => effectFilter({ kind: 'loudness', target: 'online' })).toThrow();
  });

  it('Bereich, Vorschau, Extraktion und Export', () => {
    const r = rangeArgs('/p/a.wav', '/p/_bereich.wav', 48000, { start: 1.5, end: 4 });
    expect(r.slice(r.indexOf('-ss'), r.indexOf('-ss') + 4)).toEqual(['-ss', '1.5', '-t', '2.5']);
    checkAllowed(r);
    expect(previewRange({ start: 10, end: 40 }, 60)).toEqual({ start: 10, end: 15 });
    expect(previewRange({ start: 10, end: 12 }, 60)).toEqual({ start: 10, end: 12 });
    expect(previewRange(undefined, 3)).toEqual({ start: 0, end: 3 });
    checkAllowed(extractArgs('/v/clip.mov', '/p/original.wav'));
    const wav = exportArgs('/p/a.wav', '/p/Export/a.wav', 'wav24');
    const m4a = exportArgs('/p/a.wav', '/p/Export/a.m4a', 'm4a');
    expect(wav).toContain('pcm_s24le');
    expect(m4a.join(' ')).toContain('-c:a aac -b:a 256k');
    checkAllowed(wav);
    checkAllowed(m4a);
  });
});
