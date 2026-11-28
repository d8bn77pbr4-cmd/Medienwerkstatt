import { create } from 'zustand';
import type { Panel } from '../../domain/chef/types';
import type { AnimParam, TrackId } from '../../domain/timeline/types';
import type { KeyRef } from '../../domain/timeline/ops';
import { DEFAULT_PX_PER_SEC, MAX_PX_PER_SEC, MIN_PX_PER_SEC } from './timelineCanvas';

export type Tool = 'select' | 'razor' | 'ripple' | 'roll' | 'hand';
export type InspectorTab = 'clip' | 'farbe' | 'titel' | 'sequenz';
export type MonitorId = 'source' | 'program';
export type LeftTab = 'medien' | 'effekte';
export type { Panel };

/** Welcher Inspektor-Reiter zu einem Werkzeug-Bereich des Chefs gehört (`tool.panel`). */
const TAB_FOR_PANEL: Partial<Record<Panel, InspectorTab>> = { audio: 'clip', farbe: 'farbe', export: 'sequenz' };

/** Bedienzustand der Werkstatt (nicht gespeichert, kein Verlauf). */
export interface WerkstattUi {
  tool: Tool;
  snapping: boolean;
  selection: string[];
  /** Gewählte Überblendung (schließt eine Clip-Auswahl aus). */
  transitionSel: string | null;
  targets: { video: TrackId; audio: TrackId };
  /** Zoom in Pixeln je Sekunde, Verschiebung in Bildern. */
  pxPerSec: number;
  scroll: number;
  timelineWidth: number;
  activeMonitor: MonitorId;
  sourceMarks: { in: number | null; out: number | null };
  inspectorTab: InspectorTab;
  /** Vorher/Nachher: Farbkorrektur des gewählten Clips in der Vorschau aus. */
  colorBypass: boolean;
  shortcutsOpen: boolean;
  /** Export-Blatt (⌘M) offen. */
  exportOpen: boolean;
  /** Abgabe-Blatt offen. */
  submitOpen: boolean;
  /** „Chef ansehen lassen (ohne Punkte)“ läuft bzw. ist offen (freies Projekt). */
  practiceOpen: boolean;
  /** Sprungziel (z. B. „So behebst du es“ aus dem Protokoll); `n` zählt hoch, damit gleiche Ziele erneut wirken. */
  focusRequest: { panel: Panel; n: number } | null;
  notice: string | null;
  /** Gewähltes Medium in der Medienbibliothek (⌘I zeigt seine Medien-Info). */
  binSelection: string | null;
  /** Medium, dessen „Medien-Info“ offen ist. */
  mediaInfoId: string | null;
  /** Gewählte Keyframes in den Effekteinstellungen (ein Clip; ⌫ löscht sie, F9 = Easy Ease). */
  kfSel: { clipId: string; keys: KeyRef[] } | null;
  /** Gewählter Abschnitt zwischen zwei Keyframes: Wertänderungen setzen beide Ränder. */
  kfSection: { clipId: string; param: AnimParam; from: number; to: number } | null;

  /** Linke Leiste: Medienbibliothek oder Effekte. */
  leftTab: LeftTab;
  /** Zählt hoch, wenn die Suche im Bedienfeld „Effekte“ den Fokus bekommen soll (`/`, ⌘F). */
  effectsSearch: number;
  /** Auswahl im Bedienfeld „Effekte“ (Kennung des Eintrags). */
  effectSel: string | null;

  setLeftTab(t: LeftTab): void;
  requestEffectsSearch(): void;
  selectEffect(id: string | null): void;
  setTool(t: Tool): void;
  toggleSnapping(): void;
  select(ids: string[], mode?: 'replace' | 'add'): void;
  clearSelection(): void;
  selectTransition(id: string | null): void;
  setTarget(kind: 'video' | 'audio', id: TrackId): void;
  setZoom(pxPerSec: number, scroll?: number): void;
  setScroll(scroll: number): void;
  setTimelineWidth(w: number): void;
  setActiveMonitor(m: MonitorId): void;
  setSourceMarks(m: { in: number | null; out: number | null }): void;
  setInspectorTab(t: InspectorTab): void;
  setColorBypass(on: boolean): void;
  setShortcutsOpen(open: boolean): void;
  setExportOpen(open: boolean): void;
  setSubmitOpen(open: boolean): void;
  setPracticeOpen(open: boolean): void;
  /** Springt zum Bereich `panel` ('audio' | 'farbe' | 'export' | 'timeline' | 'medien'). */
  focusPanel(panel: Panel): void;
  showNotice(text: string | null): void;
  selectMedia(id: string | null): void;
  openMediaInfo(id: string | null): void;
  /** Keyframes wählen: ersetzen oder (⇧) hinzufügen/abwählen. Hebt einen gewählten Abschnitt auf. */
  selectKeys(clipId: string, keys: KeyRef[], mode?: 'replace' | 'toggle'): void;
  selectSection(s: WerkstattUi['kfSection']): void;
  /** Keyframe-Auswahl und Abschnitt aufheben. */
  clearKeys(): void;
  /** Sprungziel erledigt. */
  clearFocusRequest(): void;
  /** Neues Projekt: Auswahl, Marken, Ansicht und Hinweise zurücksetzen (Werkzeug, Einrasten und ein offenes Sprungziel bleiben). */
  resetForProject(): void;
  reset(): void;
}

