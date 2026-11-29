import { describe, expect, it } from 'vitest';
import { projectFacts } from '../../src/domain/timeline/facts';
import { paramAt, valueAt } from '../../src/domain/timeline/keyframes';
import {
  deleteKeys, insertEdit, liftDelete, moveClips, moveParamKeys, razor, rippleDelete, roll, setKeysEase, setParamKeys, setParamValue,
  setStaticParam, startAnimation, stopAnimation, toggleKeyAt, trim,
} from '../../src/domain/timeline/ops';
import { newSequence, withFormat } from '../../src/domain/timeline/sequence';
import type { Clip, Ease, Keyframe, MediaItem, Sequence } from '../../src/domain/timeline/types';

const k = (t: number, v: number, ease: Ease = 'linear'): Keyframe => ({ t, v, ease });
const counter = () => {
  let n = 0;
  return () => `id${++n}`;
};
const mkMedia = (id: string, over: Partial<MediaItem> = {}): MediaItem => ({
  kind: 'video', durationSec: 20, width: 1920, height: 1080, fps: 25, hasAudio: true, hdr: false,
  videoCodec: 'h264', audioCodec: 'aac', rotation: 0, id, name: id, path: `/${id}.mov`, proxyPath: null, shotSize: null, ...over,
});
const mkClip = (id: string, trackId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, trackId, kind: 'media', mediaId: 'm', start, duration, sourceIn: 2, linkId: null, gainDb: 0,
  fadeIn: 0, fadeOut: 0, color: null, title: null, ...over,
});
const base = (clips: Clip[]): Sequence => ({ ...newSequence({ width: 1920, height: 1080, fps: 25, name: 't' }, () => 's'), clips });
const M = [mkMedia('m')];
const byId = (s: Sequence, id: string) => s.clips.find((c) => c.id === id)!;
const on = (s: Sequence, t: string) => s.clips.filter((c) => c.trackId === t).sort((a, b) => a.start - b.start);
/** Sichtbarer Wert bei Sequenzbild `f` über alle Clips der Spur. */
const visible = (s: Sequence, track: string, f: number) => {
  const c = on(s, track).find((x) => x.start <= f && f < x.start + x.duration)!;
  return paramAt(c, 'scale', f - c.start);
};

// Lineare Abschnitte: Schneiden lässt die sichtbare Animation exakt gleich.
const zoom = (ease: Ease = 'linear'): Sequence => base([mkClip('a', 'V1', 10, 100, { keyframes: { scale: [k(0, 100, ease), k(50, 150, ease), k(100, 200)] } }), mkClip('b', 'V1', 110, 50)]);

