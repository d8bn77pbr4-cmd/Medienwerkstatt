import { create } from 'zustand';
import { BRUSH_MAX, BRUSH_MIN } from '../../domain/bild/brush';
import { DEFAULT_FONT } from '../../domain/bild/doc';
import type { GradientKind } from '../../domain/bild/gradient';
import { maskEdges, maskEmpty, type Edge, type Mask, type MaskMode } from '../../domain/bild/mask';
import type { TransformState } from '../../domain/bild/transform';
import type { AdjustmentType, Rect, ShapeKind, TextAlign, TextLayer } from '../../domain/bild/types';
import { useBild } from '../../state/bildStore';
import { fitView, type View } from './view';

export type BildTool = 'move' | 'marquee' | 'lasso' | 'wand' | 'brush' | 'eraser' | 'stamp' | 'fill' | 'text' | 'shape' | 'crop' | 'eyedropper' | 'hand' | 'zoom';
export type MarqueeShape = 'rect' | 'ellipse';
export type FillMode = 'fill' | 'gradient';
export type PaintOptions = { size: number; hardness: number; opacity: number; flow: number };
/** Sitzung „Frei transformieren“ (⌘T): Zustand beim Start, jetzt und ob das Seitenverhältnis bei Zahleneingaben gehalten wird. */
export type TransformSession = { layerId: string; kind: 'pixel' | 'text' | 'shape'; start: TransformState; cur: TransformState; keep: boolean };
export type TextOptions = { font: string; size: number; bold: boolean; italic: boolean; align: TextAlign; lineHeight: number };

/** Text in Bearbeitung: neue Ebene (`layerId` null) oder vorhandene; `draft` ist der aktuelle Stand im Eingabefeld. */
export type TextEdit = { layerId: string | null; draft: TextLayer };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const PAINT: PaintOptions = { size: 30, hardness: 0.8, opacity: 1, flow: 1 };