const initial = () => ({
  tool: 'select' as Tool,
  snapping: true,
  selection: [] as string[],
  transitionSel: null as string | null,
  targets: { video: 'V1', audio: 'A1' },
  pxPerSec: DEFAULT_PX_PER_SEC,
  scroll: 0,
  timelineWidth: 0,
  activeMonitor: 'program' as MonitorId,
  sourceMarks: { in: null, out: null },
  inspectorTab: 'clip' as InspectorTab,
  colorBypass: false,
  shortcutsOpen: false,
  exportOpen: false,
  submitOpen: false,
  practiceOpen: false,
  focusRequest: null,
  notice: null,
  binSelection: null as string | null,
  mediaInfoId: null as string | null,
  kfSel: null as WerkstattUi['kfSel'],
  kfSection: null as WerkstattUi['kfSection'],
  leftTab: 'medien' as LeftTab,
  effectsSearch: 0,
  effectSel: null as string | null,
});

const NO_KEYS = { kfSel: null, kfSection: null };

export const useWerkstatt = create<WerkstattUi>()((set, get) => ({
  ...initial(),
  setLeftTab: (leftTab) => (leftTab !== get().leftTab ? set({ leftTab }) : undefined),
  requestEffectsSearch: () => set({ leftTab: 'effekte', effectsSearch: get().effectsSearch + 1 }),
  selectEffect: (effectSel) => (effectSel !== get().effectSel ? set({ effectSel }) : undefined),
  setTool: (tool) => set({ tool }),
  toggleSnapping: () => set({ snapping: !get().snapping }),
  select: (ids, mode = 'replace') => {
    if (mode === 'replace') return set({ selection: [...new Set(ids)], transitionSel: null, ...NO_KEYS });
    const cur = new Set(get().selection);
    // ⇧: hinzufügen; sind alle schon gewählt, abwählen
    if (ids.length && ids.every((id) => cur.has(id))) for (const id of ids) cur.delete(id);
    else for (const id of ids) cur.add(id);
    set({ selection: [...cur], transitionSel: null, ...NO_KEYS });
  },
  clearSelection: () =>
    get().selection.length || get().transitionSel || get().kfSel || get().kfSection ? set({ selection: [], transitionSel: null, ...NO_KEYS }) : undefined,
  selectTransition: (id) => set({ transitionSel: id, selection: [], ...NO_KEYS, ...(id ? { inspectorTab: 'clip' as InspectorTab } : {}) }),
  setTarget: (kind, id) => set({ targets: { ...get().targets, [kind]: id } }),
  setZoom: (pxPerSec, scroll) =>
    set({ pxPerSec: Math.min(MAX_PX_PER_SEC, Math.max(MIN_PX_PER_SEC, pxPerSec)), ...(scroll !== undefined ? { scroll: Math.max(0, scroll) } : {}) }),
  setScroll: (scroll) => set({ scroll: Math.max(0, scroll) }),
  setTimelineWidth: (timelineWidth) => (timelineWidth !== get().timelineWidth ? set({ timelineWidth }) : undefined),
  setActiveMonitor: (activeMonitor) => (activeMonitor !== get().activeMonitor ? set({ activeMonitor }) : undefined),
  setSourceMarks: (sourceMarks) => set({ sourceMarks }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab, colorBypass: inspectorTab === 'farbe' ? get().colorBypass : false }),
  setColorBypass: (colorBypass) => set({ colorBypass }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setExportOpen: (exportOpen) => set({ exportOpen }),
  setSubmitOpen: (submitOpen) => set({ submitOpen }),
  setPracticeOpen: (practiceOpen) => set({ practiceOpen }),
  focusPanel: (panel) => {
    const tab = TAB_FOR_PANEL[panel];
    set({ focusRequest: { panel, n: (get().focusRequest?.n ?? 0) + 1 }, ...(tab ? { inspectorTab: tab } : {}) });
  },
  showNotice: (notice) => set({ notice }),
  selectMedia: (binSelection) => (binSelection !== get().binSelection ? set({ binSelection }) : undefined),
  openMediaInfo: (mediaInfoId) => set({ mediaInfoId, ...(mediaInfoId ? { binSelection: mediaInfoId } : {}) }),
  selectKeys: (clipId, keys, mode = 'replace') => {
    const cur = get().kfSel;
    const same = (a: KeyRef, b: KeyRef) => a.param === b.param && a.t === b.t;
    if (mode === 'replace' || !cur || cur.clipId !== clipId) return set({ kfSel: keys.length ? { clipId, keys } : null, kfSection: null });
    const next = [...cur.keys];
    for (const k of keys) {
      const i = next.findIndex((x) => same(x, k));
      if (i >= 0) next.splice(i, 1);
      else next.push(k);
    }
    set({ kfSel: next.length ? { clipId, keys: next } : null, kfSection: null });
  },
  selectSection: (kfSection) => set({ kfSection, kfSel: null }),
  clearKeys: () => (get().kfSel || get().kfSection ? set(NO_KEYS) : undefined),
  clearFocusRequest: () => (get().focusRequest ? set({ focusRequest: null }) : undefined),
  resetForProject: () => {
    const { tool, snapping, focusRequest, inspectorTab, pxPerSec, leftTab } = get();
    set({ ...initial(), tool, snapping, focusRequest, inspectorTab, pxPerSec, leftTab });
  },
  reset: () => set(initial()),
}));

/** Nur für Tests. */
export function resetWerkstattForTests(): void {
  useWerkstatt.getState().reset();
}
