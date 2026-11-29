import { ADJUSTMENT_LABELS, applyAdjustment } from '../../domain/bild/adjust';
import { activeLayer, addLayer, layerById, maskKey, newAdjustmentLayer, nextLayerName, updateLayer } from '../../domain/bild/doc';
import { unionOf } from '../../domain/bild/grow';
import type { PixelPatch } from '../../domain/bild/history';
import { maskForLayer } from '../../domain/bild/mask';
import { applyMatrix, around, boundsOf, boxCenter, contentBounds, rectCorners, startTransform, stateChanged, stateMatrix, toLayerTransform, type TransformState } from '../../domain/bild/transform';
import { BILD_MAX_PIXELS, BILD_MAX_SIDE, type Adjustment, type AdjustmentType, type BildDoc, type Layer, type LayerMask, type Rect } from '../../domain/bild/types';
import { uuid } from '../../domain/uuid';
import { bildPixels, useBild } from '../../state/bildStore';
import { fillGray } from '../../state/bildPixels';
import { useBildUi } from './bildUi';
import { fullOf, LOCKED, paintTarget } from './paint';
import { compositor, invalidate } from './runtime';

const store = () => useBild.getState();
const ui = () => useBildUi.getState();
const docOf = (): BildDoc | null => store().doc;

// ---------- Einstellungsebenen ----------

/** Rechteck, das die Maske einer Ebene abdeckt: Ebene und Dokument. */
function maskRectFor(l: Layer, doc: BildDoc): Rect {
  const b = compositor().baseBounds(l);
  const docRect = { x: 0, y: 0, w: doc.width, h: doc.height };
  const u = unionOf({ x: Math.floor(b.x), y: Math.floor(b.y), w: Math.ceil(b.w) + 1, h: Math.ceil(b.h) + 1 }, docRect);
  return u.w > BILD_MAX_SIDE || u.h > BILD_MAX_SIDE || u.w * u.h > BILD_MAX_PIXELS ? docRect : u;
}

export type MaskKind = 'white' | 'black' | 'selection';

/** Legt die Maske der Ebene im Pixel-Speicher an und gibt die Ebene mit `mask` zurück. */
function buildMask(doc: BildDoc, l: Layer, kind: MaskKind): Layer {
  const r = maskRectFor(l, doc);
  const px = bildPixels();
  const key = maskKey(l.id);
  const sel = ui().selection;
  if (kind === 'selection' && sel) {
    px.create(key, r.w, r.h);
    const vals = maskForLayer(sel, r.x, r.y, r.w, r.h);
    const d = new Uint8ClampedArray(r.w * r.h * 4);
    for (let i = 0; i < vals.length; i++) {
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = vals[i];
      d[i * 4 + 3] = 255;
    }
    px.write(key, fullOf(r), d);
  } else fillGray(px, key, r.w, r.h, kind === 'black' ? 0 : 255);
  const mask: LayerMask = { enabled: true, ox: r.x - l.x, oy: r.y - l.y, w: r.w, h: r.h };
  return { ...l, mask };
}

const replaceLayer = (doc: BildDoc, l: Layer): BildDoc => ({ ...doc, layers: doc.layers.map((x) => (x.id === l.id ? l : x)) });

/** Neue Einstellungsebene über der aktiven (mit Auswahl: mit Maske aus der Auswahl, wie Photoshop). */
export function addAdjustmentLayer(type: AdjustmentType, initial?: Adjustment): void {
  const doc = docOf();
  if (!doc) return;
  let layer: Layer = newAdjustmentLayer(uuid(), nextLayerName(doc, ADJUSTMENT_LABELS[type]), type, initial);
  const touched: string[] = [];
  if (ui().selection) {
    layer = buildMask(doc, layer, 'selection');
    touched.push(maskKey(layer.id));
  }
  store().commit('Neue Einstellungsebene', addLayer(doc, layer), { touched });
  ui().setMaskTarget(layer.mask ? layer.id : null);
}

/** Korrektur einer Einstellungsebene ändern; Regler-Gesten sind ein Protokollschritt. */
export function setAdjustment(id: string, adjustment: Adjustment, coalesce = `adj:${id}`): void {
  const doc = docOf();
  const l = doc ? layerById(doc, id) : null;
  if (!doc || !l || l.kind !== 'adjustment') return;
  store().commit(ADJUSTMENT_LABELS[adjustment.type], updateLayer(doc, id, { adjustment }), { coalesce });
}

