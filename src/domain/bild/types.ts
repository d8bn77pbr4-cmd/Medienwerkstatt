/**
 * Dokumentmodell des Bildprogramms „Bild“ (Phase 2, Teil D). Reines TypeScript, ohne Canvas.
 * Ebenen liegen von unten nach oben in `layers` (Index 0 = unterste Ebene); das Bedienfeld „Ebenen“ zeigt sie umgekehrt.
 */

/** Hintergrund des Dokuments unter allen Ebenen. */
export type BildBackground = 'white' | 'black' | 'transparent';
export const BILD_BACKGROUNDS: readonly BildBackground[] = ['white', 'black', 'transparent'];

/** Füllmethode einer Ebene (Photoshop-Namen: siehe `BLEND_MODES` in `blend.ts`). */
export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'softLight'
  | 'hardLight'
  | 'colorDodge'
  | 'colorBurn'
  | 'darken'
  | 'lighten'
  | 'difference'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

/** Ebenenmaske (Teil E): Graustufen-PNG `Ebenen/<id>.mask.png`, 255 = sichtbar. Liegt im Dokument bei (Ebene + `ox`/`oy`), `w`×`h` px; außerhalb sichtbar. */
export type LayerMask = { enabled: boolean; ox: number; oy: number; w: number; h: number };

/** Gespeicherte Transformation einer Text- oder Formebene (Frei transformieren): Skalierung, Drehung (Grad, im Uhrzeigersinn) um die Mitte. */
export type LayerTransform = { sx: number; sy: number; rot: number };

/** Kanal einer Korrektur: Master (RGB) oder Rot, Grün, Blau. */
export type Channel = 'rgb' | 'r' | 'g' | 'b';
export type LevelsChannel = { inBlack: number; inWhite: number; gamma: number; outBlack: number; outWhite: number };
export type CurvePoint = { x: number; y: number };

/** Parameter einer Einstellungsebene bzw. direkten Korrektur. */
export type Adjustment =
  | { type: 'brightnessContrast'; brightness: number; contrast: number }
  | { type: 'levels'; rgb: LevelsChannel; r: LevelsChannel; g: LevelsChannel; b: LevelsChannel }
  | { type: 'curves'; rgb: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[] }
  | { type: 'hueSaturation'; hue: number; saturation: number; lightness: number; colorize: boolean }
  | { type: 'blackWhite'; reds: number; yellows: number; greens: number; cyans: number; blues: number; magentas: number }
  | { type: 'exposure'; exposure: number; offset: number; gamma: number };
export type AdjustmentType = Adjustment['type'];

/** Gemeinsame Felder aller Ebenen. `x`/`y` = linke obere Ecke im Dokument (Pixel). */
export type LayerBase = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  /** Deckkraft 0–1. */
  opacity: number;
  blendMode: BlendMode;
  /** Ebenenmaske (Teil E); `null` bzw. fehlend = keine. */
  mask?: LayerMask | null;
  /** Nur Text- und Formebenen: gespeicherte Transformation (Frei transformieren); fehlt = keine. */
  tf?: LayerTransform;
  x: number;
  y: number;
};

/** Pixelebene: Inhalt liegt als PNG im Projektordner (`Ebenen/<id>.png`, siehe `layerFile`), zur Laufzeit in einem Canvas. */
export type PixelLayer = LayerBase & { kind: 'pixel'; width: number; height: number };

export type TextAlign = 'left' | 'center' | 'right';
/** Textebene: Ankerpunkt (`x`, `y`) = obere Kante der ersten Zeile, waagerecht je nach `align` links, Mitte oder rechts. */
export type TextLayer = LayerBase & {
  kind: 'text';
  text: string;
  font: string;
  /** Schriftgröße in Dokument-Pixeln. */
  size: number;
  color: string;
  align: TextAlign;
  bold: boolean;
  italic: boolean;
  /** Zeilenabstand als Vielfaches der Schriftgröße. */
  lineHeight: number;
};

export type ShapeKind = 'rect' | 'ellipse';
/** Formebene (Rechteck oder Ellipse); `fill`/`stroke` = Hex-Farbe oder `null` (keine). */
export type ShapeLayer = LayerBase & {
  kind: 'shape';
  shape: ShapeKind;
  width: number;
  height: number;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  /** Eckenradius (nur Rechteck). */
  radius: number;
};

/** Einstellungsebene: wirkt nicht-destruktiv auf alle Ebenen darunter (und, mit Maske, nur dort, wo die Maske sichtbar ist). */
export type AdjustmentLayer = LayerBase & { kind: 'adjustment'; adjustment: Adjustment };

export type Layer = PixelLayer | TextLayer | ShapeLayer | AdjustmentLayer;
export type LayerKind = Layer['kind'];

export type Guide = { axis: 'x' | 'y'; pos: number };

export type BildDoc = {
  version: 1;
  width: number;
  height: number;
  /** Auflösung in Pixel pro Zoll (nur Angabe, z. B. für den Druck). */
  ppi: number;
  background: BildBackground;
  layers: Layer[];
  activeLayerId: string | null;
  guides?: Guide[];
};

/** Einstellungen beim Anlegen eines Bild-Projekts. */
export type BildSetup = { width: number; height: number; ppi: number; background: BildBackground };

export type Rect = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };

/** Grenzen der Dokumentgröße (Speicher: ein Canvas je Pixelebene). */
export const BILD_MAX_SIDE = 8000;
export const BILD_MAX_PIXELS = 40_000_000;

/** Datei einer Pixelebene relativ zum Projektordner. */
export const layerFile = (id: string): string => `Ebenen/${id}.png`;
/** Dokumentdatei im Projektordner. */
export const BILD_FILE = 'bild.json';
