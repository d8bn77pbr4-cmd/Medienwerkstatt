import { describe, expect, it } from 'vitest';
import {
  applyAdjustment,
  blackWhitePixel,
  brightnessContrastLut,
  curveLut,
  defaultAdjustment,
  exposureLut,
  histogram,
  hslToRgb,
  hueSaturationPixel,
  identityCurve,
  isIdentity,
  levelsLut,
  lutsFor,
  normalizeCurve,
  rgbToHsl,
  sanitizeAdjustment,
  CURVE_MAX_POINTS,
} from '../../src/domain/bild/adjust';
import type { Adjustment } from '../../src/domain/bild/types';

const px = (...v: number[]) => new Uint8ClampedArray(v);

describe('Bild: Helligkeit/Kontrast', () => {
  it('Standardwerte ändern nichts', () => {
    const l = brightnessContrastLut(0, 0);
    for (let i = 0; i < 256; i++) expect(l[i]).toBe(i);
  });
  it('Helligkeit verschiebt und begrenzt', () => {
    const l = brightnessContrastLut(51, 0);
    expect(l[100]).toBe(151);
    expect(l[250]).toBe(255);
    expect(brightnessContrastLut(-51, 0)[100]).toBe(49);
  });
  it('Kontrast −50 staucht zur Mitte, +100 ist ein Schwellwert', () => {
    const l = brightnessContrastLut(0, -50);
    expect([l[0], l[255]]).toEqual([75, 180]);
    const hard = brightnessContrastLut(0, 100);
    expect([hard[100], hard[160]]).toEqual([0, 255]);
  });
});

describe('Bild: Tonwertkorrektur', () => {
  it('Eingabebereich streckt, Gamma verschiebt die Mitten, Ausgabebereich begrenzt', () => {
    const l = levelsLut({ inBlack: 50, inWhite: 200, gamma: 1, outBlack: 0, outWhite: 255 });
    expect([l[50], l[125], l[200], l[10], l[250]]).toEqual([0, 128, 255, 0, 255]);
    expect(levelsLut({ inBlack: 0, inWhite: 255, gamma: 2, outBlack: 0, outWhite: 255 })[64]).toBe(128);
    const out = levelsLut({ inBlack: 0, inWhite: 255, gamma: 1, outBlack: 20, outWhite: 128 });
    expect([out[0], out[255]]).toEqual([20, 128]);
  });
  it('Kanäle wirken einzeln, der Master danach', () => {
    const a = defaultAdjustment('levels') as Extract<Adjustment, { type: 'levels' }>;
    const adj: Adjustment = { ...a, r: { ...a.r, outWhite: 100 }, rgb: { ...a.rgb, inWhite: 127 } };
    const out = px(255, 255, 255, 255);
    applyAdjustment(out, adj);
    // Rot: erst auf 100, dann Master mit Weißpunkt 127 → 100/127·255 ≈ 201; Grün/Blau voll.
    expect(Array.from(out)).toEqual([201, 255, 255, 255]);
  });
});

