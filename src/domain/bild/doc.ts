import { TITLE_FONTS } from '../render/titles';
import { defaultAdjustment, sanitizeAdjustment } from './adjust';
import { isBlendMode } from './blend';
import { BILD_BACKGROUNDS, BILD_MAX_PIXELS, BILD_MAX_SIDE, type Adjustment, type AdjustmentLayer, type AdjustmentType, type BildDoc, type BildSetup, type Guide, type Layer, type LayerBase, type LayerMask, type LayerTransform, type PixelLayer, type Rect, type ShapeLayer, type TextLayer } from './types';

/** Kennung: Buchstaben, Ziffern, `-`, `_` (wird Dateiname `Ebenen/<id>.png`; Rust prüft dasselbe). */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const isLayerId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

const HEX = /^#[0-9a-fA-F]{6}$/;
const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Standardschrift für neue Textebenen (Systemschriften wie im Titel-Editor des Schnitts). */
export const BILD_FONTS = TITLE_FONTS;
export const DEFAULT_FONT = 'Helvetica Neue';

export function baseLayer(id: string, name: string, x = 0, y = 0): LayerBase {
  return { id, name, visible: true, locked: false, opacity: 1, blendMode: 'normal', mask: null, x, y };
}

export function newPixelLayer(id: string, name: string, width: number, height: number, x = 0, y = 0): PixelLayer {
  return { ...baseLayer(id, name, x, y), kind: 'pixel', width, height };
}

/** Einstellungsebene mit Standardwerten (oder gegebener Korrektur). */
export function newAdjustmentLayer(id: string, name: string, type: AdjustmentType, adjustment: Adjustment = defaultAdjustment(type)): AdjustmentLayer {
  return { ...baseLayer(id, name), kind: 'adjustment', adjustment };
}

/** Laufzeit-Schlüssel der Maske einer Ebene im Pixel-Speicher und im Protokoll (ein `.` kommt in Ebenen-IDs nicht vor). */
export const maskKey = (layerId: string): string => `${layerId}.mask`;
/** Datei der Maske relativ zum Projektordner. */
export const maskFile = (layerId: string): string => `Ebenen/${layerId}.mask.png`;

export function newTextLayer(id: string, name: string, x: number, y: number, o: Partial<TextLayer> = {}): TextLayer {
  return {
    ...baseLayer(id, name, x, y),
    kind: 'text',
    text: '',
    font: DEFAULT_FONT,
    size: 72,
    color: '#000000',
    align: 'left',
    bold: false,
    italic: false,
    lineHeight: 1.2,
    ...o,
  };
}

export function newShapeLayer(id: string, name: string, shape: ShapeLayer['shape'], r: Rect, o: Partial<ShapeLayer> = {}): ShapeLayer {
  return {
    ...baseLayer(id, name, Math.round(r.x), Math.round(r.y)),
    kind: 'shape',
    shape,
    width: Math.max(1, Math.round(r.w)),
    height: Math.max(1, Math.round(r.h)),
    fill: '#000000',
    stroke: null,
    strokeWidth: 0,
    radius: 0,
    ...o,
  };
}

/** Neues Dokument: Größe, Auflösung und Hintergrund wie gewählt, darauf eine leere Pixelebene „Ebene 1“. */
export function newBildDoc(setup: BildSetup, layerId: string): BildDoc {
  const layer = newPixelLayer(layerId, 'Ebene 1', setup.width, setup.height);
  return { version: 1, width: setup.width, height: setup.height, ppi: setup.ppi, background: setup.background, layers: [layer], activeLayerId: layer.id };
}

