import { describe, expect, it } from 'vitest';
import { addTransition, insertEdit, setTransitionDuration, setTransitionStyle } from '../../src/domain/timeline/ops';
import { resolveFrame } from '../../src/domain/timeline/resolve';
import { newSequence } from '../../src/domain/timeline/sequence';
import { transitionOverhangs } from '../../src/domain/timeline/transitions';
import {
  MASK_STYLES, STYLE_LABEL, VIDEO_STYLES, maskFfExpr, maskValue, progressAt, styleOf, transitionWindows, type MaskStyle,
} from '../../src/domain/timeline/transitionStyles';
import type { MediaItem, Sequence } from '../../src/domain/timeline/types';
import { evalFfExpr } from './ffexpr';

const media = (id: string): MediaItem => ({
  kind: 'video', durationSec: 10, width: 1920, height: 1080, fps: 25, hasAudio: false, hdr: false, videoCodec: 'h264', audioCodec: null,
  rotation: 0, id, name: id, path: `/p/${id}.mov`, proxyPath: null, shotSize: null,
});
const A = media('a');
const B = media('b');
let n = 0;
const idGen = () => `i${++n}`;

/** A 0–50, B 50–100 (je 2 s aus der Mitte der Quelle), Überblendung 20 Bilder. */
function seqWith(style?: Parameters<typeof addTransition>[6]): Sequence {
  n = 0;
  let s = newSequence({ width: 1920, height: 1080, fps: 25, name: 'x' }, idGen);
  s = insertEdit(s, A, 2, 4, 0, { video: 'V1' }, 'overwrite', { idGen });
  s = insertEdit(s, B, 2, 4, 50, { video: 'V1' }, 'overwrite', { idGen });
  const [l, r] = s.clips.filter((c) => c.trackId === 'V1').sort((x, y) => x.start - y.start);
  return addTransition(s, [A, B], l.id, r.id, 20, { idGen }, style).seq;
}

describe('Stile', () => {
  it('Namen, Standard und unbekannte Werte', () => {
    expect(VIDEO_STYLES).toHaveLength(12);
    for (const s of VIDEO_STYLES) expect(STYLE_LABEL[s].length).toBeGreaterThan(3);
    expect(styleOf({})).toBe('dissolve');
    expect(styleOf({ style: 'wipeLeft' })).toBe('wipeLeft');
    expect(styleOf({ style: 'gibtsnicht' as never })).toBe('dissolve');
  });

  it('Die Kreuzblende bleibt ohne Feld (ältere Projekte unverändert), andere Stile setzen es', () => {
    const plain = seqWith();
    expect(plain.transitions[0]).not.toHaveProperty('style');
    expect(seqWith('dissolve').transitions[0]).not.toHaveProperty('style');
    expect(JSON.stringify(seqWith('dissolve'))).toBe(JSON.stringify(plain));
    expect(seqWith('wipeLeft').transitions[0].style).toBe('wipeLeft');
  });

  it('Stil ersetzen, Dauer ändern behält den Stil, zurück auf Kreuzblende entfernt das Feld', () => {
    const s = seqWith('circleOpen');
    const t = s.transitions[0];
    expect(setTransitionDuration(s, [A, B], t.id, 10).transitions[0].style).toBe('circleOpen');
    const w = setTransitionStyle(s, t.id, 'noise');
    expect(w.transitions[0].style).toBe('noise');
    expect(w.transitions[0].id).toBe(t.id);
    expect(setTransitionStyle(w, t.id, 'dissolve').transitions[0]).not.toHaveProperty('style');
    expect(setTransitionStyle(s, t.id, 'circleOpen')).toBe(s);
    // Erneutes Anwenden am gleichen Schnitt ersetzt statt zu verdoppeln.
    const [l, r] = s.clips.filter((c) => c.trackId === 'V1').sort((x, y) => x.start - y.start);
    const again = addTransition(s, [A, B], l.id, r.id, 20, { idGen }, 'pushLeft').seq;
    expect(again.transitions).toHaveLength(1);
    expect(again.transitions[0].style).toBe('pushLeft');
  });

  it('Ton-Blenden bekommen nie einen Stil', () => {
    let s = newSequence({ width: 1920, height: 1080, fps: 25, name: 'x' }, idGen);
    s = insertEdit(s, { ...A, hasAudio: true }, 2, 4, 0, { audio: 'A1' }, 'overwrite', { idGen });
    s = insertEdit(s, { ...B, hasAudio: true }, 2, 4, 50, { audio: 'A1' }, 'overwrite', { idGen });
    const [l, r] = s.clips.filter((c) => c.trackId === 'A1').sort((x, y) => x.start - y.start);
    const t = addTransition(s, [{ ...A, hasAudio: true }, { ...B, hasAudio: true }], l.id, r.id, 10, { idGen }, 'wipeLeft').seq.transitions[0];
    expect(t.kind).toBe('audioFade');
    expect(t).not.toHaveProperty('style');
  });
});

