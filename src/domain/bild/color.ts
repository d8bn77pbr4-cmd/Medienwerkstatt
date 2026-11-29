export type RGB = [number, number, number];
export type RGBA = [number, number, number, number];

/** Hex-Eingabe normalisieren: „#1a2b3c“, „1A2B3C“, „#abc“, „abc“ → „#1a2b3c“; sonst `null`. */
export function parseHex(raw: string): string | null {
  const s = raw.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  return null;
}

export function hexToRgb(hex: string): RGB {
  const h = parseHex(hex) ?? '#000000';
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

const two = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
export const rgbToHex = (c: readonly number[]): string => `#${two(c[0])}${two(c[1])}${two(c[2])}`;

/** Quelle-über-Ziel für ein Pixel (nicht vormultipliziert); `a` 0–1. Schreibt in `dst` ab `i`. */
export function blendOver(dst: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number): void {
  if (a <= 0) return;
  const da = dst[i + 3] / 255;
  const oa = a + da * (1 - a);
  if (oa <= 0) {
    dst[i + 3] = 0;
    return;
  }
  const k = (da * (1 - a)) / oa;
  const s = a / oa;
  dst[i] = r * s + dst[i] * k;
  dst[i + 1] = g * s + dst[i + 1] * k;
  dst[i + 2] = b * s + dst[i + 2] * k;
  dst[i + 3] = oa * 255;
}

/** Grauwert (0–255) einer Farbe: Luminanz wie für Masken (Pinsel auf der Maske malt den Grauwert der Vordergrundfarbe). */
export const grayOf = (c: readonly number[]): number => Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
