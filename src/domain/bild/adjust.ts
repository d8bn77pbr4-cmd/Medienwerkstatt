import type { Adjustment, AdjustmentType, Channel, CurvePoint, LevelsChannel } from './types';

/**
 * Korrekturen des Bildprogramms (Einstellungsebenen und direkte Korrekturen) als reine Funktionen über RGBA-Puffer
 * (`Uint8ClampedArray`, Alpha bleibt unberührt). Helligkeit/Kontrast, Tonwertkorrektur, Gradationskurven und Belichtung sind
 * je Kanal Wertetabellen (256 Einträge, einmal je Einstellung berechnet und zwischengespeichert); Farbton/Sättigung und
 * Schwarzweiß rechnen je Pixel.
 */

export const ADJUSTMENT_TYPES: readonly AdjustmentType[] = ['brightnessContrast', 'levels', 'curves', 'hueSaturation', 'blackWhite', 'exposure'];

/** Deutsche Namen wie in Photoshop. */
export const ADJUSTMENT_LABELS: Record<AdjustmentType, string> = {
  brightnessContrast: 'Helligkeit/Kontrast',
  levels: 'Tonwertkorrektur',
  curves: 'Gradationskurven',
  hueSaturation: 'Farbton/Sättigung',
  blackWhite: 'Schwarzweiß',
  exposure: 'Belichtung',
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const byte = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

export const CURVE_MAX_POINTS = 14;
export const defaultLevels = (): LevelsChannel => ({ inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255 });
export const identityCurve = (): CurvePoint[] => [
  { x: 0, y: 0 },
  { x: 255, y: 255 },
];

/** Standardwerte einer Korrektur (so legt Photoshop sie an: wirkungslos). */
export function defaultAdjustment(type: AdjustmentType): Adjustment {
  switch (type) {
    case 'brightnessContrast':
      return { type, brightness: 0, contrast: 0 };
    case 'levels':
      return { type, rgb: defaultLevels(), r: defaultLevels(), g: defaultLevels(), b: defaultLevels() };
    case 'curves':
      return { type, rgb: identityCurve(), r: identityCurve(), g: identityCurve(), b: identityCurve() };
    case 'hueSaturation':
      return { type, hue: 0, saturation: 0, lightness: 0, colorize: false };
    case 'blackWhite':
      return { type, reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 };
    case 'exposure':
      return { type, exposure: 0, offset: 0, gamma: 1 };
  }
}

// ---------- Wertetabellen ----------

/** Helligkeit/Kontrast (alte Photoshop-Rechnung): Helligkeit −150…150 verschiebt, Kontrast −50…100 dreht um die Mitte. */
export function brightnessContrastLut(brightness: number, contrast: number): Uint8Array {
  const lut = new Uint8Array(256);
  // Kontrast 0 → Steigung 1; −50 → 0,41; 100 → praktisch ein Schwellwert.
  const slope = Math.min(1e4, Math.tan(((clamp(contrast, -50, 100) + 100) * Math.PI) / 400));
  for (let x = 0; x < 256; x++) lut[x] = byte(((x + brightness) / 255 - 0.5) * slope * 255 + 127.5);
  return lut;
}

/** Tonwertkorrektur eines Kanals: Eingabebereich → Gamma → Ausgabebereich. */
export function levelsLut(c: LevelsChannel): Uint8Array {
  const lut = new Uint8Array(256);
  const span = Math.max(1, c.inWhite - c.inBlack);
  const inv = 1 / Math.max(0.01, c.gamma);
  for (let x = 0; x < 256; x++) {
    const t = clamp((x - c.inBlack) / span, 0, 1);
    lut[x] = byte(c.outBlack + Math.pow(t, inv) * (c.outWhite - c.outBlack));
  }
  return lut;
}

/** Punkte sortieren, auf 0–255 begrenzen, doppelte x entfernen, höchstens `CURVE_MAX_POINTS`. */
export function normalizeCurve(points: CurvePoint[]): CurvePoint[] {
  const pts = points
    .map((p) => ({ x: clamp(Math.round(p.x), 0, 255), y: clamp(Math.round(p.y), 0, 255) }))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  const out: CurvePoint[] = [];
  for (const p of pts) if (!out.length || out[out.length - 1].x !== p.x) out.push(p);
  if (out.length < 2) return identityCurve();
  return out.slice(0, CURVE_MAX_POINTS);
}

/**
 * Kurve durch die Punkte als monotone kubische Spline (Fritsch–Carlson): schwingt nie über die Stützwerte hinaus. Vor dem ersten
 * und nach dem letzten Punkt bleibt der Wert waagerecht.
 */
export function curveLut(points: CurvePoint[]): Uint8Array {
  const pts = normalizeCurve(points);
  const n = pts.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(pts[i + 1].x - pts[i].x);
    d.push((pts[i + 1].y - pts[i].y) / h[i]);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  const lut = new Uint8Array(256);
  let seg = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= pts[0].x) {
      lut[x] = byte(pts[0].y);
      continue;
    }
    if (x >= pts[n - 1].x) {
      lut[x] = byte(pts[n - 1].y);
      continue;
    }
    while (seg < n - 2 && x > pts[seg + 1].x) seg++;
    const t = (x - pts[seg].x) / h[seg];
    const t2 = t * t;
    const t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * pts[seg].y + (t3 - 2 * t2 + t) * h[seg] * m[seg] + (-2 * t3 + 3 * t2) * pts[seg + 1].y + (t3 - t2) * h[seg] * m[seg + 1];
    lut[x] = byte(y);
  }
  return lut;
}

