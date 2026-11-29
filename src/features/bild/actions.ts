import { getBackend } from '../../backend';
import { hexToRgb } from '../../domain/bild/color';
import { applyCrop as cropDoc } from '../../domain/bild/crop';
import { activeLayer, addLayer, copyName, layerById, layerIndex, moveLayer, newPixelLayer, nextLayerName, removeLayer, textLayerName, updateLayer } from '../../domain/bild/doc';
import { applyFill } from '../../domain/bild/fill';
import { clearMasked, fullMask, keepMasked, maskForLayer } from '../../domain/bild/mask';
import type { BildDoc, Layer, PixelLayer, Rect, TextLayer } from '../../domain/bild/types';
import { uuid } from '../../domain/uuid';
import { useApp } from '../../state/appStore';
import { bildPixels, useBild } from '../../state/bildStore';
import { useBildUi } from './bildUi';
import { compositor, makeCanvas } from './runtime';

const store = () => useBild.getState();
const ui = () => useBildUi.getState();
const docOf = (): BildDoc | null => store().doc;

const LOCKED = 'Die Ebene ist gesperrt. Entsperre sie im Bedienfeld „Ebenen“.';
const NOT_PIXEL = 'Das geht nur auf einer Pixelebene. Wähle eine Pixelebene oder lege mit ⇧⌘N eine neue an.';

/** Aktive Pixelebene zum Malen/Füllen, sonst ein Hinweis und `null`. */
export function paintTarget(): PixelLayer | null {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  if (!l) {
    ui().showNotice('Es ist keine Ebene ausgewählt.');
    return null;
  }
  if (l.kind !== 'pixel') {
    ui().showNotice(NOT_PIXEL);
    return null;
  }
  if (l.locked) {
    ui().showNotice(LOCKED);
    return null;
  }
  if (!l.visible) {
    ui().showNotice('Die Ebene ist ausgeblendet. Blende sie ein (Auge im Bedienfeld „Ebenen“), um darauf zu malen.');
    return null;
  }
  return l;
}

const fullRect = (l: PixelLayer): Rect => ({ x: 0, y: 0, w: l.width, h: l.height });

/** Neue, leere Pixelebene in Dokumentgröße über der aktiven (⇧⌘N). */
export function newLayer(): void {
  const doc = docOf();
  if (!doc) return;
  const id = uuid();
  bildPixels().create(id, doc.width, doc.height);
  store().commit('Neue Ebene', addLayer(doc, newPixelLayer(id, nextLayerName(doc), doc.width, doc.height)), { touched: [id] });
}

/** Ebene duplizieren (⌘J ohne Auswahl). */
export function duplicateLayer(id = docOf()?.activeLayerId ?? null): void {
  const doc = docOf();
  const l = doc ? layerById(doc, id) : null;
  if (!doc || !l) return;
  const nid = uuid();
  const copy = { ...l, id: nid, name: copyName(doc, l.name) } as Layer;
  if (l.kind === 'pixel') bildPixels().copy(l.id, nid);
  store().commit('Ebene duplizieren', addLayer(doc, copy, l.id), { touched: l.kind === 'pixel' ? [nid] : [] });
}

/** ⌘J: mit Auswahl auf einer Pixelebene nur die ausgewählten Pixel als neue Ebene („Ebene durch Kopie“), sonst duplizieren. */
export function layerViaCopy(): void {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  const sel = ui().selection;
  if (!doc || !l) return;
  if (!sel || l.kind !== 'pixel') {
    duplicateLayer(l.id);
    return;
  }
  const px = bildPixels();
  const data = px.read(l.id, fullRect(l));
  if (!data) return;
  const copy = new Uint8ClampedArray(data);
  keepMasked(copy, maskForLayer(sel, l.x, l.y, l.width, l.height));
  const nid = uuid();
  px.create(nid, l.width, l.height);
  px.write(nid, fullRect(l), copy);
  const layer = { ...newPixelLayer(nid, nextLayerName(doc), l.width, l.height, l.x, l.y) };
  store().commit('Ebene durch Kopie', addLayer(doc, layer, l.id), { touched: [nid] });
}

export function deleteLayer(id = docOf()?.activeLayerId ?? null): void {
  const doc = docOf();
  if (!doc || !id || !layerById(doc, id)) return;
  store().commit('Ebene löschen', removeLayer(doc, id));
}

/** Eigenschaften einer Ebene ändern; `coalesce` fasst eine Geste (Deckkraft-Regler) zu einem Schritt zusammen. */
export function setLayer(id: string, patch: Partial<Layer>, label: string, coalesce?: string): void {
  const doc = docOf();
  if (!doc) return;
  const next = updateLayer(doc, id, patch);
  if (next !== doc) store().commit(label, next, { coalesce });
}

