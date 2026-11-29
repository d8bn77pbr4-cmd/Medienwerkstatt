import { create } from 'zustand';
import type { MotionProp } from '../../domain/motion/types';

/** Welche Eigenschaftszeilen eine Ebene in der Timeline zeigt: alle (aufgeklappt), nur die angegebenen (P, S, R, T, A) oder nur animierte (U). */
export type Shown = 'all' | 'animated' | MotionProp[];
export type KeyRef = { layerId: string; prop: MotionProp; t: number };

export interface MotionUi {
  selectedId: string | null;
  /** Zeit in ganzen Bildern. */
  time: number;
  playing: boolean;
  shown: Record<string, Shown>;
  selKeys: KeyRef[];
  /** Zählt hoch, wenn ein Bild fertig geladen ist (Neuzeichnen). */
  imagesRev: number;
  shortcutsOpen: boolean;
  exportOpen: boolean;
  versionsOpen: boolean;
  notice: string | null;
  select(id: string | null): void;
  setTime(t: number): void;
  setPlaying(on: boolean): void;
  setShown(id: string, s: Shown | null): void;
  setSelKeys(k: KeyRef[]): void;
  bumpImages(): void;
  setShortcutsOpen(on: boolean): void;
  setExportOpen(on: boolean): void;
  setVersionsOpen(on: boolean): void;
  showNotice(text: string | null): void;
  reset(): void;
}

const INIT = { selectedId: null, time: 0, playing: false, shown: {}, selKeys: [], shortcutsOpen: false, exportOpen: false, versionsOpen: false, notice: null };

export const useMotionUi = create<MotionUi>()((set, get) => ({
  ...INIT,
  imagesRev: 0,
  select: (id) => set({ selectedId: id, selKeys: [] }),
  setTime: (t) => (t !== get().time ? set({ time: t }) : undefined),
  setPlaying: (on) => set({ playing: on }),
  setShown: (id, s) => {
    const shown = { ...get().shown };
    if (s === null) delete shown[id];
    else shown[id] = s;
    set({ shown });
  },
  setSelKeys: (selKeys) => set({ selKeys }),
  bumpImages: () => set({ imagesRev: get().imagesRev + 1 }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setExportOpen: (exportOpen) => set({ exportOpen }),
  setVersionsOpen: (versionsOpen) => set({ versionsOpen }),
  showNotice: (notice) => set({ notice }),
  reset: () => set({ ...INIT }),
}));
