import type { Keyframe } from '../timeline/types';

/** Animierbare Eigenschaften einer Ebene (After Effects „Transformieren“); `chars` nur bei Text („Zeichen sichtbar (%)“). */
export const MOTION_PROPS = ['anchorX', 'anchorY', 'posX', 'posY', 'scale', 'rotation', 'opacity', 'chars'] as const;
export type MotionProp = (typeof MOTION_PROPS)[number];

export const PROP_LABEL: Record<MotionProp, string> = {
  anchorX: 'Ankerpunkt X',
  anchorY: 'Ankerpunkt Y',
  posX: 'Position X',
  posY: 'Position Y',
  scale: 'Skalierung',
  rotation: 'Drehung',
  opacity: 'Deckkraft',
  chars: 'Zeichen sichtbar',
};
export const PROP_UNIT: Record<MotionProp, string> = { anchorX: 'px', anchorY: 'px', posX: 'px', posY: 'px', scale: '%', rotation: '°', opacity: '%', chars: '%' };
export const PROP_RANGE: Record<MotionProp, { min: number; max: number }> = {
  anchorX: { min: -20000, max: 20000 },
  anchorY: { min: -20000, max: 20000 },
  posX: { min: -20000, max: 20000 },
  posY: { min: -20000, max: 20000 },
  scale: { min: 0, max: 1000 },
  rotation: { min: -3600, max: 3600 },
  opacity: { min: 0, max: 100 },
  chars: { min: 0, max: 100 },
};

export type LayerKind = 'text' | 'shape' | 'image' | 'solid';
export const KIND_LABEL: Record<LayerKind, string> = { text: 'Text', shape: 'Form', image: 'Bild', solid: 'Fläche' };

export type LayerBase = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  /** Sichtbar von `inFrame` (einschließlich) bis `outFrame` (ausschließlich), in Bildern der Komposition. */
  inFrame: number;
  outFrame: number;
  /** Statische Werte; solange eine Eigenschaft Keyframes hat, gilt deren Kurve. */
  props: Record<MotionProp, number>;
  /** Keyframes in Kompositionszeit (Bilder), sortiert, Zeit eindeutig – dieselbe Form und Interpolation wie im Schnitt. */
  keyframes: Partial<Record<MotionProp, Keyframe[]>>;
};

export type TextLayer = LayerBase & { kind: 'text'; text: string; size: number; color: string; bold: boolean };
export type ShapeLayer = LayerBase & { kind: 'shape'; shape: 'rect' | 'ellipse'; w: number; h: number; fill: string; stroke: string | null; strokeWidth: number; radius: number };
/** Bild: PNG/JPG im Projektordner (`Bilder/<id>.png`), relativ zum Projekt. */
export type ImageLayer = LayerBase & { kind: 'image'; file: string; w: number; h: number };
export type SolidLayer = LayerBase & { kind: 'solid'; color: string; w: number; h: number };
export type MotionLayer = TextLayer | ShapeLayer | ImageLayer | SolidLayer;

/** Einstellungen beim Anlegen (auch in der Projektliste). `background`: `#rrggbb` oder `null` = transparent. */
export type MotionSetup = { width: number; height: number; fps: number; durationFrames: number; background: string | null };

export type MotionDoc = MotionSetup & {
  version: 1;
  /** Oberste Ebene zuerst (wie in After Effects). */
  layers: MotionLayer[];
};

export const MOTION_MAX_SIDE = 8000;
export const MOTION_MAX_FPS = 120;
export const MOTION_MAX_FRAMES = 72000;
export const MOTION_MAX_LAYERS = 200;
export const motionFile = 'motion.json';
