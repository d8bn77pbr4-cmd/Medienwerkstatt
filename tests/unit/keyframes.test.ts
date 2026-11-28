import { describe, expect, it } from 'vitest';
import { rng } from '../../src/domain/rng';
import {
  EASES, cropKeyframes, cropKeys, curveCoeffs, hasColorAnimation, hasGeometry, keyTimes, lutColorOf, moveKey, moveKeys,
  paramAt, removeKey, rescaleKeyframes, sectionAt, setEase, setKey, setSection, toFfmpegExpr, valueAt,
} from '../../src/domain/timeline/keyframes';
import { sanitizeClip, sanitizeProject } from '../../src/domain/timeline/schema';
import type { Clip, Ease, Keyframe, Project } from '../../src/domain/timeline/types';
import { evalFfExpr } from './ffexpr';

const k = (t: number, v: number, ease: Ease = 'linear'): Keyframe => ({ t, v, ease });

describe('valueAt', () => {
  it('ohne Keyframes der Ersatzwert, vor dem ersten und nach dem letzten dessen Wert', () => {
    expect(valueAt(undefined, 5, 42)).toBe(42);
    expect(valueAt([], 5, 42)).toBe(42);
    expect(valueAt([k(10, 7)], 0, 42)).toBe(7);
    expect(valueAt([k(10, 7)], 99, 42)).toBe(7);
    const two = [k(10, 100), k(20, 200)];
    expect(valueAt(two, 0, 0)).toBe(100);
    expect(valueAt(two, 10, 0)).toBe(100);
    expect(valueAt(two, 20, 0)).toBe(200);
    expect(valueAt(two, 50, 0)).toBe(200);
  });
  it('linear, Halten und die Ease-Kurven in der Mitte', () => {
    const at = (a: Ease, b: Ease, t = 15) => valueAt([k(10, 0, a), k(20, 1, b)], t, 0);
    expect(at('linear', 'linear')).toBeCloseTo(0.5);
    expect(at('linear', 'linear', 12)).toBeCloseTo(0.2);
    expect(at('hold', 'linear')).toBe(0);
    expect(at('hold', 'linear', 19.99)).toBe(0);
    expect(at('easeInOut', 'easeInOut')).toBeCloseTo(0.5);
    expect(at('easeInOut', 'easeInOut', 12)).toBeCloseTo(3 * 0.04 - 2 * 0.008); // smoothstep(0,2)
    expect(at('easeOut', 'linear')).toBeCloseTo(2 * 0.25 - 0.125);
    expect(at('linear', 'easeIn')).toBeCloseTo(0.5 + 0.25 - 0.125);
    // Ease In am Start-Keyframe wirkt nur auf dessen eingehende Seite, nicht auf diesen Abschnitt.
    expect(at('easeIn', 'linear')).toBeCloseTo(0.5);
    expect(at('linear', 'easeOut')).toBeCloseTo(0.5);
  });
  it('mehrere Abschnitte, gebrochene Zeiten, Werte rückwärts', () => {
    const ks = [k(0, 100), k(10, 150, 'hold'), k(20, 150), k(30, 50)];
    expect(valueAt(ks, 5, 0)).toBeCloseTo(125);
    expect(valueAt(ks, 15, 0)).toBe(150);
    expect(valueAt(ks, 25, 0)).toBeCloseTo(100);
    expect(valueAt(ks, 25.5, 0)).toBeCloseTo(95);
  });
  it('Ease = kubische Bézier-Kurve mit Zeitgriffen bei ⅓/⅔ (AE „Easy Ease“, Einfluss 33⅓ %, Geschwindigkeit 0)', () => {
    for (const a of EASES.filter((e) => e !== 'hold')) {
      for (const b of EASES) {
        const y1 = a === 'easeOut' || a === 'easeInOut' ? 0 : 1 / 3;
        const y2 = b === 'easeIn' || b === 'easeInOut' ? 1 : 2 / 3;
        const [p, q, r] = curveCoeffs(a, b);
        for (let s = 0; s <= 1; s += 0.05) {
          // x(u) = 3(1−u)²u·⅓ + 3(1−u)u²·⅔ + u³ = u  ⇒  u = s
          const x = 3 * (1 - s) ** 2 * s * (1 / 3) + 3 * (1 - s) * s * s * (2 / 3) + s ** 3;
          expect(x).toBeCloseTo(s, 12);
          const bez = 3 * (1 - s) ** 2 * s * y1 + 3 * (1 - s) * s * s * y2 + s ** 3;
          expect(s * (p + s * (q + s * r))).toBeCloseTo(bez, 12);
          expect(valueAt([k(0, 0, a), k(100, 1, b)], s * 100, 0)).toBeCloseTo(bez, 9);
        }
      }
    }
  });
});