describe('Bild: Gradationskurven', () => {
  it('Gerade ist die Identität', () => {
    const l = curveLut(identityCurve());
    for (let i = 0; i < 256; i++) expect(l[i]).toBe(i);
  });
  it('geht genau durch die Stützpunkte und bleibt monoton', () => {
    const l = curveLut([{ x: 0, y: 0 }, { x: 64, y: 40 }, { x: 128, y: 200 }, { x: 255, y: 255 }]);
    expect([l[0], l[64], l[128], l[255]]).toEqual([0, 40, 200, 255]);
    for (let i = 1; i < 256; i++) expect(l[i]).toBeGreaterThanOrEqual(l[i - 1]);
  });
  it('umgekehrte Kurve invertiert', () => {
    const l = curveLut([{ x: 0, y: 255 }, { x: 255, y: 0 }]);
    expect([l[0], l[128], l[255]]).toEqual([255, 127, 0]);
  });
  it('Punkte werden sortiert, begrenzt und auf 14 gekürzt', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ x: i * 12, y: i * 12 }));
    expect(normalizeCurve(many)).toHaveLength(CURVE_MAX_POINTS);
    expect(normalizeCurve([{ x: 300, y: -5 }, { x: 10, y: 10 }, { x: 10, y: 20 }])).toEqual([{ x: 10, y: 10 }, { x: 255, y: 0 }]);
    expect(normalizeCurve([{ x: 5, y: 5 }])).toEqual(identityCurve());
  });
  it('Kanalkurven: Rot angehoben', () => {
    const adj: Adjustment = { ...(defaultAdjustment('curves') as Extract<Adjustment, { type: 'curves' }>), r: [{ x: 0, y: 0 }, { x: 128, y: 200 }, { x: 255, y: 255 }] };
    const out = px(128, 128, 128, 255);
    applyAdjustment(out, adj);
    expect(Array.from(out)).toEqual([200, 128, 128, 255]);
  });
});

describe('Bild: Belichtung', () => {
  it('+1 EV verdoppelt, Versatz hebt an, Gamma 2 hellt die Mitten auf', () => {
    expect(exposureLut(1, 0, 1)[100]).toBe(200);
    expect(exposureLut(1, 0, 1)[200]).toBe(255);
    expect(exposureLut(0, 0.1, 1)[0]).toBe(26);
    expect(exposureLut(0, 0, 2)[64]).toBe(128);
    expect(exposureLut(-1, 0, 1)[200]).toBe(100);
  });
});

describe('Bild: Farbton/Sättigung', () => {
  const base = defaultAdjustment('hueSaturation') as Extract<Adjustment, { type: 'hueSaturation' }>;
  it('Farbton +120 macht Rot zu Grün', () => {
    expect(hueSaturationPixel(255, 0, 0, { ...base, hue: 120 })).toEqual([0, 255, 0]);
    expect(hueSaturationPixel(255, 0, 0, { ...base, hue: -120 })).toEqual([0, 0, 255]);
  });
  it('Sättigung −100 → Grau, Helligkeit ±100 → Weiß/Schwarz', () => {
    expect(hueSaturationPixel(255, 0, 0, { ...base, saturation: -100 })).toEqual([128, 128, 128]);
    expect(hueSaturationPixel(200, 100, 50, { ...base, lightness: 100 })).toEqual([255, 255, 255]);
    expect(hueSaturationPixel(200, 100, 50, { ...base, lightness: -100 })).toEqual([0, 0, 0]);
  });
  it('Färben färbt Grau mit Farbton und Sättigung ein', () => {
    const [r, g, b] = hueSaturationPixel(128, 128, 128, { ...base, colorize: true, hue: 0, saturation: 100 });
    expect(r).toBe(255);
    expect(g).toBeLessThan(5);
    expect(b).toBeLessThan(5);
    expect(hueSaturationPixel(90, 90, 90, { ...base, colorize: true, hue: 120, saturation: 0 })).toEqual([90, 90, 90]);
  });
  it('HSL-Umrechnung ist umkehrbar', () => {
    for (const c of [[10, 200, 130], [255, 255, 0], [0, 0, 0], [77, 77, 77]] as const) {
      const [h, s, l] = rgbToHsl(c[0], c[1], c[2]);
      expect(hslToRgb(h, s, l)).toEqual([c[0], c[1], c[2]]);
    }
  });
});

