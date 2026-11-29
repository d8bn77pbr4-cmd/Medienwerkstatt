import { getBackend } from '../../backend';
import { applyCrop as cropDoc } from '../../domain/bild/crop';
import { activeLayer, addLayer, copyName, layerById, layerIndex, maskKey, moveLayer, newPixelLayer, nextLayerName, removeLayer, textLayerName, updateLayer } from '../../domain/bild/doc';
import { applyFill } from '../../domain/bild/fill';
import type { PixelPatch } from '../../domain/bild/history';
import { clearMasked, featherMask, fullMask, growMask, invertMask, keepMasked, maskForLayer, type Mask } from '../../domain/bild/mask';
import type { BildDoc, Layer, TextLayer } from '../../domain/bild/types';
import { uuid } from '../../domain/uuid';
import { useApp } from '../../state/appStore';
import { bildPixels, useBild } from '../../state/bildStore';
import { useBildUi } from './bildUi';
import { colorFor, fullOf, growTarget, LOCKED, paintTarget } from './paint';
import { compositor } from './runtime';

export * from './layerOps';
export { paintTarget } from './paint';

const store = () => useBild.getState();
const ui = () => useBildUi.getState();
const docOf = (): BildDoc | null => store().doc;

const fullRect = (l: { width: number; height: number }) => ({ x: 0, y: 0, w: l.width, h: l.height });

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
  const touched: string[] = [];
  if (l.kind === 'pixel') {
    bildPixels().copy(l.id, nid);
    touched.push(nid);
  }
  if (l.mask) {
    bildPixels().copy(maskKey(l.id), maskKey(nid));
    touched.push(maskKey(nid));
  }
  store().commit('Ebene duplizieren', addLayer(doc, copy, l.id), { touched });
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

/** Ebenen (mit Füllmethode, Maske und Einstellungsebenen) in eine neue Pixelebene in Dokumentgröße zeichnen (ohne Dokument-Hintergrund). */
function pixelLayerFrom(doc: BildDoc, layers: Layer[], name: string): PixelLayerResult {
  const canvas = compositor().flatten(doc, layers);
  const id = uuid();
  const px = bildPixels();
  px.create(id, doc.width, doc.height);
  px.canvas(id)?.getContext('2d')?.drawImage(canvas, 0, 0);
  return newPixelLayer(id, name, doc.width, doc.height);
}
type PixelLayerResult = ReturnType<typeof newPixelLayer>;

/** „Auf eine Ebene reduzieren“: alle sichtbaren Ebenen werden eine Pixelebene; ausgeblendete fallen weg (wie Photoshop). */
export function flatten(): void {
  const doc = docOf();
  if (!doc || doc.layers.length === 0) return;
  const hidden = doc.layers.filter((l) => !l.visible).length;
  const layer = pixelLayerFrom(doc, doc.layers, 'Reduziert');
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
  if (below.kind === 'adjustment') {
    ui().showNotice('Unter einer Einstellungsebene lässt sich nicht zusammenfügen.');
    return;
  }
  const merged = pixelLayerFrom(doc, [below, l], below.name);
  const layers = [...doc.layers.slice(0, i - 1), merged, ...doc.layers.slice(i + 1)];
  store().commit('Auf eine Ebene reduzieren', { ...doc, layers, activeLayerId: merged.id }, { touched: [merged.id] });
}

/** ⌫: Auswahl auf der Pixelebene löschen (auf der Maske: mit der Hintergrundfarbe füllen); ohne Auswahl die aktive Ebene löschen (wie Photoshop). */
export function clearSelection(): void {
  const sel = ui().selection;
  if (!sel) {
    deleteLayer();
    return;
  }
  const t0 = paintTarget();
  if (!t0) return;
  if (t0.isMask) {
    fillWith('bg');
    return;
  }
  const { target: t, doc, prior } = growTarget(t0);
  const px = bildPixels();
  const data = px.read(t.key, fullOf(t));
  if (!data) return;
  const next = new Uint8ClampedArray(data);
  clearMasked(next, maskForLayer(sel, t.ox, t.oy, t.w, t.h));
  store().paintRect('Löschen', t.key, fullOf(t), next, doc, prior);
}