describe('Keyframes bearbeiten', () => {
  it('setKey fügt sortiert ein und aktualisiert vorhandene (Interpolation bleibt)', () => {
    let ks = setKey(undefined, 20, 2);
    ks = setKey(ks, 5, 1);
    ks = setKey(ks, 12.4, 3, 'hold');
    expect(ks.map((x) => x.t)).toEqual([5, 12, 20]);
    ks = setKey(ks, 12, 9);
    expect(ks[1]).toEqual(k(12, 9, 'hold'));
    expect(setKey(ks, -3, 0)[0].t).toBe(0);
  });
  it('removeKey, sectionAt und setSection (beide Ränder)', () => {
    const ks = [k(0, 1), k(10, 2), k(20, 3)];
    expect(removeKey(ks, 10).map((x) => x.t)).toEqual([0, 20]);
    expect(sectionAt(ks, 5)).toEqual([ks[0], ks[1]]);
    expect(sectionAt(ks, 10)).toEqual([ks[1], ks[2]]);
    expect(sectionAt(ks, 20)).toBeNull();
    expect(sectionAt(ks, -1)).toBeNull();
    expect(sectionAt([k(3, 1)], 3)).toBeNull();
    const s = setSection(ks, 10, 20, 7);
    expect(s.map((x) => x.v)).toEqual([1, 7, 7]);
    expect(valueAt(s, 15, 0)).toBe(7);
  });
  it('moveKey klemmt auf 0 … Dauer und zwischen die Nachbarn', () => {
    const ks = [k(0, 1), k(10, 2), k(20, 3)];
    expect(moveKey(ks, 10, 15, 30).t).toBe(15);
    expect(moveKey(ks, 10, 25, 30).t).toBe(19);
    expect(moveKey(ks, 10, -5, 30).t).toBe(1);
    expect(moveKey(ks, 20, 99, 30).t).toBe(30);
    expect(moveKey(ks, 0, -9, 30).t).toBe(0);
    expect(moveKey(ks, 7, 9, 30).kfs).toEqual(ks);
  });
  it('moveKeys verschiebt als Block, ohne Nachbarn zu erreichen', () => {
    const ks = [k(0, 1), k(10, 2), k(12, 3), k(30, 4)];
    const r = moveKeys(ks, [10, 12], 100, 40);
    expect(r.delta).toBe(17);
    expect(r.kfs.map((x) => x.t)).toEqual([0, 27, 29, 30]);
    expect(moveKeys(ks, [10, 12], -100, 40).delta).toBe(-9);
    // 0 darf 10 nicht erreichen (d ≤ 9), 30 nicht über das Ende (d ≤ 10).
    expect(moveKeys(ks, [0, 30], 15, 40).delta).toBe(9);
    expect(moveKeys([k(0, 1), k(30, 2)], [0, 30], 15, 40).delta).toBe(10);
    expect(moveKeys(ks, [99], 5, 40).delta).toBe(0);
  });
  it('setEase', () => {
    const ks = [k(0, 1), k(10, 2)];
    expect(setEase(ks, [10], 'easeInOut')[1].ease).toBe('easeInOut');
    expect(setEase(ks, [10], 'linear')[1]).toBe(ks[1]);
  });
  it('cropKeys: Ausschnitt, verschoben, mit Rand-Keyframes; Halten bleibt Halten', () => {
    const ks = [k(0, 100), k(50, 150)];
    expect(cropKeys(ks, 25, 50)).toEqual([k(0, 125), k(25, 150)]);
    expect(cropKeys(ks, 0, 25)).toEqual([k(0, 100), k(25, 125)]);
    expect(cropKeys(ks, -10, 50)).toEqual([k(10, 100), k(60, 150)]);
    expect(cropKeys(ks, 60, 80)).toEqual([k(0, 150)]);
    expect(cropKeys([k(0, 1, 'hold'), k(50, 2)], 10, 50)).toEqual([k(0, 1, 'hold'), k(40, 2)]);
    expect(cropKeys([], 0, 10)).toEqual([]);
  });
  it('cropKeyframes über alle Parameter; leer → undefined', () => {
    expect(cropKeyframes(undefined, 0, 10)).toBeUndefined();
    expect(cropKeyframes({ scale: [k(0, 100), k(10, 200)], opacity: [] }, 5, 10)).toEqual({ scale: [k(0, 150), k(5, 200)] });
  });
  it('rescaleKeyframes rechnet um und hält die Zeiten eindeutig', () => {
    expect(rescaleKeyframes({ scale: [k(0, 1), k(25, 2), k(26, 3)] }, 2, 100)).toEqual({ scale: [k(0, 1), k(50, 2), k(52, 3)] });
    expect(rescaleKeyframes({ scale: [k(0, 1), k(1, 2), k(2, 3)] }, 0.4, 100)!.scale!.map((x) => x.t)).toEqual([0, 1]);
  });
});