describe('Bild: Schwarzweiß', () => {
  const bw = defaultAdjustment('blackWhite') as Extract<Adjustment, { type: 'blackWhite' }>;
  it('Standardregler wie Photoshop: Rot 40 %, Gelb 60 %, Blau 20 %', () => {
    expect(blackWhitePixel(255, 0, 0, bw)).toBe(102);
    expect(blackWhitePixel(255, 255, 0, bw)).toBe(153);
    expect(blackWhitePixel(0, 0, 255, bw)).toBe(51);
    expect(blackWhitePixel(100, 100, 100, bw)).toBe(100);
  });
  it('Regler wirken nur auf ihren Farbbereich, dazwischen wird überblendet', () => {
    expect(blackWhitePixel(255, 0, 0, { ...bw, reds: 100 })).toBe(255);
    expect(blackWhitePixel(0, 0, 255, { ...bw, reds: 100 })).toBe(51);
    // Orange (Farbton 30°) liegt zwischen Rot (40) und Gelb (60): 50 %.
    const orange = blackWhitePixel(255, 127.5, 0, bw);
    expect(orange).toBeGreaterThan(102);
    expect(orange).toBeLessThan(153);
  });
  it('Ergebnis ist grau und Alpha bleibt', () => {
    const out = px(255, 0, 0, 77);
    applyAdjustment(out, bw);
    expect(Array.from(out)).toEqual([102, 102, 102, 77]);
  });
});

describe('Bild: Korrekturen anwenden', () => {
  it('Deckkraft und Maske überblenden zwischen Original und Ergebnis', () => {
    const inv: Adjustment = { type: 'curves', rgb: [{ x: 0, y: 255 }, { x: 255, y: 0 }], r: identityCurve(), g: identityCurve(), b: identityCurve() };
    const a = px(0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255);
    applyAdjustment(a, inv, { opacity: 0.5, mask: new Uint8Array([255, 0, 128]) });
    expect(Array.from(a)).toEqual([128, 128, 128, 255, 0, 0, 0, 255, 64, 64, 64, 255]);
  });
  it('Wertetabellen werden je Einstellung nur einmal gebaut', () => {
    const adj = defaultAdjustment('exposure');
    expect(lutsFor(adj)).toBe(lutsFor(adj));
    expect(lutsFor(defaultAdjustment('blackWhite'))).toBeNull();
  });
  it('Standardwerte sind wirkungslos (außer Schwarzweiß)', () => {
    for (const t of ['brightnessContrast', 'levels', 'curves', 'hueSaturation', 'exposure'] as const) expect(isIdentity(defaultAdjustment(t))).toBe(true);
    expect(isIdentity(defaultAdjustment('blackWhite'))).toBe(false);
    expect(isIdentity({ type: 'exposure', exposure: 1, offset: 0, gamma: 1 })).toBe(false);
  });
  it('Histogramm zählt Deckung, Luminanz und Kanäle', () => {
    const h = histogram(px(255, 0, 0, 255, 255, 0, 0, 255, 10, 10, 10, 0, 0, 0, 255, 255));
    expect(h.r[255]).toBe(2);
    expect(h.b[255]).toBe(1);
    expect(h.r[10]).toBe(0);
    expect(h.lum[76]).toBe(2);
  });
});

describe('Bild: Korrekturen prüfen', () => {
  it('unbekannte Art fällt weg, Werte werden begrenzt', () => {
    expect(sanitizeAdjustment({ type: 'unbekannt' })).toBeNull();
    expect(sanitizeAdjustment(null)).toBeNull();
    expect(sanitizeAdjustment({ type: 'brightnessContrast', brightness: 999, contrast: -999 })).toEqual({ type: 'brightnessContrast', brightness: 150, contrast: -50 });
    const lv = sanitizeAdjustment({ type: 'levels', rgb: { inBlack: 300, inWhite: 5, gamma: 100, outBlack: -4, outWhite: 400 } }) as Extract<Adjustment, { type: 'levels' }>;
    expect(lv.rgb).toEqual({ inBlack: 254, inWhite: 255, gamma: 9.99, outBlack: 0, outWhite: 255 });
    expect(lv.r).toEqual({ inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255 });
    const c = sanitizeAdjustment({ type: 'curves', rgb: 'kaputt' }) as Extract<Adjustment, { type: 'curves' }>;
    expect(c.rgb).toEqual(identityCurve());
  });
});