/**
 * Direkte Korrektur (⌘L, ⌘M, ⌘U): rechnet die Pixel der aktiven Pixelebene um (innerhalb der Auswahl), mit Rückgängig.
 * Auf der Maske wirkt sie nicht; sie gilt immer für die Ebene selbst.
 */
export function applyDirectAdjustment(adj: Adjustment): boolean {
  const t = paintTarget(false);
  if (!t) return false;
  const px = bildPixels();
  const data = px.read(t.key, fullOf(t));
  if (!data) return false;
  const next = new Uint8ClampedArray(data);
  const sel = ui().selection;
  applyAdjustment(next, adj, { mask: sel ? maskForLayer(sel, t.ox, t.oy, t.w, t.h) : null });
  return store().paintRect(ADJUSTMENT_LABELS[adj.type], t.key, fullOf(t), next);
}

/** Dialog der direkten Korrektur öffnen (⌘L, ⌘M, ⌘U, Bild › Korrekturen › Direkt): nur auf einer Pixelebene. */
export function openAdjustDialog(type: AdjustmentType): void {
  if (!paintTarget(false)) return;
  ui().setAdjustDialog(type);
}

// ---------- Ebenenmasken ----------

/** „Maske hinzufügen“: weiß (alles sichtbar) bzw. aus der Auswahl; `black` (⌥-Klick) = alles verdeckt. */
export function addMask(black = false): void {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  if (!doc || !l) {
    ui().showNotice('Es ist keine Ebene ausgewählt.');
    return;
  }
  if (l.mask) {
    ui().showNotice('Die Ebene hat schon eine Maske.');
    return;
  }
  const kind: MaskKind = black ? 'black' : ui().selection ? 'selection' : 'white';
  const next = buildMask(doc, l, kind);
  store().commit('Ebenenmaske hinzufügen', replaceLayer(doc, next), { touched: [maskKey(l.id)] });
  ui().setMaskTarget(l.id);
}

export function deleteMask(id = docOf()?.activeLayerId ?? null): void {
  const doc = docOf();
  const l = doc && id ? layerById(doc, id) : null;
  if (!doc || !l?.mask) return;
  store().commit('Ebenenmaske löschen', updateLayer(doc, l.id, { mask: null }));
  if (ui().maskTarget === l.id) ui().setMaskTarget(null);
  if (ui().maskSolo === l.id) setMaskSolo(null);
}

/** Maske aus- bzw. einschalten (⇧-Klick auf die Miniatur). */
export function toggleMask(id: string): void {
  const doc = docOf();
  const l = doc ? layerById(doc, id) : null;
  if (!l?.mask) return;
  store().commit(l.mask.enabled ? 'Ebenenmaske deaktivieren' : 'Ebenenmaske aktivieren', updateLayer(doc!, id, { mask: { ...l.mask, enabled: !l.mask.enabled } }));
}

/** Maske allein anzeigen (⌥-Klick auf die Miniatur); erneut: zurück zum Bild. */
export function setMaskSolo(id: string | null): void {
  ui().setMaskSolo(id);
  compositor().soloMask = id;
  invalidate();
}

// ---------- Frei transformieren ----------

/** Rahmen, den „Frei transformieren“ zeigt: Pixelebenen = Inhalt (nicht die ganze, meist leere Fläche), sonst der Rahmen der Ebene. */
function transformBox(l: Layer): Rect | null {
  if (l.kind === 'adjustment') return null;
  const comp = compositor();
  if (l.kind === 'pixel') {
    const px = bildPixels();
    const sz = px.size(l.id);
    const d = sz ? px.read(l.id, { x: 0, y: 0, w: sz.w, h: sz.h }) : null;
    const cb = sz && d ? contentBounds(d, sz.w, sz.h) : null;
    if (sz && cb) return { x: l.x + cb.x, y: l.y + cb.y, w: cb.w, h: cb.h };
    return sz ? { x: l.x, y: l.y, w: sz.w, h: sz.h } : null;
  }
  return comp.baseBounds(l);
}