export function moveLayerTo(id: string, index: number): void {
  const doc = docOf();
  if (!doc) return;
  const next = moveLayer(doc, id, index);
  if (next !== doc) store().commit('Ebenenreihenfolge', next);
}

/** Ebenen in eine neue Pixelebene in Dokumentgröße zeichnen (ohne Dokument-Hintergrund). */
function rasterize(doc: BildDoc, layers: Layer[]): HTMLCanvasElement {
  const c = makeCanvas(doc.width, doc.height);
  const ctx = c.getContext('2d');
  const comp = compositor();
  if (ctx) {
    for (const l of layers) {
      if (!l.visible) continue;
      const r = comp.raster(l);
      if (!r) continue;
      ctx.globalAlpha = l.opacity;
      ctx.drawImage(r.source, r.x, r.y);
    }
  }
  return c;
}

function pixelLayerFrom(doc: BildDoc, canvas: HTMLCanvasElement, name: string): PixelLayer {
  const id = uuid();
  const px = bildPixels();
  px.create(id, doc.width, doc.height);
  px.canvas(id)?.getContext('2d')?.drawImage(canvas, 0, 0);
  return newPixelLayer(id, name, doc.width, doc.height);
}

/** „Auf eine Ebene reduzieren“: alle sichtbaren Ebenen werden eine Pixelebene; ausgeblendete fallen weg (wie Photoshop). */
export function flatten(): void {
  const doc = docOf();
  if (!doc || doc.layers.length === 0) return;
  const hidden = doc.layers.filter((l) => !l.visible).length;
  const layer = pixelLayerFrom(doc, rasterize(doc, doc.layers), 'Reduziert');
  store().commit('Auf eine Ebene reduzieren', { ...doc, layers: [layer], activeLayerId: layer.id }, { touched: [layer.id] });
  if (hidden) ui().showNotice(`${hidden === 1 ? 'Eine ausgeblendete Ebene wurde' : `${hidden} ausgeblendete Ebenen wurden`} verworfen.`);
}

/** ⌘E: aktive Ebene mit der darunter zu einer Pixelebene zusammenfügen. */
export function mergeDown(): void {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  if (!doc || !l) return;
  const i = layerIndex(doc, l.id);
  if (i <= 0) {
    ui().showNotice('Unter dieser Ebene liegt keine, mit der sie sich zusammenfügen lässt.');
    return;
  }
  const below = doc.layers[i - 1];
  if (!l.visible || !below.visible) {
    ui().showNotice('Beide Ebenen müssen eingeblendet sein.');
    return;
  }
  const merged = pixelLayerFrom(doc, rasterize(doc, [below, l]), below.name);
  const layers = [...doc.layers.slice(0, i - 1), merged, ...doc.layers.slice(i + 1)];
  store().commit('Auf eine Ebene reduzieren', { ...doc, layers, activeLayerId: merged.id }, { touched: [merged.id] });
}

/** ⌫: Auswahl auf der Pixelebene löschen; ohne Auswahl die aktive Ebene löschen (wie Photoshop). */
export function clearSelection(): void {
  const sel = ui().selection;
  if (!sel) {
    deleteLayer();
    return;
  }
  const l = paintTarget();
  if (!l) return;
  const px = bildPixels();
  const data = px.read(l.id, fullRect(l));
  if (!data) return;
  const next = new Uint8ClampedArray(data);
  clearMasked(next, maskForLayer(sel, l.x, l.y, l.width, l.height));
  store().paintRect('Löschen', l.id, fullRect(l), next);
}

/** ⌥⌫ / ⌘⌫: Auswahl (ohne Auswahl die ganze Ebene) mit Vorder- bzw. Hintergrundfarbe füllen. */
export function fillWith(which: 'fg' | 'bg'): void {
  const l = paintTarget();
  const doc = docOf();
  if (!l || !doc) return;
  const px = bildPixels();
  const data = px.read(l.id, fullRect(l));
  if (!data) return;
  const next = new Uint8ClampedArray(data);
  const sel = ui().selection ?? fullMask(doc.width, doc.height);
  const region = maskForLayer(sel, l.x, l.y, l.width, l.height);
  applyFill(next, region, hexToRgb(ui()[which]), 1);
  store().paintRect('Fläche füllen', l.id, fullRect(l), next);
}

export function selectAll(): void {
  const doc = docOf();
  if (doc) ui().setSelection(fullMask(doc.width, doc.height));
}
export function deselect(): void {
  ui().setSelection(null);
}