describe('Timeline-Operationen halten Keyframes stimmig', () => {
  it('Trimmen am Anfang verschiebt die Keyframes, die Animation bleibt an der Quelle', () => {
    const s = zoom();
    const t = trim(s, M, 'a', 'in', 20);
    const a = byId(t, 'a');
    expect(a.keyframes!.scale!.map((x) => x.t)).toEqual([0, 30, 80]);
    for (const f of [30, 45, 60, 90, 109]) expect(visible(t, 'V1', f)).toBeCloseTo(visible(s, 'V1', f), 9);
    // Eine angeschnittene Ease-Kurve lässt sich mit den vier Kurvenformen nur annähern (hier unter 2 % des Hubs).
    const eased = zoom('easeInOut');
    const te = trim(eased, M, 'a', 'in', 20);
    for (let f = 30; f < 110; f++) expect(Math.abs(visible(te, 'V1', f) - visible(eased, 'V1', f))).toBeLessThan(2);
    // Anfang früher: alles rückt nach hinten
    const e = trim(s, M, 'a', 'in', -10);
    expect(byId(e, 'a').keyframes!.scale!.map((x) => x.t)).toEqual([10, 60, 110]);
  });
  it('Trimmen am Ende verwirft spätere Keyframes, der Randwert bleibt als Keyframe', () => {
    const s = trim(zoom(), M, 'a', 'out', -25);
    const ks = byId(s, 'a').keyframes!.scale!;
    expect(ks.map((x) => x.t)).toEqual([0, 50, 75]);
    expect(ks[2].v).toBeCloseTo(valueAt(zoom().clips[0].keyframes!.scale, 75, 0));
  });
  it('Rasierklinge teilt die Keyframes auf beide Hälften, mit Rand-Keyframes am Schnitt', () => {
    const s = razor(zoom(), 35, ['V1'], { idGen: counter() });
    const [l, r] = on(s, 'V1');
    expect(l.keyframes!.scale!.map((x) => x.t)).toEqual([0, 25]);
    expect(r.keyframes!.scale!.map((x) => x.t)).toEqual([0, 25, 75]);
    expect(l.keyframes!.scale![1].v).toBeCloseTo(r.keyframes!.scale![0].v);
    for (const f of [10, 20, 34, 35, 60, 100]) expect(visible(s, 'V1', f)).toBeCloseTo(visible(zoom(), 'V1', f), 9);
  });
  it('Ripple-Löschen und Verschieben lassen die Keyframes clip-relativ', () => {
    let s = base([mkClip('x', 'V1', 0, 10), ...zoom().clips]);
    s = rippleDelete(s, ['x']);
    expect(byId(s, 'a').start).toBe(0);
    expect(byId(s, 'a').keyframes).toEqual(zoom().clips[0].keyframes);
    const m = moveClips(zoom(), ['a'], 200, 0);
    expect(byId(m, 'a').keyframes).toEqual(zoom().clips[0].keyframes);
  });
  it('Rollen verschiebt rechts den Anfang (Keyframes rücken) und kürzt links das Ende', () => {
    const s = base([mkClip('l', 'V1', 0, 50, { keyframes: { opacity: [k(0, 100), k(50, 0)] } }), mkClip('r', 'V1', 50, 50, { keyframes: { opacity: [k(10, 0), k(40, 100)] } })]);
    const t = roll(s, M, 'l', 'r', -10);
    expect(byId(t, 'l').keyframes!.opacity).toEqual([k(0, 100), k(40, 20)]);
    expect(byId(t, 'r').keyframes!.opacity!.map((x) => x.t)).toEqual([20, 50]);
  });
  it('Überschreiben mitten in einen Clip: beide Reste behalten ihren Teil', () => {
    const s = insertEdit(zoom(), M[0], 0, 0.8, 40, { video: 'V1' }, 'overwrite', { idGen: counter() });
    const [l, mid, r] = on(s, 'V1');
    expect([l.duration, mid.duration]).toEqual([30, 20]);
    expect(mid.keyframes).toBeUndefined();
    expect(l.keyframes!.scale!.map((x) => x.t)).toEqual([0, 30]);
    expect(r.keyframes!.scale!.map((x) => x.t)).toEqual([0, 50]);
    for (const f of [10, 39, 60, 100]) expect(visible(s, 'V1', f)).toBeCloseTo(visible(zoom(), 'V1', f), 9);
  });
  it('Bildrate ändern rechnet die Keyframe-Zeiten um', () => {
    const f = withFormat(zoom(), { width: 1920, height: 1080, fps: 50 });
    expect(byId(f, 'a').keyframes!.scale!.map((x) => x.t)).toEqual([0, 100, 200]);
  });
  it('Keyframes und Bewegung ändern weder die Einstellungen noch die Fakten für den Chef', () => {
    const plain = base([mkClip('a', 'V1', 0, 100), mkClip('b', 'V1', 100, 50)]);
    const anim: Sequence = {
      ...plain,
      clips: plain.clips.map((c) => ({ ...c, motion: { scale: 150, posX: 100, posY: 0, rotation: 20, opacity: 50 }, keyframes: { posX: [k(0, 0), k(99, 300)] } })),
    };
    expect(projectFacts(anim, M)).toEqual(projectFacts(plain, M));
    expect(liftDelete(anim, ['a']).clips).toHaveLength(1);
  });
});