/** Belichtung: Wert · 2^EV + Versatz, dann Gamma. */
export function exposureLut(exposure: number, offset: number, gamma: number): Uint8Array {
  const lut = new Uint8Array(256);
  const gain = Math.pow(2, exposure);
  const inv = 1 / Math.max(0.01, gamma);
  for (let x = 0; x < 256; x++) {
    const v = clamp((x / 255) * gain + offset, 0, 1);
    lut[x] = byte(Math.pow(v, inv) * 255);
  }
  return lut;
}

export type Luts = { r: Uint8Array; g: Uint8Array; b: Uint8Array };
const cache = new WeakMap<object, Luts | null>();

const compose = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) out[i] = b[a[i]];
  return out;
};

/** Wertetabellen je Kanal (zwischengespeichert je Einstellung; Einstellungen sind unveränderlich) oder `null` (Rechnung je Pixel). */
export function lutsFor(adj: Adjustment): Luts | null {
  const hit = cache.get(adj);
  if (hit !== undefined) return hit;
  let luts: Luts | null = null;
  switch (adj.type) {
    case 'brightnessContrast': {
      const l = brightnessContrastLut(adj.brightness, adj.contrast);
      luts = { r: l, g: l, b: l };
      break;
    }
    case 'levels': {
      const m = levelsLut(adj.rgb);
      luts = { r: compose(levelsLut(adj.r), m), g: compose(levelsLut(adj.g), m), b: compose(levelsLut(adj.b), m) };
      break;
    }
    case 'curves': {
      const m = curveLut(adj.rgb);
      luts = { r: compose(curveLut(adj.r), m), g: compose(curveLut(adj.g), m), b: compose(curveLut(adj.b), m) };
      break;
    }
    case 'exposure': {
      const l = exposureLut(adj.exposure, adj.offset, adj.gamma);
      luts = { r: l, g: l, b: l };
      break;
    }
    default:
      luts = null;
  }
  cache.set(adj, luts);
  return luts;
}

// ---------- Farbräume ----------

/** RGB (0–255) → HSL: Farbton 0–360, Sättigung und Helligkeit 0–1. */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h *= 60;
  return [h < 0 ? h + 360 : h, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [byte((r + m) * 255), byte((g + m) * 255), byte((b + m) * 255)];
}

const lift = (l: number, amount: number) => (amount >= 0 ? l + (1 - l) * (amount / 100) : l * (1 + amount / 100));