export interface BildUi {
  tool: BildTool;
  marquee: MarqueeShape;
  fillMode: FillMode;
  shapeKind: ShapeKind;
  brush: PaintOptions;
  eraser: PaintOptions;
  fill: { tolerance: number; contiguous: boolean; opacity: number };
  /** Zauberstab: Toleranz (0–255), „Benachbart“, „Alle Ebenen aufnehmen“. */
  wand: { tolerance: number; contiguous: boolean; sampleAll: boolean };
  /** Kopierstempel: Größe, Härte, Deckkraft; „Ausgerichtet“ hält den Versatz zwischen den Strichen. */
  stamp: PaintOptions & { aligned: boolean };
  /** Freistellen: „Ausgeschnittene Pixel löschen“. */
  cropDelete: boolean;
  /** Ebene, deren Maske gerade bearbeitet wird (Maskenminiatur gewählt), sonst `null`. */
  maskTarget: string | null;
  /** Ebene, deren Maske allein angezeigt wird (⌥-Klick auf die Miniatur). */
  maskSolo: string | null;
  transform: TransformSession | null;
  /** Direkte Korrektur (⌘L, ⌘M, ⌘U), die als Dialog offen ist. */
  adjustDialog: AdjustmentType | null;
  /** Quelle des Kopierstempels (⌥-Klick) in Dokumentkoordinaten. */
  stampSource: { x: number; y: number } | null;
  /** Dialog für Weiche Kante, Erweitern oder Verkleinern der Auswahl. */
  selectionDialog: 'feather' | 'grow' | 'shrink' | null;
  gradient: { kind: GradientKind; opacity: number };
  shape: { stroke: string | null; strokeWidth: number; radius: number };
  text: TextOptions;
  selectMode: MaskMode;
  /** Vorder- und Hintergrundfarbe (Hex). */
  fg: string;
  bg: string;
  /** Auswahl (Maske über das Dokument) samt Umriss für die Ameisen; nicht im Protokoll und nicht gespeichert. */
  selection: Mask | null;
  edges: Edge[] | null;
  view: View;
  viewport: { w: number; h: number };
  /** Freistellungsrahmen, solange das Werkzeug „Freistellen“ aktiv ist. */
  crop: Rect | null;
  editing: TextEdit | null;
  /** Leertaste gehalten: vorübergehend Hand. */
  spaceHand: boolean;
  shortcutsOpen: boolean;
  exportOpen: boolean;
  versionsOpen: boolean;
  colorTarget: 'fg' | 'bg' | null;
  notice: string | null;
  setTool(t: BildTool): void;
  /** ⇧M, ⇧G, ⇧U: zwischen den Werkzeugen einer Gruppe wechseln. */
  cycle(group: 'marquee' | 'fill' | 'shape'): void;
  setPaint(which: 'brush' | 'eraser' | 'stamp', patch: Partial<PaintOptions>): void;
  set<K extends 'fill' | 'gradient' | 'shape' | 'text' | 'wand' | 'stamp'>(key: K, patch: Partial<BildUi[K]>): void;
  setSelectMode(m: MaskMode): void;
  setColor(which: 'fg' | 'bg', hex: string): void;
  resetColors(): void;
  swapColors(): void;
  /** Auswahl setzen: eigener Protokollschritt (`label`), siehe `useBild.setSelection`. */
  setSelection(m: Mask | null, label?: string): void;
  setMaskTarget(id: string | null): void;
  setMaskSolo(id: string | null): void;
  setTransform(t: TransformSession | null): void;
  setAdjustDialog(t: AdjustmentType | null): void;
  setStampSource(p: { x: number; y: number } | null): void;
  setSelectionDialog(d: 'feather' | 'grow' | 'shrink' | null): void;
  setView(v: View): void;
  setViewport(vp: { w: number; h: number }): void;
  fit(doc: { width: number; height: number }): void;
  setCrop(r: Rect | null): void;
  setEditing(e: TextEdit | null): void;
  setSpaceHand(on: boolean): void;
  setShortcutsOpen(on: boolean): void;
  setExportOpen(on: boolean): void;
  setVersionsOpen(on: boolean): void;
  setColorTarget(t: 'fg' | 'bg' | null): void;
  showNotice(text: string | null): void;
  /** Neues Dokument: Auswahl, Freistellen und Bearbeitung zurücksetzen (Werkzeug und Farben bleiben wie in Photoshop). */
  resetForDoc(): void;
}

