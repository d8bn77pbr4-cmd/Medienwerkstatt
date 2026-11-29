import type { Overhang } from './transitions';
import type { Sequence, Transition } from './types';

/**
 * Videoübergänge (Premiere: „Videoübergänge“). `dissolve` ist die Kreuzblende und der Standard; ältere Projekte haben kein
 * `style` an der Überblendung und bleiben so, wie sie sind.
 *
 * Alle Stile laufen über dasselbe Fenster (`transitionWindows`): Der rechte Clip beginnt `head` vor dem Schnitt, der linke
 * läuft `tail` darüber hinaus. Fortschritt p = 0 … 1 über das Fenster. Wie der Fortschritt wirkt:
 *  - `dissolve`: Deckkraft des rechten Clips = p (wie bisher).
 *  - `dipBlack` / `dipWhite`: links wird bis p = ½ zur Farbe, rechts kommt ab p = ½ aus der Farbe.
 *  - `push*`: beide Clips wandern (links hinaus, rechts hinein).
 *  - übrige: Maske auf dem rechten Clip (`maskValue`): 1 = rechtes Bild sichtbar. Die Formeln gelten im Bildraum des Clips
 *    (nach dem Einpassen, vor Skalierung/Drehung/Versatz), in der Vorschau (GLSL) und im Export (`geq`) gleich.
 */
export const VIDEO_STYLES = [
  'dissolve', 'dipBlack', 'dipWhite', 'wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown', 'pushLeft', 'pushRight', 'circleOpen', 'circleClose', 'noise',
] as const;
export type VideoStyle = (typeof VIDEO_STYLES)[number];

export const MASK_STYLES = ['wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown', 'circleOpen', 'circleClose', 'noise'] as const;
export type MaskStyle = (typeof MASK_STYLES)[number];

export const STYLE_LABEL: Record<VideoStyle, string> = {
  dissolve: 'Kreuzblende',
  dipBlack: 'Blende über Schwarz',
  dipWhite: 'Blende über Weiß',
  wipeLeft: 'Wischen links',
  wipeRight: 'Wischen rechts',
  wipeUp: 'Wischen oben',
  wipeDown: 'Wischen unten',
  pushLeft: 'Schieben links',
  pushRight: 'Schieben rechts',
  circleOpen: 'Kreis auf',
  circleClose: 'Kreis zu',
  noise: 'Auflösen',
};

/** Stil einer Überblendung (fehlend oder unbekannt = Kreuzblende). */
export function styleOf(t: Pick<Transition, 'style'>): VideoStyle {
  return VIDEO_STYLES.includes(t.style as VideoStyle) ? (t.style as VideoStyle) : 'dissolve';
}
export const isMaskStyle = (s: VideoStyle): s is MaskStyle => (MASK_STYLES as readonly string[]).includes(s);
export const isDipStyle = (s: VideoStyle): s is 'dipBlack' | 'dipWhite' => s === 'dipBlack' || s === 'dipWhite';
export const isPushStyle = (s: VideoStyle): s is 'pushLeft' | 'pushRight' => s === 'pushLeft' || s === 'pushRight';
/** Richtung der Schiebe-Überblendung: −1 = nach links, +1 = nach rechts. */
export const pushDir = (s: 'pushLeft' | 'pushRight'): -1 | 1 => (s === 'pushLeft' ? -1 : 1);

// ---------------------------------------------------------------- Fenster

/** Ein Überblendungsfenster aus Sicht eines Clips: Beginn (Bilder der Sequenz) und Länge in Bildern, Stil. */
export type Win = { style: VideoStyle; from: number; d: number };
export type ClipWindows = { in?: Win; out?: Win };

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** Fortschritt 0 … 1 bei Bild `frame` (fraktional erlaubt). */
export const progressAt = (w: Win, frame: number): number => clamp01((frame - w.from) / w.d);

/**
 * Fenster aller Video-Überblendungen mit anderem Stil als der Kreuzblende, je Clip (rechts: `in`, links: `out`).
 * Grundlage sind die Überstände aus `transitionOverhangs(seq, 'dissolve', …)`; ohne Überstand gibt es kein Fenster.
 */
export function transitionWindows(seq: Sequence, ext: Map<string, Overhang>): Map<string, ClipWindows> {
  const out = new Map<string, ClipWindows>();
  for (const t of seq.transitions) {
    if (t.kind !== 'dissolve') continue;
    const style = styleOf(t);
    if (style === 'dissolve') continue;
    const r = seq.clips.find((c) => c.id === t.rightClipId);
    const e = ext.get(t.rightClipId);
    if (!r || !e || !(e.fadeIn > 0)) continue;
    const win: Win = { style, from: r.start - e.head * seq.fps, d: e.fadeIn * seq.fps };
    out.set(t.rightClipId, { ...out.get(t.rightClipId), in: win });
    out.set(t.leftClipId, { ...out.get(t.leftClipId), out: win });
  }
  return out;
}

