/** Ton (Phase 2, Teil I): Audition-artiger Wellenform-Editor. Jede zerstörende Bearbeitung ergibt eine neue WAV unter `Bearbeitung/`. */
export type TonStep = { label: string; path: string };
export type TonMarker = { t: number; name: string };
/** Auswahl in Sekunden (`start < end`). */
export type TonSelection = { start: number; end: number };

export type TonDoc = {
  version: 1;
  sourceName: string;
  sampleRate: number;
  channels: number;
  /** Aktuelle WAV, relativ zum Projektordner (`Bearbeitung/<Name>.wav`); immer ein Eintrag von `history`. */
  current: string;
  /** Schritte vom ältesten zum neuesten (höchstens `TON_HISTORY_MAX`); Rückgängig und Wiederholen wandern darin. */
  history: TonStep[];
  markers: TonMarker[];
  selection?: TonSelection;
};

export const TON_HISTORY_MAX = 20;
export const TON_MARKERS_MAX = 500;