/** ⌥⌫ / ⌘⌫: Auswahl (ohne Auswahl die ganze Fläche) mit Vorder- bzw. Hintergrundfarbe füllen; auf der Maske mit deren Grauwert. */
export function fillWith(which: 'fg' | 'bg'): void {
  const t0 = paintTarget();
  const d0 = docOf();
  if (!t0 || !d0) return;
  const { target: t, doc, prior } = growTarget(t0);
  const px = bildPixels();
  const data = px.read(t.key, fullOf(t));
  if (!data) return;
  const next = new Uint8ClampedArray(data);
  const sel = ui().selection ?? fullMask(doc.width, doc.height);
  const region = maskForLayer(sel, t.ox, t.oy, t.w, t.h);
  applyFill(next, region, colorFor(t, which), 1);
  store().paintRect('Fläche füllen', t.key, fullOf(t), next, doc, prior);
}

export function selectAll(): void {
  const doc = docOf();
  if (doc) ui().setSelection(fullMask(doc.width, doc.height), 'Alles auswählen');
}
export function deselect(): void {
  ui().setSelection(null, 'Auswahl aufheben');
}

const needSelection = (): Mask | null => {
  const sel = ui().selection;
  if (!sel) ui().showNotice('Es gibt keine Auswahl. Zieh mit einem Auswahlwerkzeug eine auf.');
  return sel;
};

/** ⇧⌘I: Auswahl umkehren. */
export function invertSelection(): void {
  const doc = docOf();
  const sel = ui().selection;
  if (!doc) return;
  // Ohne Auswahl ist alles „nicht ausgewählt“: Umkehren ergibt alles (wie Photoshop).
  ui().setSelection(sel ? invertMask(sel) : fullMask(doc.width, doc.height), 'Auswahl umkehren');
}
/** Auswahl › Ändern › Weiche Kante (⇧F6). */
export function featherSelection(radius: number): void {
  const sel = needSelection();
  if (sel) ui().setSelection(featherMask(sel, radius), 'Weiche Kante');
}
/** Auswahl › Ändern › Erweitern bzw. Verkleinern um `n` Pixel. */
export function growSelection(n: number, grow: boolean): void {
  const sel = needSelection();
  if (sel) ui().setSelection(growMask(sel, n, grow), grow ? 'Auswahl erweitern' : 'Auswahl verkleinern');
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
  if (l.kind === 'adjustment') return;
  store().commit('Verschieben', updateLayer(doc, l.id, { x: l.x + dx, y: l.y + dy }), { coalesce: `nudge:${l.id}` });
}

/**
 * Freistellen anwenden (Enter): Dokumentgröße = Rahmen; die Auswahl entfällt. Mit „Ausgeschnittene Pixel löschen“ (Voreinstellung wie
 * in Photoshop) schneidet jede Pixelebene auf den neuen Rahmen zu, sonst bleiben ihre Pixel außerhalb erhalten.
 */
export function applyCrop(): void {
  const doc = docOf();
  const r = ui().crop;
  const p = store().project;
  if (!doc || !r) return;
  const next = cropDoc(doc, r);
  if (next !== doc) {
    const patches: PixelPatch[] = [];
    let result = next;
    if (ui().cropDelete) {
      const px = bildPixels();
      const layers = next.layers.map((l) => {
        if (l.kind !== 'pixel') return l;
        const sz = px.size(l.id);
        if (!sz) return l;
        // Sichtbarer Teil der Ebene im neuen Dokument (mindestens 1 px, damit die Ebene bestehen bleibt).
        const x0 = Math.max(0, l.x);
        const y0 = Math.max(0, l.y);
        const x1 = Math.min(next.width, l.x + sz.w);
        const y1 = Math.min(next.height, l.y + sz.h);
        if (x0 === l.x && y0 === l.y && x1 === l.x + sz.w && y1 === l.y + sz.h) return l;
        const w = Math.max(1, x1 - x0);
        const h = Math.max(1, y1 - y0);
        const old = px.read(l.id, { x: 0, y: 0, w: sz.w, h: sz.h });
        if (!old) return l;
        const cut = x1 > x0 && y1 > y0 ? px.read(l.id, { x: x0 - l.x, y: y0 - l.y, w, h }) : new Uint8ClampedArray(w * h * 4);
        if (!cut) return l;
        px.replace(l.id, w, h, cut);
        patches.push({ layerId: l.id, tiles: [], replace: { w: sz.w, h: sz.h, data: old } });
        const mask = l.mask ? { ...l.mask, ox: l.mask.ox + (l.x - x0), oy: l.mask.oy + (l.y - y0) } : l.mask;
        return { ...l, x: x0, y: y0, width: w, height: h, mask };
      });
      result = { ...next, layers };
    }
    store().commit('Freistellen', result, { patches, touched: patches.map((x) => x.layerId), selection: null });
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
