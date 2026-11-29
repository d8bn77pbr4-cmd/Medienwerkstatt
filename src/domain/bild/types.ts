/**
 * Dokumentmodell des Bildprogramms „Bild“ (Phase 2, Teil D). Reines TypeScript, ohne Canvas.
 * Ebenen liegen von unten nach oben in `layers` (Index 0 = unterste Ebene); das Bedienfeld „Ebenen“ zeigt sie umgekehrt.
 */

/** Hintergrund des Dokuments unter allen Ebenen. */
export type BildBackground = 'white' | 'black' | 'transparent';
export const BILD_BACKGROUNDS: readonly BildBackground[] = ['white', 'black', 'transparent'];

/**
 * Füllmethode einer Ebene. Teil D kennt nur „Normal“; Teil E ergänzt die übrigen (Multiplizieren, Negativ multiplizieren …),
 * ohne dass sich das Dokument ändert.
 */
export type BlendMode = 'normal';

/** Gemeinsame Felder aller Ebenen. `x`/`y` = linke obere Ecke im Dokument (Pixel). */
export type LayerBase = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  /** Deckkraft 0–1. */
  opacity: number;
  blendMode: BlendMode;
  /** Ebenenmaske (Teil E); in Teil D immer `null` bzw. fehlend. */
  mask?: null;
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

export type Layer = PixelLayer | TextLayer | ShapeLayer;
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