function showPreview(s: TransformState | null, layerId: string): void {
  compositor().override = s ? { layerId, m: stateMatrix(s) } : null;
  invalidate();
}

/** ⌘T: Frei transformieren auf der aktiven Ebene. */
export function beginTransform(): void {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  if (!doc || !l) {
    ui().showNotice('Es ist keine Ebene ausgewählt.');
    return;
  }
  if (ui().transform) return;
  if (l.kind === 'adjustment') {
    ui().showNotice('Eine Einstellungsebene lässt sich nicht transformieren.');
    return;
  }
  if (l.locked) {
    ui().showNotice(LOCKED);
    return;
  }
  const box = transformBox(l);
  if (!box || box.w < 1 || box.h < 1) {
    ui().showNotice('Die Ebene ist leer.');
    return;
  }
  const start = startTransform(box, l.kind === 'pixel' ? undefined : l.tf);
  // Photoshop (ab 2019): Seitenverhältnis standardmäßig halten; bei Formen nicht.
  ui().setTransform({ layerId: l.id, kind: l.kind, start, cur: start, keep: l.kind !== 'shape' });
  showPreview(start, l.id);
}

/** Zustand während des Ziehens ändern. */
export function updateTransform(cur: TransformState): void {
  const t = ui().transform;
  if (!t) return;
  ui().setTransform({ ...t, cur });
  showPreview(cur, t.layerId);
}

export function cancelTransform(): void {
  const t = ui().transform;
  if (!t) return;
  ui().setTransform(null);
  showPreview(null, t.layerId);
}

/**
 * Pixelebene (und ihre Maske) mit der Matrix `m` (Dokument→Dokument) neu aufbauen: Das Ergebnis ist eine Fläche um das
 * umfassende Rechteck von `box` (auf ganze Pixel nach außen gerundet, auf das Doppelte des Dokuments begrenzt), gezeichnet mit
 * `imageSmoothingQuality = 'high'`. Gibt Dokument und Protokoll-Schritte zurück, oder `null`, wenn nichts übrig bleibt.
 */
function rasterizePixelLayer(doc: BildDoc, l: Layer & { kind: 'pixel' }, m: ReturnType<typeof stateMatrix>, box: Rect): { doc: BildDoc; patches: PixelPatch[] } | null {
  const px = bildPixels();
  const src = px.canvas(l.id);
  const sz = px.size(l.id);
  if (!src || !sz) return null;
  const bb0 = boundsOf(rectCorners(box).map((p) => applyMatrix(m, p)));
  const allowed = { x: -Math.floor(doc.width / 2), y: -Math.floor(doc.height / 2), w: doc.width * 2, h: doc.height * 2 };
  const x0 = Math.max(allowed.x, Math.floor(bb0.x));
  const y0 = Math.max(allowed.y, Math.floor(bb0.y));
  const x1 = Math.min(allowed.x + allowed.w, Math.ceil(bb0.x + bb0.w));
  const y1 = Math.min(allowed.y + allowed.h, Math.ceil(bb0.y + bb0.h));
  const W = x1 - x0;
  const H = y1 - y0;
  if (W < 1 || H < 1 || W > BILD_MAX_SIDE || H > BILD_MAX_SIDE || W * H > BILD_MAX_PIXELS) return null;
  const old = px.read(l.id, { x: 0, y: 0, w: sz.w, h: sz.h });
  if (!old) return null;
  const draw = (source: HTMLCanvasElement, at: Point2, fill: string | null): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(-x0, -y0);
    ctx.transform(...m);
    ctx.drawImage(source, at.x, at.y);
    return c;
  };
  const patches: PixelPatch[] = [{ layerId: l.id, tiles: [], replace: { w: sz.w, h: sz.h, data: old } }];
  const out = draw(src, { x: l.x, y: l.y }, null);
  px.replace(l.id, W, H, out.getContext('2d')?.getImageData(0, 0, W, H).data ?? null);
  let mask = l.mask;
  if (l.mask) {
    const mk = maskKey(l.id);
    const msz = px.size(mk);
    const msrc = px.canvas(mk);
    const mold = msz ? px.read(mk, { x: 0, y: 0, w: msz.w, h: msz.h }) : null;
    if (msz && msrc && mold) {
      patches.push({ layerId: mk, tiles: [], replace: { w: msz.w, h: msz.h, data: mold } });
      const mo = draw(msrc, { x: l.x + l.mask.ox, y: l.y + l.mask.oy }, '#ffffff');
      px.replace(mk, W, H, mo.getContext('2d')?.getImageData(0, 0, W, H).data ?? null);
      mask = { ...l.mask, ox: 0, oy: 0, w: W, h: H };
    }
  }
  const next: Layer = { ...l, x: x0, y: y0, width: W, height: H, mask };
  return { doc: replaceLayer(doc, next), patches };
}
type Point2 = { x: number; y: number };

