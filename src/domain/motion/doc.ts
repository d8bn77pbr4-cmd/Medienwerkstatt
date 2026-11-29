import { EASES } from '../timeline/keyframes';
import type { Keyframe } from '../timeline/types';
import {
  MOTION_MAX_FPS,
  MOTION_MAX_FRAMES,
  MOTION_MAX_LAYERS,
  MOTION_MAX_SIDE,
  MOTION_PROPS,
  PROP_RANGE,
  type ImageLayer,
  type LayerBase,
  type MotionDoc,
  type MotionLayer,
  type MotionProp,
  type MotionSetup,
  type ShapeLayer,
  type SolidLayer,
  type TextLayer,
} from './types';

export type MotionTemplate = { id: string; label: string; width: number; height: number; fps: number; seconds: number };
export const MOTION_TEMPLATES: readonly MotionTemplate[] = [
  { id: 'bauchbinde', label: 'Bauchbinde', width: 1920, height: 1080, fps: 25, seconds: 5 },
  { id: 'intro', label: 'Intro', width: 1920, height: 1080, fps: 25, seconds: 10 },
  { id: 'story', label: 'Story', width: 1080, height: 1920, fps: 30, seconds: 10 },
];

export const templateLabel = (t: MotionTemplate) => `${t.label} · ${t.width}×${t.height} · ${t.fps} fps · ${t.seconds} s`;
/** „1920×1080 · 25 fps · 5 s“ für die Projektübersicht. */
export const motionSizeLabel = (s: MotionSetup) => `${s.width}×${s.height} · ${s.fps} fps · ${Math.round((s.durationFrames / s.fps) * 10) / 10} s`;

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const HEX = /^#[0-9a-f]{6}$/i;
const color = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);

/** Eigene Größe, Bildrate und Länge prüfen. */
export function checkMotionSize(width: number, height: number, fps: number, seconds: number): { ok: true } | { ok: false; error: string } {
  if (!isInt(width) || !isInt(height) || width < 1 || height < 1) return { ok: false, error: 'Breite und Höhe sind ganze Pixel ab 1.' };
  if (width > MOTION_MAX_SIDE || height > MOTION_MAX_SIDE) return { ok: false, error: `Höchstens ${MOTION_MAX_SIDE.toLocaleString('de-DE')} Pixel je Seite.` };
  if (!isInt(fps) || fps < 1 || fps > MOTION_MAX_FPS) return { ok: false, error: `Die Bildrate liegt zwischen 1 und ${MOTION_MAX_FPS} fps.` };
  if (!isNum(seconds) || seconds <= 0 || Math.round(seconds * fps) > MOTION_MAX_FRAMES) return { ok: false, error: 'Die Länge muss über 0 s liegen und darf höchstens 40 Minuten betragen.' };
  return { ok: true };
}

export const setupOf = (t: MotionTemplate, background: string | null): MotionSetup => ({ width: t.width, height: t.height, fps: t.fps, durationFrames: Math.round(t.seconds * t.fps), background });

/** Gespeicherte Einstellungen eines Motion-Projekts bereinigen (`null`, wenn unbrauchbar). */
export function motionSetupOf(raw: unknown): MotionSetup | null {
  const s = raw as Partial<MotionSetup> | null;
  if (!s || typeof s !== 'object') return null;
  const { width, height, fps, durationFrames } = s;
  if (!isInt(width) || !isInt(height) || !isInt(fps) || !isInt(durationFrames)) return null;
  if (!checkMotionSize(width, height, fps, durationFrames / fps).ok || durationFrames < 1) return null;
  return { width, height, fps, durationFrames, background: typeof s.background === 'string' && HEX.test(s.background) ? s.background.toLowerCase() : null };
}

export const newMotionDoc = (s: MotionSetup): MotionDoc => ({ version: 1, ...s, layers: [] });

function baseLayer(doc: MotionSetup, id: string, name: string, extra: Partial<Record<MotionProp, number>> = {}): LayerBase {
  return {
    id,
    name,
    visible: true,
    locked: false,
    inFrame: 0,
    outFrame: doc.durationFrames,
    props: { anchorX: 0, anchorY: 0, posX: doc.width / 2, posY: doc.height / 2, scale: 100, rotation: 0, opacity: 100, chars: 100, ...extra },
    keyframes: {},
  };
}