export const useBildUi = create<BildUi>()((set, get) => ({
  tool: 'brush',
  marquee: 'rect',
  fillMode: 'fill',
  shapeKind: 'rect',
  brush: { ...PAINT },
  eraser: { ...PAINT, hardness: 1 },
  fill: { tolerance: 32, contiguous: true, opacity: 1 },
  wand: { tolerance: 32, contiguous: true, sampleAll: false },
  stamp: { ...PAINT, hardness: 0.8, aligned: true },
  cropDelete: true,
  maskTarget: null,
  maskSolo: null,
  transform: null,
  adjustDialog: null,
  stampSource: null,
  selectionDialog: null,
  gradient: { kind: 'linear', opacity: 1 },
  shape: { stroke: null, strokeWidth: 4, radius: 0 },
  text: { font: DEFAULT_FONT, size: 72, bold: false, italic: false, align: 'left', lineHeight: 1.2 },
  selectMode: 'replace',
  fg: '#000000',
  bg: '#ffffff',
  selection: null,
  edges: null,
  view: { zoom: 1, x: 0, y: 0 },
  viewport: { w: 0, h: 0 },
  crop: null,
  editing: null,
  spaceHand: false,
  shortcutsOpen: false,
  exportOpen: false,
  versionsOpen: false,
  colorTarget: null,
  notice: null,

  setTool(t) {
    if (get().tool !== t) set({ tool: t, notice: null });
  },
  cycle(group) {
    const s = get();
    // Wie Photoshop: ⇧+Taste wählt immer das nächste Werkzeug der Gruppe (auch aus einem anderen Werkzeug heraus).
    if (group === 'marquee') set({ tool: 'marquee', marquee: s.marquee === 'rect' ? 'ellipse' : 'rect', notice: null });
    else if (group === 'fill') set({ tool: 'fill', fillMode: s.fillMode === 'fill' ? 'gradient' : 'fill', notice: null });
    else set({ tool: 'shape', shapeKind: s.shapeKind === 'rect' ? 'ellipse' : 'rect', notice: null });
  },
  setPaint(which, patch) {
    const cur = get()[which];
    const next = { ...cur, ...patch };
    next.size = clamp(Math.round(next.size), BRUSH_MIN, BRUSH_MAX);
    next.hardness = clamp(next.hardness, 0, 1);
    next.opacity = clamp(next.opacity, 0.01, 1);
    next.flow = clamp(next.flow, 0.01, 1);
    set({ [which]: next } as Partial<BildUi>);
  },
  set(key, patch) {
    set({ [key]: { ...get()[key], ...patch } } as Partial<BildUi>);
  },
  setSelectMode(m) {
    set({ selectMode: m });
  },
  setColor(which, hex) {
    set({ [which]: hex } as Partial<BildUi>);
  },
  resetColors() {
    set({ fg: '#000000', bg: '#ffffff' });
  },
  swapColors() {
    set({ fg: get().bg, bg: get().fg });
  },
  setSelection(m, label = 'Auswahl') {
    useBild.getState().setSelection(label, m);
  },
  setMaskTarget(id) {
    if (get().maskTarget !== id) set({ maskTarget: id });
  },
  setMaskSolo(id) {
    if (get().maskSolo !== id) set({ maskSolo: id });
  },
  setTransform(t) {
    set({ transform: t });
  },
  setAdjustDialog(t) {
    set({ adjustDialog: t });
  },
  setStampSource(p) {
    set({ stampSource: p });
  },
  setSelectionDialog(d) {
    set({ selectionDialog: d });
  },
  setView(v) {
    set({ view: v });
  },
  setViewport(vp) {
    const cur = get().viewport;
    if (cur.w !== vp.w || cur.h !== vp.h) set({ viewport: vp });
  },
  fit(doc) {
    set({ view: fitView({ w: doc.width, h: doc.height }, get().viewport) });
  },
  setCrop(r) {
    set({ crop: r });
  },
  setEditing(e) {
    set({ editing: e });
  },
  setSpaceHand(on) {
    if (get().spaceHand !== on) set({ spaceHand: on });
  },
  setShortcutsOpen(on) {
    set({ shortcutsOpen: on });
  },
  setExportOpen(on) {
    set({ exportOpen: on });
  },
  setVersionsOpen(on) {
    set({ versionsOpen: on });
  },
  setColorTarget(t) {
    set({ colorTarget: t });
  },
  showNotice(text) {
    set({ notice: text });
  },
  resetForDoc() {
    set({ crop: null, editing: null, spaceHand: false, notice: null, exportOpen: false, versionsOpen: false, shortcutsOpen: false, colorTarget: null, maskTarget: null, maskSolo: null, transform: null, adjustDialog: null, stampSource: null, selectionDialog: null });
  },
}));

// Die Maske bleibt nur Ziel, solange ihre Ebene aktiv ist und die Maske noch besteht.
useBild.subscribe((s) => {
  const id = useBildUi.getState().maskTarget;
  if (!id) return;
  const l = s.doc?.layers.find((x) => x.id === id);
  if (!l?.mask || s.doc?.activeLayerId !== id) useBildUi.setState({ maskTarget: null });
});

// Die Auswahl gehört zum Protokoll (`useBild`); hier liegt sie samt Umriss für die Ameisen.
useBild.subscribe((s, prev) => {
  if (s.selection === prev.selection) return;
  const m = s.selection;
  if (!m || maskEmpty(m)) useBildUi.setState({ selection: null, edges: null });
  else useBildUi.setState({ selection: m, edges: maskEdges(m) });
});