/** Farbton/Sättigung/Helligkeit eines Pixels; `colorize`: Graustufen einfärben (Farbton 0–360, Sättigung 0–100). */
export function hueSaturationPixel(r: number, g: number, b: number, a: Extract<Adjustment, { type: 'hueSaturation' }>): [number, number, number] {
  const [h, s, l] = rgbToHsl(r, g, b);
  if (a.colorize) {
    return hslToRgb(a.hue, clamp(a.saturation / 100, 0, 1), clamp(lift(l, a.lightness), 0, 1));
  }
  const s2 = a.saturation >= 0 ? s + (1 - s) * (a.saturation / 100) : s * (1 + a.saturation / 100);
  return hslToRgb(h + a.hue, clamp(s2, 0, 1), clamp(lift(l, a.lightness), 0, 1));
}

/** Schwarzweiß mit sechs Farbreglern (in %, wie Photoshop): zwischen den Farbtönen wird linear überblendet. */
export function blackWhitePixel(r: number, g: number, b: number, a: Extract<Adjustment, { type: 'blackWhite' }>): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return max;
  let h: number;
  if (max === r) h = (((g - b) / d) % 6) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  if (h < 0) h += 360;
  const w = [a.reds, a.yellows, a.greens, a.cyans, a.blues, a.magentas, a.reds];
  const i = Math.min(5, Math.floor(h / 60));
  const t = (h - i * 60) / 60;
  const weight = w[i] + (w[i + 1] - w[i]) * t;
  return byte(min + (d * weight) / 100);
}

// ---------- Anwenden ----------

export type ApplyOptions = {
  /** Deckkraft der Einstellungsebene, 0–1. */
  opacity?: number;
  /** Maske je Pixel (255 = Wirkung voll), gleiche Pixelzahl wie `rgba`. */
  mask?: Uint8Array | null;
};

/**
 * Wendet die Korrektur auf den RGBA-Puffer an (an Ort und Stelle, Alpha unverändert, Pixel ohne Deckung bleiben). Mit `opacity`
 * und/oder `mask` wird zwischen Original und Ergebnis überblendet.
 */
export function applyAdjustment(rgba: Uint8ClampedArray, adj: Adjustment, o: ApplyOptions = {}): void {
  const opacity = o.opacity ?? 1;
  const mask = o.mask ?? null;
  if (opacity <= 0) return;
  const luts = lutsFor(adj);
  const n = rgba.length >> 2;
  const mix = opacity < 1 || mask !== null;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const k = mix ? opacity * (mask ? mask[p] / 255 : 1) : 1;
    if (k <= 0) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    let nr: number, ng: number, nb: number;
    if (luts) {
      nr = luts.r[r];
      ng = luts.g[g];
      nb = luts.b[b];
    } else if (adj.type === 'hueSaturation') {
      [nr, ng, nb] = hueSaturationPixel(r, g, b, adj);
    } else if (adj.type === 'blackWhite') {
      nr = ng = nb = blackWhitePixel(r, g, b, adj);
    } else continue;
    if (k >= 1) {
      rgba[i] = nr;
      rgba[i + 1] = ng;
      rgba[i + 2] = nb;
    } else {
      rgba[i] = Math.round(r + (nr - r) * k);
      rgba[i + 1] = Math.round(g + (ng - g) * k);
      rgba[i + 2] = Math.round(b + (nb - b) * k);
    }
  }
}

/** Wirkt die Korrektur gar nicht (Standardwerte)? Dann kann das Zusammensetzen sie überspringen. */
export function isIdentity(adj: Adjustment): boolean {
  switch (adj.type) {
    case 'brightnessContrast':
      return adj.brightness === 0 && adj.contrast === 0;
    case 'hueSaturation':
      return !adj.colorize && adj.hue === 0 && adj.saturation === 0 && adj.lightness === 0;
    case 'blackWhite':
      return false;
    default: {
      const l = lutsFor(adj);
      if (!l) return false;
      for (let i = 0; i < 256; i++) if (l.r[i] !== i || l.g[i] !== i || l.b[i] !== i) return false;
      return true;
    }
  }
}

