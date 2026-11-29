import type { ColorParams } from '../timeline/types';

/**
 * Eigene, freie Looks und Belichtungs-Voreinstellungen (keine Fremdpakete). Alles sind Werte der vorhandenen
 * Farbkorrektur (`ColorParams`, Reihenfolge siehe `applyColor`); Vorschau und Export rechnen damit gleich.
 *
 * Looks ersetzen die Farbkorrektur des Clips. Belichtungs-Voreinstellungen sind Änderungen (Deltas) und werden
 * zu den aktuellen Werten addiert (begrenzt auf den Bereich der Regler).
 */
export const NEUTRAL_COLOR: Readonly<ColorParams> = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, saturation: 0 };

export type Look = { id: string; name: string; hint: string; params: ColorParams; /** Farbfeld für die Liste (CSS-Verlauf, nur Zierde). */ swatch: [string, string] };

const look = (id: string, name: string, hint: string, p: Partial<ColorParams>, swatch: [string, string]): Look => ({ id, name, hint, params: { ...NEUTRAL_COLOR, ...p }, swatch });

export const LOOKS: readonly Look[] = [
  look('warm', 'Warm', 'Mehr Wärme, leicht satter', { exposure: 0.05, contrast: 5, temperature: 30, tint: 4, saturation: 8 }, ['#f2b66b', '#c9692b']),
  look('kalt', 'Kalt', 'Kühle Töne, etwas ruhiger', { contrast: 4, temperature: -30, tint: -2, saturation: -4 }, ['#9cc4f0', '#3f6fae']),
  look(
    'teal-orange',
    'Teal & Orange',
    'Angenähert über Wärme, Tönung, Sättigung und Kontrast: ein globaler Weißabgleich kann Lichter und Tiefen nicht getrennt färben.',
    { contrast: 18, highlights: -6, shadows: -12, temperature: 16, tint: -6, saturation: 22 },
    ['#e08a3c', '#1f7f8c'],
  ),
  look('sw', 'Schwarzweiß', 'Ohne Farbe, etwas mehr Kontrast', { contrast: 10, saturation: -100 }, ['#e6e6e6', '#2b2b2b']),
  look('kontrast', 'Kontrast+', 'Kräftiger S-Kontrast', { contrast: 30, highlights: 8, shadows: -8, saturation: 6 }, ['#f4f4f4', '#101010']),
  look(
    'vintage',
    'Vintage',
    'Ausgeblichene Schwarzwerte (Tiefen angehoben), weniger Sättigung, warm',
    { exposure: -0.05, contrast: -10, highlights: -10, shadows: 45, temperature: 18, tint: 6, saturation: -22 },
    ['#d9c19a', '#6e5a43'],
  ),
  look('nacht', 'Nacht', 'Kühl und dunkler', { exposure: -0.7, contrast: 8, shadows: -10, temperature: -36, saturation: -12 }, ['#46628f', '#0d1830']),
  look('entsaettigt', 'Entsättigt', 'Gedämpfte Farben', { contrast: 4, saturation: -55 }, ['#b9b9b0', '#7a7a74']),
];

/** Änderung der Farbkorrektur: wird zu den aktuellen Werten addiert. */
export type ColorDelta = Partial<ColorParams>;
export type ExposurePreset = { id: string; name: string; hint: string; delta: ColorDelta };

export const EXPOSURE_PRESETS: readonly ExposurePreset[] = [
  { id: 'plus1', name: '+1 Blende', hint: 'Belichtung um eine Blende erhöhen (addiert)', delta: { exposure: 1 } },
  { id: 'minus1', name: '−1 Blende', hint: 'Belichtung um eine Blende senken (addiert)', delta: { exposure: -1 } },
  { id: 'plus-half', name: '+½ Blende', hint: 'Belichtung um eine halbe Blende erhöhen (addiert)', delta: { exposure: 0.5 } },
  { id: 'minus-half', name: '−½ Blende', hint: 'Belichtung um eine halbe Blende senken (addiert)', delta: { exposure: -0.5 } },
  {
    id: 'auto-kontrast',
    name: 'Auto-Kontrast leicht',
    hint: 'Etwas mehr Kontrast, hellere Lichter, tiefere Schatten (addiert; feste Werte, keine Messung)',
    delta: { contrast: 12, highlights: 8, shadows: -8 },
  },
];

const RANGE: Record<keyof ColorParams, [number, number]> = {
  exposure: [-2, 2], contrast: [-100, 100], highlights: [-100, 100], shadows: [-100, 100], temperature: [-100, 100], tint: [-100, 100], saturation: [-100, 100],
};
const KEYS = Object.keys(NEUTRAL_COLOR) as (keyof ColorParams)[];
const round = (x: number): number => Math.round(x * 1000) / 1000;

/** `current` (fehlt = neutral) plus `delta`, je Wert auf den Reglerbereich begrenzt. */
export function addColor(current: ColorParams | null, delta: ColorDelta): ColorParams {
  const base = current ?? NEUTRAL_COLOR;
  const out = { ...base };
  for (const k of KEYS) {
    const d = delta[k];
    if (d !== undefined) out[k] = round(Math.min(RANGE[k][1], Math.max(RANGE[k][0], base[k] + d)));
  }
  return out;
}