/** Enter: Transformation übernehmen. Pixelebenen werden neu berechnet; Text- und Formebenen behalten die Transformation als Eigenschaft. */
export function commitTransform(): void {
  const t = ui().transform;
  const doc = docOf();
  if (!t || !doc) return;
  const l = layerById(doc, t.layerId);
  cancelTransform();
  if (!l || !stateChanged(t.start, t.cur)) return;
  if (l.kind === 'pixel') {
    const r = rasterizePixelLayer(doc, l, stateMatrix(t.cur), t.start.box);
    if (!r) {
      ui().showNotice('Die Ebene würde komplett aus dem Bild fallen oder zu groß werden.');
      return;
    }
    store().commit('Frei transformieren', r.doc, { patches: r.patches, touched: r.patches.map((p) => p.layerId) });
  } else if (l.kind === 'text' || l.kind === 'shape') {
    const next = updateLayer(doc, l.id, { x: l.x + (t.cur.cx - t.start.cx), y: l.y + (t.cur.cy - t.start.cy), tf: toLayerTransform(t.cur) });
    store().commit('Frei transformieren', next);
  }
}

/** Horizontal/Vertikal spiegeln der aktiven Ebene (Bearbeiten › Transformieren). */
export function flipLayer(axis: 'h' | 'v'): void {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  if (!doc || !l || l.kind === 'adjustment') return;
  if (l.locked) return void ui().showNotice(LOCKED);
  const label = axis === 'h' ? 'Horizontal spiegeln' : 'Vertikal spiegeln';
  if (l.kind === 'pixel') {
    const box = transformBox(l);
    if (!box) return;
    const c = boxCenter(box);
    const r = rasterizePixelLayer(doc, l, around(c, c, axis === 'h' ? -1 : 1, axis === 'v' ? -1 : 1, 0), box);
    if (r) store().commit(label, r.doc, { patches: r.patches, touched: r.patches.map((p) => p.layerId) });
    return;
  }
  const tf = l.tf ?? { sx: 1, sy: 1, rot: 0 };
  store().commit(label, updateLayer(doc, l.id, { tf: toLayerTransform({ box: { x: 0, y: 0, w: 1, h: 1 }, cx: 0.5, cy: 0.5, sx: axis === 'h' ? -tf.sx : tf.sx, sy: axis === 'v' ? -tf.sy : tf.sy, rot: -tf.rot }) }));
}

/** 90° drehen im bzw. gegen den Uhrzeigersinn. */
export function rotateLayer90(clockwise: boolean): void {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  if (!doc || !l || l.kind === 'adjustment') return;
  if (l.locked) return void ui().showNotice(LOCKED);
  const label = clockwise ? '90° im Uhrzeigersinn drehen' : '90° gegen den Uhrzeigersinn drehen';
  if (l.kind === 'pixel') {
    const box = transformBox(l);
    if (!box) return;
    const c = boxCenter(box);
    const r = rasterizePixelLayer(doc, l, around(c, c, 1, 1, clockwise ? 90 : -90), box);
    if (r) store().commit(label, r.doc, { patches: r.patches, touched: r.patches.map((p) => p.layerId) });
    return;
  }
  const tf = l.tf ?? { sx: 1, sy: 1, rot: 0 };
  let rot = tf.rot + (clockwise ? 90 : -90);
  rot = ((((rot + 180) % 360) + 360) % 360) - 180;
  store().commit(label, updateLayer(doc, l.id, { tf: toLayerTransform({ box: { x: 0, y: 0, w: 1, h: 1 }, cx: 0.5, cy: 0.5, sx: tf.sx, sy: tf.sy, rot }) }));
}