describe('Clip-Werte', () => {
  const clip = (over: Partial<Clip>): Clip => ({
    id: 'c', trackId: 'V1', kind: 'media', mediaId: 'm', start: 0, duration: 50, sourceIn: 0, linkId: null, gainDb: 0,
    fadeIn: 0, fadeOut: 0, color: null, title: null, ...over,
  });
  it('statische Werte, animierte Werte, Geometrie und Farbe', () => {
    const c = clip({ motion: { scale: 80, posX: 0, posY: 0, rotation: 0, opacity: 100 }, keyframes: { opacity: [k(0, 100), k(10, 0)] } });
    expect(paramAt(c, 'scale', 3)).toBe(80);
    expect(paramAt(c, 'opacity', 5)).toBeCloseTo(50);
    expect(paramAt(clip({}), 'opacity', 5)).toBe(100);
    expect(hasGeometry(clip({}))).toBe(false);
    expect(hasGeometry(clip({ motion: { scale: 100, posX: 0, posY: 0, rotation: 0, opacity: 100 } }))).toBe(false);
    expect(hasGeometry(c)).toBe(true);
    expect(hasGeometry(clip({ keyframes: { volume: [k(0, 0)] } }))).toBe(false);
    expect(keyTimes(clip({ keyframes: { scale: [k(0, 1), k(9, 2)], opacity: [k(9, 1), k(3, 2)] } }))).toEqual([0, 3, 9]);
  });
  it('lutColorOf: animierte Farbparameter neutral, sonst dasselbe Objekt', () => {
    const color = { exposure: 1, contrast: 20, highlights: 5, shadows: 0, temperature: 10, tint: 0, saturation: 30 };
    const plain = clip({ color });
    expect(lutColorOf(plain)).toBe(color);
    const anim = clip({ color, keyframes: { exposure: [k(0, 0), k(10, 1)], saturation: [k(0, 0)] } });
    expect(hasColorAnimation(anim)).toBe(true);
    expect(lutColorOf(anim)).toEqual({ ...color, exposure: 0, saturation: 0 });
    expect(lutColorOf(clip({}))).toBeNull();
  });
});