/** Pfeiltasten (Verschieben): aktive Ebene um `dx`/`dy` px; aufeinanderfolgende Stupser sind ein Schritt. */
export function nudge(dx: number, dy: number): void {
  const doc = docOf();
  const l = doc ? activeLayer(doc) : null;
  if (!doc || !l) return;
  if (l.locked) {
    ui().showNotice(LOCKED);
    return;
  }
  store().commit('Verschieben', updateLayer(doc, l.id, { x: l.x + dx, y: l.y + dy }), { coalesce: `nudge:${l.id}` });
}

/** Freistellen anwenden (Enter): Dokumentgröße = Rahmen; die Auswahl entfällt. */
export function applyCrop(): void {
  const doc = docOf();
  const r = ui().crop;
  const p = store().project;
  if (!doc || !r) return;
  const next = cropDoc(doc, r);
  if (next !== doc) {
    store().commit('Freistellen', next);
    ui().setSelection(null);
    if (p) useApp.getState().setBildSize(p.id, next.width, next.height);
  }
  ui().setCrop({ x: 0, y: 0, w: next.width, h: next.height });
}

/** Esc beim Freistellen: Rahmen zurück auf das ganze Bild. */
export function cancelCrop(): void {
  const doc = docOf();
  if (doc) ui().setCrop({ x: 0, y: 0, w: doc.width, h: doc.height });
}

/** Text übernehmen (⌘↩ bzw. ↩ im Ziffernblock, Werkzeugwechsel, Klick daneben). Leerer neuer Text legt nichts an. */
export function commitText(): void {
  const e = ui().editing;
  const doc = docOf();
  ui().setEditing(null);
  compositor().hidden = null;
  if (!e || !doc) return;
  const text = e.draft.text.replace(/\s+$/, '');
  if (e.layerId === null) {
    if (text.trim() === '') return;
    store().commit('Textebene', addLayer(doc, { ...e.draft, text, name: textLayerName(text) }));
    return;
  }
  const cur = layerById(doc, e.layerId);
  if (!cur || cur.kind !== 'text') return;
  if (text.trim() === '') {
    store().commit('Ebene löschen', removeLayer(doc, cur.id));
    return;
  }
  const d = e.draft;
  const patch: Partial<TextLayer> = { text, font: d.font, size: d.size, color: d.color, align: d.align, bold: d.bold, italic: d.italic, lineHeight: d.lineHeight, x: d.x, y: d.y };
  // Nicht umbenannte Textebenen heißen weiter wie ihr Text.
  if (cur.name === textLayerName(cur.text)) patch.name = textLayerName(text);
  const next = updateLayer<TextLayer>(doc, cur.id, patch);
  if (next !== doc) store().commit('Text bearbeiten', next);
}

/** Esc im Text: Änderungen verwerfen. */
export function cancelText(): void {
  ui().setEditing(null);
  compositor().hidden = null;
}

/** „Bild platzieren …“: PNG/JPG wählen, ins Projekt kopieren (`Medien/`) und als neue Pixelebene einsetzen, mittig und eingepasst. */
export async function placeImage(): Promise<void> {
  const b = getBackend();
  const { dir } = store();
  if (!dir) return;
  let paths: string[];
  try {
    paths = await b.pickImageFiles();
  } catch (e) {
    ui().showNotice(`Auswahl nicht möglich: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  if (!paths.length) return;
  for (const path of paths) {
    try {
      const [item] = await b.importMedia(dir, [path], 'copy');
      const bytes = item ? await b.readImageFile(item.path) : null;
      if (!bytes) throw new Error('Die Datei ließ sich nicht lesen.');
      const doc = docOf();
      if (!doc || store().dir !== dir) return;
      const px = bildPixels();
      const tmp = uuid();
      const size = await px.decode(tmp, bytes);
      // Größer als das Dokument: einpassen (wie „Platzieren“ in Photoshop).
      const k = Math.min(1, doc.width / size.w, doc.height / size.h);
      const w = Math.max(1, Math.round(size.w * k));
      const h = Math.max(1, Math.round(size.h * k));
      const id = uuid();
      const src = px.canvas(tmp);
      if (k < 1 && src) {
        px.create(id, w, h);
        const ctx = px.canvas(id)?.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(src, 0, 0, w, h);
        }
        px.drop(tmp);
      } else {
        px.copy(tmp, id);
        px.drop(tmp);
      }
      const name = (item.name || 'Bild').replace(/\.[^.]+$/, '');
      const layer = newPixelLayer(id, name, w, h, Math.round((doc.width - w) / 2), Math.round((doc.height - h) / 2));
      store().commit('Bild platzieren', addLayer(doc, layer), { touched: [id] });
    } catch (e) {
      ui().showNotice(`„${path.split('/').pop()}“ ließ sich nicht platzieren: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
