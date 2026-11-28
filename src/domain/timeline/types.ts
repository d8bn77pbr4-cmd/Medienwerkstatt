import type { MediaInfo } from '../../backend/types';
import type { ProjectFacts } from '../chef/types';
import type { ShotSize } from '../assignments/types';

/** Ganze Bilder in der Bildrate der Sequenz. */
export type Frames = number;
export type TrackId = string;

export type MediaItem = MediaInfo & {
  id: string;
  name: string;
  path: string;
  proxyPath: string | null;
  shotSize: ShotSize | null;
};

export type ColorParams = {
  /** ±2 Blenden. */
  exposure: number;
  /** Alle anderen −100…100. */
  contrast: number;
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
  saturation: number;
};

export type TitleStyle = 'bauchbinde' | 'titel' | 'abspann';

export type TitleParams = {
  style: TitleStyle;
  line1: string;
  line2: string;
  font: string;
  size: number;
  color: string;
  x: number;
  y: number;
  fadeIn: Frames;
  fadeOut: Frames;
};

/**
 * Bewegung und Deckkraft eines Bild-Clips (Premiere: „Bewegung“, „Deckkraft“). Fehlt sie, gilt der Standard
 * (100 %, Mitte, 0°, 100 %). Ohne Keyframes statisch; ein animierter Parameter nimmt die Werte seiner Keyframes.
 */
export type Motion = {
  /** Skalierung in % um die Bildmitte (Standard 100). */
  scale: number;
  /** Versatz aus der Mitte in Pixeln der Sequenz (rechts bzw. unten positiv, Standard 0). */
  posX: number;
  posY: number;
  /** Drehung in Grad im Uhrzeigersinn um die Bildmitte (Standard 0). */
  rotation: number;
  /** Deckkraft in % über den tieferen Spuren (Standard 100). */
  opacity: number;
};

/** Animierbare Parameter. `volume` in dB (addiert sich zu `gainDb`), Farbe in den Einheiten von `ColorParams`. */
export type AnimParam = 'scale' | 'posX' | 'posY' | 'rotation' | 'opacity' | 'volume' | 'exposure' | 'contrast' | 'saturation';

/** Interpolation ab bzw. zu einem Keyframe (siehe `keyframes.ts`). */
export type Ease = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold';

/** Ein Keyframe: Zeit in Bildern relativ zum Clip-Anfang (0 … duration), Wert in der Einheit des Parameters. */
export type Keyframe = { t: Frames; v: number; ease: Ease };

export type Clip = {
  id: string;
  trackId: TrackId;
  kind: 'media' | 'title';
  mediaId?: string;
  start: Frames;
  duration: Frames;
  /** Sekunden in der Quelle. */
  sourceIn: number;
  linkId: string | null;
  gainDb: number;
  fadeIn: Frames;
  fadeOut: Frames;
  color: ColorParams | null;
  title: TitleParams | null;
  /** Phase 2: Bewegung/Deckkraft (ältere Projekte: fehlt = Standard). */
  motion?: Motion;
  /** Phase 2: Keyframes je Parameter, nach `t` sortiert, `t` eindeutig (ältere Projekte: fehlt = keine). */
  keyframes?: Partial<Record<AnimParam, Keyframe[]>>;
  /**
   * Phase 2: eigene 3D-LUT (`.cube`), nach der Farbkorrektur angewendet. `path` liegt relativ zum Projektordner
   * (`LUTs/<Name>.cube`), damit ein verschobenes Projekt weiter funktioniert; `name` ist die Anzeige.
   */
  customLut?: CustomLut;
};

export type CustomLut = { name: string; path: string };

export type Track = {
  id: TrackId;
  kind: 'video' | 'audio';
  name: 'V1' | 'V2' | 'A1' | 'A2' | 'A3' | 'A4';
  locked: boolean;
  muted: boolean;
};

export type Transition = {
  id: string;
  trackId: TrackId;
  leftClipId: string;
  rightClipId: string;
  duration: Frames;
  kind: 'dissolve' | 'audioFade';
  /**
   * Phase 2: Stil einer Video-Überblendung (siehe `transitionStyles.ts`). Fehlt = Kreuzblende, so laden ältere Projekte
   * unverändert. (`kind` unterscheidet Bild- und Ton-Blende, deshalb heißt das Feld `style`.)
   */
  style?: import('./transitionStyles').VideoStyle;
};

export type Sequence = {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  tracks: Track[];
  clips: Clip[];
  transitions: Transition[];
  markers: { frame: Frames; label: string }[];
  inPoint: Frames | null;
  outPoint: Frames | null;
};

export type ExportPresetId = 'social169' | 'social916' | 'social11' | 'uhd' | 'rundfunk' | 'prores';

export type ExportRecord = {
  deliverableId: string;
  path: string;
  fileName: string;
  presetId: ExportPresetId;
  version: number;
  at: number;
  /** Aus welcher Sequenz exportiert wurde (ältere Einträge: aktive Sequenz). */
  sequenceId?: string;
  /** Exportierter Bereich in Sekunden der Sequenz (ältere Einträge: In/Out der Sequenz). */
  rangeSec?: { start: number; end: number };
  /** Momentaufnahme zum Export (Fakten auf den Exportbereich verschoben, Messsegmente, Hash der Sequenz). Ältere Einträge: keine. */
  facts?: ProjectFacts;
  segments?: { start: number; end: number }[];
  sequenceHash?: string;
};

/** Einstellungen je Projekt (fehlende Felder = Standard, siehe `projectSetting`). */
export type ProjectSettings = {
  /** Sicherheits-Limiter (−2 dBFS) im Export; Standard an. */
  safetyLimiter?: boolean;
};

/** Genau eines von `assignmentId` (Auftragsprojekt) und `freeProjectId` (freies Projekt) ist gesetzt. */
export type Project = {
  version: 1;
  assignmentId?: string;
  freeProjectId?: string;
  media: MediaItem[];
  sequences: Sequence[];
  activeSequenceId: string;
  exports: ExportRecord[];
  settings?: ProjectSettings;
};