describe('toFfmpegExpr = valueAt (Auswertung mit einem kleinen Ausdrucks-Rechner)', () => {
  it('ohne Keyframes eine Zahl, eine einzelne als Konstante', () => {
    expect(toFfmpegExpr(undefined, 25, 1.5)).toBe('1.5');
    expect(toFfmpegExpr([], 25, -2)).toBe('(-2)');
    expect(evalFfExpr(toFfmpegExpr([k(3, 40)], 25, 0, 0.01), { t: 99 })).toBeCloseTo(0.4);
  });
  it('enthält nur sichere Zeichen (keine Doppelpunkte, Anführungszeichen, Strichpunkte)', () => {
    const e = toFfmpegExpr([k(0, 100, 'easeOut'), k(10, -50, 'hold'), k(20, 30, 'easeInOut'), k(31, 30)], 25, 0, 0.01, { start: 12, snap: true });
    expect(e).not.toMatch(/[:;'"\\[\]]/);
    expect(e.split('(').length).toBe(e.split(')').length);
  });
  it('zufällige Keyframes, alle Interpolationen, Einheit, Versatz und Bild-Rundung', () => {
    const r = rng('keyframes#ffmpeg');
    for (let run = 0; run < 60; run++) {
      const n = 1 + Math.floor(r() * 6);
      let t = Math.floor(r() * 5);
      const ks: Keyframe[] = [];
      for (let i = 0; i < n; i++) {
        ks.push(k(t, Math.round((r() * 400 - 100) * 100) / 100, EASES[Math.floor(r() * EASES.length)]));
        t += 1 + Math.floor(r() * 30);
      }
      const fps = [25, 30, 50, 24][run % 4];
      const start = Math.floor(r() * 300);
      const unit = [1, 0.01, Math.PI / 180, 1.5][run % 4];
      const snap = run % 2 === 0;
      const expr = toFfmpegExpr(ks, fps, 0, unit, { tVar: 'T', start, snap });
      for (let f = -5; f <= t + 5; f++) {
        const local = snap ? f : f + 0.37;
        const want = valueAt(ks, local, 0) * unit;
        const tSec = (snap ? start + f + 0.0000001 : start + local) / fps;
        const got = evalFfExpr(expr, { T: tSec });
        expect(Math.abs(got - want), `${expr} @ ${local}`).toBeLessThan(1e-5 * Math.max(1, Math.abs(want)));
      }
    }
  });
});

describe('Laden: Phase-2-Felder prüfen', () => {
  const base: Clip = {
    id: 'c', trackId: 'V1', kind: 'media', mediaId: 'm', start: 0, duration: 50, sourceIn: 0, linkId: null, gainDb: 0,
    fadeIn: 0, fadeOut: 0, color: null, title: null,
  };
  it('ältere Clips und gültige Felder bleiben dasselbe Objekt', () => {
    expect(sanitizeClip(base)).toBe(base);
    const ok: Clip = { ...base, motion: { scale: 120, posX: 3, posY: -4, rotation: 10, opacity: 50 }, keyframes: { scale: [k(0, 100), k(10, 120, 'easeInOut')] } };
    expect(sanitizeClip(ok)).toBe(ok);
    const p = { version: 1, assignmentId: 'A01', media: [], sequences: [{ clips: [base, ok] }], activeSequenceId: 's', exports: [] } as unknown as Project;
    expect(sanitizeProject(p)).toBe(p);
  });
  it('Kaputtes fällt weg, Zahlen werden begrenzt, Keyframes sortiert und eindeutig', () => {
    const bad = {
      ...base,
      motion: { scale: 'gross', posX: 1e9, posY: 2, rotation: null, opacity: 50 },
      keyframes: { scale: [k(30, 100), { t: 10, v: 'x' }, k(10, 200), k(10, 210), k(99, 1)], wackel: [k(0, 1)], opacity: 'nein', posX: [{ t: 1, v: 2, ease: 'zack' }] },
    } as unknown as Clip;
    const s = sanitizeClip(bad);
    expect(s.motion).toEqual({ scale: 100, posX: 8000, posY: 2, rotation: 0, opacity: 50 });
    expect(s.keyframes).toEqual({ scale: [k(10, 210), k(30, 100), k(50, 1)], posX: [k(1, 2)] });
    expect(sanitizeClip({ ...base, motion: 5, keyframes: [] } as unknown as Clip)).toEqual(base);
  });
});