// ---------------------------------------------------------------- Maske (Referenz)

/** Raster der Auflösen-Maske: so viele Blöcke über Breite und Höhe (unabhängig von der Pixelgröße). */
export const NOISE_GRID = { x: 240, y: 135 } as const;
/** Goldener-Schnitt-Raster (R2-Folge): gleichmäßig verteilte Schwellen je Block, ohne Zufallszahlen. */
export const R2 = { a: 0.7548776662466927, b: 0.5698402909980532 } as const;

/**
 * Referenz der Maske: 1, wenn an der Stelle (u, v) ∈ [0,1]² (v nach unten) das rechte Bild zu sehen ist.
 * `aspect` = Breite / Höhe des Bildraums (für den Kreis). Wird vom GLSL und vom `geq`-Ausdruck nachgebaut und getestet.
 */
export function maskValue(style: MaskStyle, p: number, u: number, v: number, aspect: number): 0 | 1 {
  switch (style) {
    case 'wipeLeft':
      return u > 1 - p ? 1 : 0;
    case 'wipeRight':
      return u < p ? 1 : 0;
    case 'wipeUp':
      return v > 1 - p ? 1 : 0;
    case 'wipeDown':
      return v < p ? 1 : 0;
    case 'circleOpen':
    case 'circleClose': {
      const d = Math.hypot((u - 0.5) * aspect, v - 0.5) / Math.hypot(aspect / 2, 0.5);
      return style === 'circleOpen' ? (d < p ? 1 : 0) : d > 1 - p ? 1 : 0;
    }
    case 'noise': {
      const x = Math.floor(u * NOISE_GRID.x) * R2.a + Math.floor(v * NOISE_GRID.y) * R2.b;
      return x - Math.floor(x) < p ? 1 : 0;
    }
  }
}

/** Zahl für ffmpeg-Ausdrücke (kurz, ohne Exponent). */
const n = (x: number): string => String(Math.round(x * 1e9) / 1e9);

/**
 * `geq`-Ausdruck für die Maske eines Fensters: 255 oder 0 je Pixel (X, Y der Graustufen-Ebene `w`×`h`), Fortschritt aus der
 * Bildnummer `N` des Masken-Stroms (Bild 0 = Bild `fromFrame` der Sequenz, `fromFrame` kann ein Bruchteil sein).
 */
export function maskFfExpr(style: MaskStyle, win: Win, startFrame: number, w: number, h: number): string {
  const P = `clip((N+${n(startFrame - win.from)})/${n(win.d)},0,1)`;
  const u = `((X+0.5)/${w})`;
  const v = `((Y+0.5)/${h})`;
  const aspect = w / h;
  const dist = `hypot((${u}-0.5)*${n(aspect)},${v}-0.5)/${n(Math.hypot(aspect / 2, 0.5))}`;
  const cell = `floor(${u}*${NOISE_GRID.x})*${R2.a}+floor(${v}*${NOISE_GRID.y})*${R2.b}`;
  const cond = {
    wipeLeft: `gt(${u},1-${P})`,
    wipeRight: `lt(${u},${P})`,
    wipeUp: `gt(${v},1-${P})`,
    wipeDown: `lt(${v},${P})`,
    circleOpen: `lt(${dist},${P})`,
    circleClose: `gt(${dist},1-${P})`,
    noise: `lt((${cell})-floor(${cell}),${P})`,
  }[style];
  return `255*${cond}`;
}

/** GLSL-Spiegel von `maskValue` (Stilnummer = Index in `MASK_STYLES` + 1, 0 = keine Maske). */
export const MASK_GLSL = `
float trMask(int mode, float p, vec2 uv, float aspect) {
  if (mode == 1) return uv.x > 1.0 - p ? 1.0 : 0.0;
  if (mode == 2) return uv.x < p ? 1.0 : 0.0;
  if (mode == 3) return uv.y > 1.0 - p ? 1.0 : 0.0;
  if (mode == 4) return uv.y < p ? 1.0 : 0.0;
  if (mode == 5 || mode == 6) {
    float d = length(vec2((uv.x - 0.5) * aspect, uv.y - 0.5)) / length(vec2(aspect * 0.5, 0.5));
    return mode == 5 ? (d < p ? 1.0 : 0.0) : (d > 1.0 - p ? 1.0 : 0.0);
  }
  if (mode == 7) {
    float x = floor(uv.x * ${NOISE_GRID.x}.0) * ${R2.a} + floor(uv.y * ${NOISE_GRID.y}.0) * ${R2.b};
    return (x - floor(x)) < p ? 1.0 : 0.0;
  }
  return 1.0;
}`;

/** Nummer des Maskenstils für den Shader (1 … 7). */
export const maskMode = (s: MaskStyle): number => (MASK_STYLES as readonly string[]).indexOf(s) + 1;