/** Histogramm je Kanal (Rot, Grün, Blau) und Luminanz; zählt nur Pixel mit Deckung. */
export type Histogram = { r: Uint32Array; g: Uint32Array; b: Uint32Array; lum: Uint32Array; max: number };

export function histogram(rgba: Uint8ClampedArray): Histogram {
  const h: Histogram = { r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), lum: new Uint32Array(256), max: 1 };
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    h.r[r]++;
    h.g[g]++;
    h.b[b]++;
    h.lum[Math.round(0.299 * r + 0.587 * g + 0.114 * b)]++;
  }
  // Skala: ohne die äußersten Behälter (Schwarz und Weiß dominieren sonst), wie Photoshops Anzeige.
  for (let i = 1; i < 255; i++) h.max = Math.max(h.max, h.r[i], h.g[i], h.b[i], h.lum[i]);
  return h;
}

/** Histogramm des gewählten Kanals (`rgb` = Luminanz). */
export const channelHistogram = (h: Histogram, ch: Channel): Uint32Array => (ch === 'r' ? h.r : ch === 'g' ? h.g : ch === 'b' ? h.b : h.lum);

// ---------- Prüfen beim Laden ----------

const levelsClean = (raw: unknown): LevelsChannel => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const inBlack = clamp(Math.round(finite(r.inBlack, 0)), 0, 254);
  const inWhite = clamp(Math.round(finite(r.inWhite, 255)), inBlack + 1, 255);
  return {
    inBlack,
    inWhite,
    gamma: clamp(finite(r.gamma, 1), 0.1, 9.99),
    outBlack: clamp(Math.round(finite(r.outBlack, 0)), 0, 255),
    outWhite: clamp(Math.round(finite(r.outWhite, 255)), 0, 255),
  };
};

const curveClean = (raw: unknown): CurvePoint[] => {
  if (!Array.isArray(raw)) return identityCurve();
  const pts = raw.filter((p): p is CurvePoint => !!p && typeof p === 'object' && Number.isFinite((p as CurvePoint).x) && Number.isFinite((p as CurvePoint).y));
  return pts.length >= 2 ? normalizeCurve(pts) : identityCurve();
};

/** Korrektur aus dem Dokument prüfen: unbekannte Art → `null`, Werte werden in ihre Bereiche gezwungen. */
export function sanitizeAdjustment(raw: unknown): Adjustment | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  switch (r.type) {
    case 'brightnessContrast':
      return { type: 'brightnessContrast', brightness: clamp(finite(r.brightness, 0), -150, 150), contrast: clamp(finite(r.contrast, 0), -50, 100) };
    case 'levels':
      return { type: 'levels', rgb: levelsClean(r.rgb), r: levelsClean(r.r), g: levelsClean(r.g), b: levelsClean(r.b) };
    case 'curves':
      return { type: 'curves', rgb: curveClean(r.rgb), r: curveClean(r.r), g: curveClean(r.g), b: curveClean(r.b) };
    case 'hueSaturation': {
      const colorize = r.colorize === true;
      return {
        type: 'hueSaturation',
        hue: clamp(finite(r.hue, 0), colorize ? 0 : -180, colorize ? 360 : 180),
        saturation: clamp(finite(r.saturation, 0), colorize ? 0 : -100, 100),
        lightness: clamp(finite(r.lightness, 0), -100, 100),
        colorize,
      };
    }
    case 'blackWhite': {
      const d = defaultAdjustment('blackWhite') as Extract<Adjustment, { type: 'blackWhite' }>;
      const f = (k: 'reds' | 'yellows' | 'greens' | 'cyans' | 'blues' | 'magentas') => clamp(finite(r[k], d[k]), -200, 300);
      return { type: 'blackWhite', reds: f('reds'), yellows: f('yellows'), greens: f('greens'), cyans: f('cyans'), blues: f('blues'), magentas: f('magentas') };
    }
    case 'exposure':
      return { type: 'exposure', exposure: clamp(finite(r.exposure, 0), -20, 20), offset: clamp(finite(r.offset, 0), -0.5, 0.5), gamma: clamp(finite(r.gamma, 1), 0.01, 9.99) };
    default:
      return null;
  }
}
