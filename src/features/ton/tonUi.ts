import { create } from 'zustand';
import type { EffectKind } from '../../domain/ton/effects';
import type { FadeCurve as FadeCurveName } from '../../domain/ton/pcm';
import type { Pcm } from '../../domain/ton/wav';
import type { TonSelection } from '../../domain/ton/types';

export interface TonUi {
  /** Auswahl in Sekunden (wird beim Loslassen ins Dokument übernommen). */
  selection: TonSelection | null;
  /** Schreibmarke (Cursor) und Abspielposition in Sekunden. */
  cursor: number;
  /** Sichtbarer Ausschnitt in Sekunden. */
  viewStart: number;
  viewSpan: number;
  playing: boolean;
  shortcutsOpen: boolean;
  exportOpen: boolean;
  versionsOpen: boolean;
  effect: EffectKind | null;
  curve: FadeCurveName;
  /** Zwischenablage (Ausschneiden/Kopieren). */
  clip: Pcm | null;
  /** Läuft gerade eine Arbeit (Datei lesen, Effekt rendern)? Text für die Statuszeile. */
  busy: string | null;
  notice: string | null;
  /** Zählt hoch, wenn die aktuelle WAV geladen ist (Neuzeichnen, Analyse). */
  pcmRev: number;
  set(p: Partial<TonUi>): void;
  reset(): void;
}

const INIT = {
  selection: null,
  cursor: 0,
  viewStart: 0,
  viewSpan: 10,
  playing: false,
  shortcutsOpen: false,
  exportOpen: false,
  versionsOpen: false,
  effect: null,
  curve: 'linear' as FadeCurveName,
  clip: null,
  busy: null,
  notice: null,
};

export const useTonUi = create<TonUi>()((set) => ({
  ...INIT,
  pcmRev: 0,
  set: (p) => set(p),
  reset: () => set({ ...INIT }),
}));
