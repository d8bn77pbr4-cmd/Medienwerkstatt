import { grayOf, hexToRgb, type RGB } from '../../domain/bild/color';
import { activeLayer, maskKey } from '../../domain/bild/doc';
import { growPixels, sameRect, unionOf } from '../../domain/bild/grow';
import type { PixelPatch } from '../../domain/bild/history';
import { BILD_MAX_PIXELS, BILD_MAX_SIDE, type BildDoc, type Layer, type Rect } from '../../domain/bild/types';
import { bildPixels, useBild } from '../../state/bildStore';
import { useBildUi } from './bildUi';

const store = () => useBild.getState();
const ui = () => useBildUi.getState();

export const LOCKED = 'Die Ebene ist gesperrt. Entsperre sie im Bedienfeld „Ebenen“.';
export const NOT_PIXEL = 'Das geht nur auf einer Pixelebene. Wähle eine Pixelebene oder lege mit ⇧⌘N eine neue an.';

/** Fläche, auf der gemalt, gefüllt oder gelöscht wird: eine Pixelebene oder die Maske der aktiven Ebene (Maskenminiatur gewählt). */
export type PaintTarget = {
  layer: Layer;
  /** Schlüssel im Pixel-Speicher: Ebenen-ID bzw. `<id>.mask`. */
  key: string;
  isMask: boolean;
  /** Lage und Größe der Fläche im Dokument. */
  ox: number;
  oy: number;
  w: number;
  h: number;
};

export const fullOf = (t: Pick<PaintTarget, 'w' | 'h'>): Rect => ({ x: 0, y: 0, w: t.w, h: t.h });

/** Aktive Fläche zum Malen/Füllen, sonst ein Hinweis und `null`. `allowMask` = die Maske gilt, wenn ihre Miniatur gewählt ist. */
export function paintTarget(allowMask = true): PaintTarget | null {
  const doc = store().doc;
  const l = doc ? activeLayer(doc) : null;
  if (!l) {
    ui().showNotice('Es ist keine Ebene ausgewählt.');
    return null;
  }
  if (l.locked) {
    ui().showNotice(LOCKED);
    return null;
  }
  const px = bildPixels();
  if (allowMask && l.mask && ui().maskTarget === l.id) {
    const sz = px.size(maskKey(l.id));
    if (!sz) {
      ui().showNotice('Die Maske ließ sich nicht lesen.');
      return null;
    }
    return { layer: l, key: maskKey(l.id), isMask: true, ox: l.x + l.mask.ox, oy: l.y + l.mask.oy, w: sz.w, h: sz.h };
  }
  if (l.kind !== 'pixel') {
    ui().showNotice(NOT_PIXEL);
    return null;
  }
  if (!l.visible) {
    ui().showNotice('Die Ebene ist ausgeblendet. Blende sie ein (Auge im Bedienfeld „Ebenen“), um darauf zu malen.');
    return null;
  }
  const sz = px.size(l.id);
  return { layer: l, key: l.id, isMask: false, ox: l.x, oy: l.y, w: sz?.w ?? l.width, h: sz?.h ?? l.height };
}

/** Farbe für die Fläche: auf Pixelebenen die Vorder-/Hintergrundfarbe, auf Masken deren Grauwert. */
export function colorFor(t: PaintTarget, which: 'fg' | 'bg'): RGB {
  const c = hexToRgb(ui()[which]);
  if (!t.isMask) return c;
  const g = grayOf(c);
  return [g, g, g];
}

/**
 * Fläche so vergrößern, dass sie das ganze Dokument abdeckt (Photoshop: Ebenen wachsen beim Malen). Neue Pixel sind durchsichtig,
 * bei Masken weiß. Die Fläche wird sofort ersetzt; `doc` und `prior` gehören in den Protokollschritt der Änderung.
 */
export function growTarget(t: PaintTarget): { target: PaintTarget; doc: BildDoc; prior: PixelPatch[] } {
  const doc = store().doc!;
  const cur: Rect = { x: t.ox, y: t.oy, w: t.w, h: t.h };
  const u = unionOf(cur, { x: 0, y: 0, w: doc.width, h: doc.height });
  if (sameRect(u, cur) || u.w > BILD_MAX_SIDE || u.h > BILD_MAX_SIDE || u.w * u.h > BILD_MAX_PIXELS) return { target: t, doc, prior: [] };
  const px = bildPixels();
  const old = px.read(t.key, fullOf(t));
  if (!old) return { target: t, doc, prior: [] };
  px.replace(t.key, u.w, u.h, growPixels(old, t.w, t.h, cur.x - u.x, cur.y - u.y, u.w, u.h, t.isMask ? 255 : null));
  const l = t.layer;
  let next: Layer;
  if (t.isMask && l.mask) next = { ...l, mask: { ...l.mask, ox: u.x - l.x, oy: u.y - l.y, w: u.w, h: u.h } };
  else if (l.kind === 'pixel') {
    // Die (verknüpfte) Maske bleibt an ihrer Stelle im Dokument.
    const mask = l.mask ? { ...l.mask, ox: l.mask.ox + (l.x - u.x), oy: l.mask.oy + (l.y - u.y) } : l.mask;
    next = { ...l, x: u.x, y: u.y, width: u.w, height: u.h, mask };
  } else next = l;
  const grown: BildDoc = { ...doc, layers: doc.layers.map((x) => (x.id === l.id ? next : x)) };
  return { target: { ...t, layer: next, ox: u.x, oy: u.y, w: u.w, h: u.h }, doc: grown, prior: [{ layerId: t.key, tiles: [], replace: { w: t.w, h: t.h, data: old } }] };
}