describe('Keyframe-Operationen am Clip', () => {
  const one = () => base([mkClip('a', 'V1', 0, 100, { gainDb: -6 })]);
  it('Stoppuhr ein: erster Keyframe am Abspielkopf mit dem bisherigen Wert; aus: Wert am Kopf bleibt fest', () => {
    let s = setStaticParam(one(), 'a', 'scale', 80);
    s = startAnimation(s, 'a', 'scale', 20);
    expect(byId(s, 'a').keyframes!.scale).toEqual([k(20, 80)]);
    s = setParamValue(s, 'a', 'scale', 120, { t: 60 });
    expect(paramAt(byId(s, 'a'), 'scale', 40)).toBeCloseTo(100);
    s = stopAnimation(s, 'a', 'scale', 40);
    expect(byId(s, 'a').keyframes).toBeUndefined();
    expect(paramAt(byId(s, 'a'), 'scale', 0)).toBeCloseTo(100);
    // 100 % ist der Standard: dann bleibt keine `motion` im Projekt stehen.
    expect(byId(s, 'a').motion).toBeUndefined();
  });
  it('Wert im Abschnitt setzt beide Ränder; ohne Keyframes den statischen Wert', () => {
    let s = setParamKeys(one(), 'a', 'opacity', [k(0, 100), k(50, 0), k(90, 100)]);
    s = setParamValue(s, 'a', 'opacity', 40, { section: [50, 90] });
    expect(byId(s, 'a').keyframes!.opacity!.map((x) => x.v)).toEqual([100, 40, 40]);
    const st = setParamValue(one(), 'a', 'rotation', 45, { t: 10 });
    expect(byId(st, 'a').motion).toEqual({ scale: 100, posX: 0, posY: 0, rotation: 45, opacity: 100 });
    expect(byId(setStaticParam(st, 'a', 'rotation', 0), 'a').motion).toBeUndefined();
  });
  it('Lautstärke: Keyframes addieren sich zu gainDb; aus = Gesamtpegel wird gainDb', () => {
    let s = startAnimation(one(), 'a', 'volume', 0);
    expect(byId(s, 'a').keyframes!.volume).toEqual([k(0, 0)]);
    s = setParamValue(s, 'a', 'volume', -12, { t: 50 });
    s = stopAnimation(s, 'a', 'volume', 50);
    expect(byId(s, 'a').gainDb).toBe(-18);
    expect(byId(setParamValue(one(), 'a', 'volume', 3, { t: 0 }), 'a').gainDb).toBe(-3);
  });
  it('Navigator ◆, Löschen, Verschieben und Interpolation – jeweils ein neuer Stand', () => {
    let s = setParamKeys(one(), 'a', 'posX', [k(0, 0), k(50, 100)]);
    s = toggleKeyAt(s, 'a', 'posX', 25);
    expect(byId(s, 'a').keyframes!.posX).toEqual([k(0, 0), k(25, 50), k(50, 100)]);
    s = toggleKeyAt(s, 'a', 'posX', 25);
    expect(byId(s, 'a').keyframes!.posX!.map((x) => x.t)).toEqual([0, 50]);
    const moved = moveParamKeys(s, 'a', 'posX', [50], 80);
    expect(moved.delta).toBe(50);
    expect(byId(moved.seq, 'a').keyframes!.posX!.map((x) => x.t)).toEqual([0, 100]);
    s = setKeysEase(s, 'a', [{ param: 'posX', t: 0 }, { param: 'posX', t: 50 }], 'easeInOut');
    expect(byId(s, 'a').keyframes!.posX!.every((x) => x.ease === 'easeInOut')).toBe(true);
    expect(setKeysEase(s, 'a', [{ param: 'posX', t: 0 }], 'easeInOut')).toBe(s);
    const d = deleteKeys(s, 'a', [{ param: 'posX', t: 0 }, { param: 'posX', t: 50 }]);
    expect(byId(d, 'a').keyframes).toBeUndefined();
    expect(paramAt(byId(d, 'a'), 'posX', 70)).toBe(0);
  });
  it('gesperrte Spur bleibt unverändert', () => {
    const s = { ...one(), tracks: one().tracks.map((t) => (t.id === 'V1' ? { ...t, locked: true } : t)) };
    expect(setParamValue(s, 'a', 'scale', 50, { t: 0 })).toBe(s);
    expect(startAnimation(s, 'a', 'scale', 0)).toBe(s);
  });
  it('Keyframes werden auf den Clip begrenzt, sortiert und eindeutig', () => {
    const s = setParamKeys(one(), 'a', 'scale', [k(150, 1), k(-4, 2), k(10, 3), k(10.2, 4)]);
    expect(byId(s, 'a').keyframes!.scale).toEqual([k(0, 2), k(10, 4), k(100, 1)]);
  });
});