/** Name für eine neue Ebene: „Ebene 2“, „Ebene 3“ … (nächste freie Zahl). */
export function nextLayerName(doc: BildDoc, base = 'Ebene'): string {
  let n = 1;
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)$`);
  for (const l of doc.layers) {
    const m = re.exec(l.name);
    if (m) n = Math.max(n, Number(m[1]) + 1);
  }
  return `${base} ${n}`;
}

/** Name einer Textebene wie in Photoshop: ihre erste Zeile (gekürzt). */
export function textLayerName(text: string): string {
  const first = text.split('\n').map((l) => l.trim()).find((l) => l !== '') ?? '';
  return first.length > 40 ? `${first.slice(0, 39)}…` : first || 'Text';
}

/** „Ebene 1 Kopie“, „Ebene 1 Kopie 2“ … */
export function copyName(doc: BildDoc, name: string): string {
  const stem = name.replace(/ Kopie( \d+)?$/, '');
  const taken = new Set(doc.layers.map((l) => l.name));
  if (!taken.has(`${stem} Kopie`)) return `${stem} Kopie`;
  for (let i = 2; ; i++) if (!taken.has(`${stem} Kopie ${i}`)) return `${stem} Kopie ${i}`;
}

export const layerById = (doc: BildDoc, id: string | null | undefined): Layer | null => (id ? doc.layers.find((l) => l.id === id) ?? null : null);
export const activeLayer = (doc: BildDoc): Layer | null => layerById(doc, doc.activeLayerId);
export const layerIndex = (doc: BildDoc, id: string): number => doc.layers.findIndex((l) => l.id === id);

/** Fügt `layer` über der aktiven Ebene ein (ohne aktive: ganz oben) und macht sie aktiv. */
export function addLayer(doc: BildDoc, layer: Layer, aboveId: string | null = doc.activeLayerId): BildDoc {
  const i = aboveId ? layerIndex(doc, aboveId) : -1;
  const at = i < 0 ? doc.layers.length : i + 1;
  const layers = [...doc.layers.slice(0, at), layer, ...doc.layers.slice(at)];
  return { ...doc, layers, activeLayerId: layer.id };
}

/** Entfernt die Ebene; aktiv wird die darunter (sonst die darüber). Die letzte Ebene bleibt nicht stehen: ein Dokument darf leer sein. */
export function removeLayer(doc: BildDoc, id: string): BildDoc {
  const i = layerIndex(doc, id);
  if (i < 0) return doc;
  const layers = doc.layers.filter((l) => l.id !== id);
  const next = layers[Math.max(0, i - 1)] ?? null;
  return { ...doc, layers, activeLayerId: doc.activeLayerId === id ? (next?.id ?? null) : doc.activeLayerId };
}

/** Verschiebt die Ebene auf Index `to` (0 = unten). */
export function moveLayer(doc: BildDoc, id: string, to: number): BildDoc {
  const from = layerIndex(doc, id);
  if (from < 0) return doc;
  const target = clamp(Math.round(to), 0, doc.layers.length - 1);
  if (target === from) return doc;
  const layers = [...doc.layers];
  const [l] = layers.splice(from, 1);
  layers.splice(target, 0, l);
  return { ...doc, layers };
}

/** Ändert Felder einer Ebene (gleiche Art); unverändert = dasselbe Dokument. */
export function updateLayer<L extends Layer>(doc: BildDoc, id: string, patch: Partial<L>): BildDoc {
  let changed = false;
  const layers = doc.layers.map((l) => {
    if (l.id !== id) return l;
    const next = { ...l, ...patch } as Layer;
    changed = (Object.keys(patch) as (keyof Layer)[]).some((k) => next[k] !== l[k]);
    return changed ? next : l;
  });
  return changed ? { ...doc, layers } : doc;
}

export function setActive(doc: BildDoc, id: string | null): BildDoc {
  if (doc.activeLayerId === id || (id !== null && layerIndex(doc, id) < 0)) return doc;
  return { ...doc, activeLayerId: id };
}

/** Rahmen einer Ebene im Dokument (Text: ohne gemessene Breite nur Höhe; Breite liefert das Layout). */
export function layerRect(l: Layer, textWidth = 0): Rect {
  if (l.kind === 'adjustment') return { x: l.x, y: l.y, w: 0, h: 0 };
  if (l.kind === 'text') {
    const lines = Math.max(1, l.text.split('\n').length);
    const h = l.size * l.lineHeight * lines;
    const left = l.align === 'center' ? l.x - textWidth / 2 : l.align === 'right' ? l.x - textWidth : l.x;
    return { x: left, y: l.y, w: textWidth, h };
  }
  return { x: l.x, y: l.y, w: l.width, h: l.height };
}

// ---------- Prüfen beim Laden ----------

function base(raw: Record<string, unknown>): LayerBase | null {
  if (!isLayerId(raw.id)) return null;
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name.slice(0, 120) : 'Ebene',
    visible: raw.visible !== false,
    locked: raw.locked === true,
    opacity: clamp(finite(raw.opacity, 1), 0, 1),
    blendMode: isBlendMode(raw.blendMode) ? raw.blendMode : 'normal',
    mask: cleanMask(raw.mask),
    x: finite(raw.x, 0),
    y: finite(raw.y, 0),
  };
}

function cleanMask(raw: unknown): LayerMask | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const w = m.w;
  const h = m.h;
  if (typeof w !== 'number' || typeof h !== 'number' || !Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > BILD_MAX_SIDE || h > BILD_MAX_SIDE) return null;
  return { enabled: m.enabled !== false, ox: Math.round(finite(m.ox, 0)), oy: Math.round(finite(m.oy, 0)), w, h };
}

function cleanTransform(raw: unknown): LayerTransform | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>;
  const sx = clamp(finite(t.sx, 1), -100, 100);
  const sy = clamp(finite(t.sy, 1), -100, 100);
  const rot = clamp(finite(t.rot, 0), -3600, 3600);
  if (sx === 1 && sy === 1 && rot === 0) return undefined;
  return { sx: sx === 0 ? 1 : sx, sy: sy === 0 ? 1 : sy, rot };
}

const posInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= BILD_MAX_SIDE;

function sanitizeLayer(raw: unknown): Layer | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const b = base(r);
  if (!b) return null;
  if (r.kind === 'pixel') {
    if (!posInt(r.width) || !posInt(r.height)) return null;
    return { ...b, kind: 'pixel', width: r.width, height: r.height };
  }
  if (r.kind === 'adjustment') {
    const adjustment = sanitizeAdjustment(r.adjustment);
    return adjustment ? { ...b, kind: 'adjustment', adjustment } : null;
  }
  if (r.kind === 'text') {
    const tf = cleanTransform(r.tf);
    return {
      ...b,
      ...(tf ? { tf } : {}),
      kind: 'text',
      text: typeof r.text === 'string' ? r.text : '',
      font: typeof r.font === 'string' && r.font.trim() !== '' ? r.font : DEFAULT_FONT,
      size: clamp(finite(r.size, 72), 1, 2000),
      color: isHex(r.color) ? r.color : '#000000',
      align: r.align === 'center' || r.align === 'right' ? r.align : 'left',
      bold: r.bold === true,
      italic: r.italic === true,
      lineHeight: clamp(finite(r.lineHeight, 1.2), 0.5, 4),
    };
  }
  if (r.kind === 'shape') {
    if (!posInt(r.width) || !posInt(r.height)) return null;
    const tf = cleanTransform(r.tf);
    return {
      ...b,
      ...(tf ? { tf } : {}),
      kind: 'shape',
      shape: r.shape === 'ellipse' ? 'ellipse' : 'rect',
      width: r.width,
      height: r.height,
      fill: isHex(r.fill) ? r.fill : null,
      stroke: isHex(r.stroke) ? r.stroke : null,
      strokeWidth: clamp(finite(r.strokeWidth, 0), 0, 500),
      radius: clamp(finite(r.radius, 0), 0, BILD_MAX_SIDE),
    };
  }
  return null;
}

/**
 * Geladenes Dokument prüfen und bereinigen. `null`, wenn es unbrauchbar ist (falsche Version, Größe außerhalb der Grenzen,
 * keine Ebenenliste). Einzelne kaputte Ebenen und doppelte IDs fallen weg; unbekannte Felder werden nicht übernommen.
 */
export function sanitizeBildDoc(raw: unknown): BildDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || !posInt(r.width) || !posInt(r.height) || r.width * r.height > BILD_MAX_PIXELS) return null;
  if (!Array.isArray(r.layers)) return null;
  const seen = new Set<string>();
  const layers: Layer[] = [];
  for (const x of r.layers) {
    const l = sanitizeLayer(x);
    if (!l || seen.has(l.id)) continue;
    seen.add(l.id);
    layers.push(l);
  }
  const background = BILD_BACKGROUNDS.find((b) => b === r.background) ?? 'white';
  const active = typeof r.activeLayerId === 'string' && seen.has(r.activeLayerId) ? r.activeLayerId : (layers[layers.length - 1]?.id ?? null);
  const doc: BildDoc = { version: 1, width: r.width, height: r.height, ppi: clamp(finite(r.ppi, 72), 1, 1200), background, layers, activeLayerId: active };
  if (Array.isArray(r.guides)) {
    const guides = (r.guides as Partial<Guide>[]).filter((g) => g && (g.axis === 'x' || g.axis === 'y') && Number.isFinite(g.pos)).map((g) => ({ axis: g.axis!, pos: g.pos! }));
    if (guides.length) doc.guides = guides;
  }
  return doc;
}