export const newTextLayer = (doc: MotionSetup, id: string): TextLayer => ({
  ...baseLayer(doc, id, 'Text'),
  kind: 'text',
  text: 'Text',
  size: Math.max(8, Math.round(Math.min(doc.width, doc.height) / 10)),
  color: '#ffffff',
  bold: true,
});
export const newShapeLayer = (doc: MotionSetup, id: string, shape: 'rect' | 'ellipse'): ShapeLayer => {
  const w = Math.max(2, Math.round(Math.min(doc.width, doc.height) / 3));
  return { ...baseLayer(doc, id, shape === 'rect' ? 'Rechteck' : 'Ellipse'), kind: 'shape', shape, w: shape === 'rect' ? Math.round(w * 1.5) : w, h: w, fill: '#ff5a5f', stroke: null, strokeWidth: 4, radius: 0 };
};
export const newSolidLayer = (doc: MotionSetup, id: string): SolidLayer => ({ ...baseLayer(doc, id, 'Fläche'), kind: 'solid', color: '#2a6df4', w: doc.width, h: doc.height });
export function newImageLayer(doc: MotionSetup, id: string, file: string, name: string, w: number, h: number): ImageLayer {
  const k = Math.min(1, doc.width / w, doc.height / h);
  return { ...baseLayer(doc, id, name), kind: 'image', file, w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

function sanitizeKeys(raw: unknown): Keyframe[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Keyframe[] = [];
  for (const k of raw as Partial<Keyframe>[]) {
    if (!k || !isInt(k.t) || k.t < 0 || !isNum(k.v) || !EASES.includes(k.ease as Keyframe['ease'])) continue;
    out.push({ t: k.t, v: k.v, ease: k.ease as Keyframe['ease'] });
  }
  out.sort((a, b) => a.t - b.t);
  const unique = out.filter((k, i) => i === 0 || k.t !== out[i - 1].t);
  return unique.length ? unique : undefined;
}

const clampProp = (p: MotionProp, v: number) => Math.min(PROP_RANGE[p].max, Math.max(PROP_RANGE[p].min, v));
const str = (v: unknown, fallback: string, max = 200) => (typeof v === 'string' ? v.slice(0, max) : fallback);
const size = (v: unknown, fallback: number) => (isNum(v) && v >= 1 && v <= 40000 ? v : fallback);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function sanitizeLayer(raw: unknown, doc: MotionSetup): MotionLayer | null {
  const l = raw as Partial<MotionLayer> & Record<string, unknown>;
  if (!l || typeof l !== 'object' || typeof l.id !== 'string' || !ID.test(l.id)) return null;
  const base = baseLayer(doc, l.id, str(l.name, 'Ebene', 80));
  const inFrame = isInt(l.inFrame) ? Math.min(Math.max(0, l.inFrame), doc.durationFrames - 1) : 0;
  const outFrame = isInt(l.outFrame) ? Math.min(doc.durationFrames, Math.max(inFrame + 1, l.outFrame)) : doc.durationFrames;
  const props = { ...base.props };
  const rawProps = (l.props ?? {}) as Record<string, unknown>;
  const keyframes: LayerBase['keyframes'] = {};
  const rawKeys = (l.keyframes ?? {}) as Record<string, unknown>;
  for (const p of MOTION_PROPS) {
    if (isNum(rawProps[p])) props[p] = clampProp(p, rawProps[p] as number);
    const ks = sanitizeKeys(rawKeys[p]);
    if (ks) keyframes[p] = ks.map((k) => ({ ...k, v: clampProp(p, k.v) }));
  }
  const common = { ...base, visible: l.visible !== false, locked: l.locked === true, inFrame, outFrame, props, keyframes };
  const r = l as Record<string, unknown>;
  switch (l.kind) {
    case 'text':
      return { ...common, kind: 'text', text: str(r.text, '', 2000), size: size(r.size, 48), color: color(r.color, '#ffffff'), bold: r.bold === true };
    case 'shape':
      return {
        ...common,
        kind: 'shape',
        shape: r.shape === 'ellipse' ? 'ellipse' : 'rect',
        w: size(r.w, 200),
        h: size(r.h, 200),
        fill: color(r.fill, '#ff5a5f'),
        stroke: typeof r.stroke === 'string' && HEX.test(r.stroke) ? r.stroke.toLowerCase() : null,
        strokeWidth: isNum(r.strokeWidth) ? Math.min(500, Math.max(0, r.strokeWidth)) : 4,
        radius: isNum(r.radius) ? Math.min(5000, Math.max(0, r.radius)) : 0,
      };
    case 'image':
      return typeof r.file === 'string' && /^Bilder\/[A-Za-z0-9_-]+\.(png|jpe?g)$/i.test(r.file) ? { ...common, kind: 'image', file: r.file, w: size(r.w, 100), h: size(r.h, 100) } : null;
    case 'solid':
      return { ...common, kind: 'solid', color: color(r.color, '#2a6df4'), w: size(r.w, doc.width), h: size(r.h, doc.height) };
    default:
      return null;
  }
}

/** Gespeichertes Dokument prüfen und bereinigen; `null`, wenn es kein Motion-Dokument ist. */
export function sanitizeMotionDoc(raw: unknown): MotionDoc | null {
  const d = raw as Partial<MotionDoc> | null;
  if (!d || typeof d !== 'object' || d.version !== 1) return null;
  const setup = motionSetupOf(d);
  if (!setup || !Array.isArray(d.layers)) return null;
  const seen = new Set<string>();
  const layers: MotionLayer[] = [];
  for (const r of d.layers.slice(0, MOTION_MAX_LAYERS)) {
    const l = sanitizeLayer(r, setup);
    if (l && !seen.has(l.id)) {
      seen.add(l.id);
      layers.push(l);
    }
  }
  return { version: 1, ...setup, layers };
}