describe('Fenster und Fortschritt', () => {
  it('Fenster liegt mittig auf dem Schnitt (40–60), Fortschritt linear', () => {
    const s = seqWith('wipeLeft');
    const ext = transitionOverhangs(s, 'dissolve', new Map([[A.id, A], [B.id, B]]));
    const w = transitionWindows(s, ext);
    const [l, r] = s.clips.filter((c) => c.trackId === 'V1').sort((x, y) => x.start - y.start);
    expect(w.get(r.id)?.in).toEqual({ style: 'wipeLeft', from: 40, d: 20 });
    expect(w.get(l.id)?.out).toEqual({ style: 'wipeLeft', from: 40, d: 20 });
    expect(progressAt(w.get(r.id)!.in!, 40)).toBe(0);
    expect(progressAt(w.get(r.id)!.in!, 50)).toBe(0.5);
    expect(progressAt(w.get(r.id)!.in!, 70)).toBe(1);
    expect(transitionWindows(seqWith(), ext).size).toBe(0);
  });
});

describe('Vorschau-Daten (resolveFrame)', () => {
  const layerOf = (s: Sequence, f: number, id: string) => resolveFrame(s, [A, B], f).layers.find((l) => l.mediaId === id)!;
  it('Kreuzblende: wie bisher, keine Zusatzdaten', () => {
    const s = seqWith();
    expect(layerOf(s, 50, 'b')).toMatchObject({ alpha: 0.5, fx: null, motion: null });
  });
  it('Wischen: rechts voll deckend mit Maske p, links unverändert', () => {
    const s = seqWith('wipeLeft');
    expect(layerOf(s, 50, 'b')).toMatchObject({ alpha: 1, fx: { kind: 'mask', style: 'wipeLeft', p: 0.5 } });
    expect(layerOf(s, 50, 'a')).toMatchObject({ alpha: 1, fx: null });
    expect(layerOf(s, 60, 'b').fx).toBeNull();
  });
  it('Blende über Schwarz: links dunkelt bis zur Mitte ab, rechts erscheint erst ab der Mitte aus Schwarz', () => {
    const s = seqWith('dipBlack');
    expect(layerOf(s, 45, 'a').fx).toEqual({ kind: 'dip', color: 0, amount: 0.5 });
    expect(layerOf(s, 45, 'b').alpha).toBe(0);
    expect(layerOf(s, 50, 'a').fx).toEqual({ kind: 'dip', color: 0, amount: 1 });
    expect(layerOf(s, 50, 'b')).toMatchObject({ alpha: 1, fx: { kind: 'dip', amount: 1 } });
    expect(layerOf(s, 55, 'b').fx).toEqual({ kind: 'dip', color: 0, amount: 0.5 });
    expect((layerOf(seqWith('dipWhite'), 50, 'a').fx as { color: number }).color).toBe(1);
  });
  it('Schieben: Versatz in Pixeln der Sequenz, beide Clips', () => {
    const s = seqWith('pushLeft');
    expect(layerOf(s, 50, 'a').motion).toMatchObject({ posX: -960 });
    expect(layerOf(s, 50, 'b').motion).toMatchObject({ posX: 960 });
    expect(layerOf(s, 45, 'b').motion?.posX).toBe(1440);
    expect(layerOf(seqWith('pushRight'), 50, 'a').motion?.posX).toBe(960);
    expect(layerOf(s, 61, 'b').motion).toBeNull();
  });
});

/** Referenz gegen den ffmpeg-Ausdruck: gleiche Pixel, gleicher Fortschritt (Auswerter für `geq`). */
describe('Maske: ffmpeg-Ausdruck = Referenz = GLSL-Formel', () => {
  const W = 192;
  const H = 108;
  for (const style of MASK_STYLES) {
    it(style, () => {
      const win = { style, from: 40, d: 20 };
      let checked = 0;
      for (const N of [0, 3, 10, 17, 19]) {
        const expr = maskFfExpr(style as MaskStyle, win, 40, W, H);
        const p = progressAt(win, 40 + N);
        for (let y = 0; y < H; y += 7) {
          for (let x = 0; x < W; x += 5) {
            const want = maskValue(style as MaskStyle, p, (x + 0.5) / W, (y + 0.5) / H, W / H) * 255;
            const got = evalFfExpr(expr, { X: x, Y: y, N });
            expect(got, `${style} N=${N} (${x},${y})`).toBe(want);
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(500);
    });
  }
  it('Ränder: p = 0 zeigt nichts, p = 1 alles', () => {
    for (const style of MASK_STYLES) {
      for (let i = 0; i < 40; i++) {
        const [u, v] = [((i * 37) % 97 + 0.5) / 97, ((i * 53) % 89 + 0.5) / 89];
        expect(maskValue(style, 0, u, v, 16 / 9), style).toBe(0);
        expect(maskValue(style, 1, u, v, 16 / 9), style).toBe(1);
      }
    }
  });
  it('Fortschritt im Ausdruck folgt der Bildnummer mit Bruchteil-Versatz', () => {
    // Start des Streams bei Bild 45, Fenster ab 44,5: p = (N + 0,5)/10.
    const expr = maskFfExpr('wipeRight', { style: 'wipeRight', from: 44.5, d: 10 }, 45, 100, 100);
    expect(evalFfExpr(expr, { X: 49, Y: 0, N: 0 })).toBe(255 * maskValue('wipeRight', 0.05, 0.495, 0.5, 1));
  });
});
