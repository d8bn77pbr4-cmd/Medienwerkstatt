import { applyAdjustment, isIdentity } from '../../domain/bild/adjust';
import { blendOp } from '../../domain/bild/blend';
import { maskKey } from '../../domain/bild/doc';
import { layoutText, cssFont, type TextLayout } from '../../domain/bild/text';
import { boundsOf, layerMatrix, rectCorners, applyMatrix, type Matrix } from '../../domain/bild/transform';
import type { Adjustment, BildDoc, Layer, LayerMask, Point, Rect, ShapeLayer, TextLayer } from '../../domain/bild/types';
import type { LayerPixels } from '../../state/bildPixels';

/** Fertig gezeichnete Ebene: Bildquelle, Lage im Dokument (`x`, `y`, `w`, `h` ohne Transformation), Matrix (Dokument→Dokument) und Umriss im Dokument (`box`). */
export type Raster = { source: CanvasImageSource; x: number; y: number; w: number; h: number; m?: Matrix; box: Rect };

type Cached = { key: string; canvas: HTMLCanvasElement; dx: number; dy: number; layout?: TextLayout };

export const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Rechteck mit runden Ecken ohne `roundRect` (gibt es erst ab Safari 16). */
export function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rr === 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Form in einen Kontext zeichnen (Ursprung = linke obere Ecke der Form). */
export function drawShape(ctx: CanvasRenderingContext2D, l: Pick<ShapeLayer, 'shape' | 'width' | 'height' | 'fill' | 'stroke' | 'strokeWidth' | 'radius'>, ox = 0, oy = 0): void {
  if (l.shape === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(ox + l.width / 2, oy + l.height / 2, l.width / 2, l.height / 2, 0, 0, Math.PI * 2);
  } else roundedRectPath(ctx, ox, oy, l.width, l.height, l.radius);
  if (l.fill) {
    ctx.fillStyle = l.fill;
    ctx.fill();
  }
  if (l.stroke && l.strokeWidth > 0) {
    ctx.strokeStyle = l.stroke;
    ctx.lineWidth = l.strokeWidth;
    ctx.stroke();
  }
}

/** Raster mit Matrix in einen Kontext zeichnen (Vorschaubilder, Zusammensetzen); `ox`/`oy`/`k` = Verschiebung und Maßstab des Ziels. */
export function drawRaster(ctx: CanvasRenderingContext2D, r: Raster, k = 1, ox = 0, oy = 0): void {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(k, k);
  if (r.m) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.transform(...r.m);
  }
  ctx.drawImage(r.source, r.x, r.y);
  ctx.restore();
}

/** Verschiebung/Skalierung einer Ebene während „Frei transformieren“ (Vorschau, noch kein Protokollschritt). */
export type TransformOverride = { layerId: string; m: Matrix };
/** Direkte Korrektur (⌘L, ⌘M, ⌘U) als Vorschau auf einer Pixelebene. */
export type PendingAdjustment = { layerId: string; adjustment: Adjustment };

const maskRectOf = (l: Layer, m: LayerMask): Rect => ({ x: l.x + m.ox, y: l.y + m.oy, w: m.w, h: m.h });

/**
 * Setzt das Dokument in einem Canvas in voller Auflösung zusammen (nur normale DOM-Canvas, kein OffscreenCanvas: Safari 15).
 * Neu gezeichnet wird nur das schmutzige Rechteck; Text- und Formebenen liegen fertig gezeichnet im Zwischenspeicher, bis sich ihr
 * Inhalt (nicht ihre Lage) ändert. Ebenen mit Füllmethode oder Maske laufen über eine Zwischenfläche (Deckkraft und Maske
 * wirken so zusammen richtig), Einstellungsebenen rechnen die Pixel darunter um. Die Ansicht skaliert danach nur dieses eine Bild.
 */
export class Compositor {
  readonly canvas: HTMLCanvasElement = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D | null = this.canvas.getContext('2d', { willReadFrequently: true });
  private cache = new Map<string, Cached>();
  private measureCtx: CanvasRenderingContext2D | null = document.createElement('canvas').getContext('2d');
  /** Zwischenflächen für Ebenen mit Maske oder Füllmethode. */
  private tmp = [document.createElement('canvas'), document.createElement('canvas')];
  /** Deckkraft-Fassung der Masken (Alpha = Maskenwert), je Ebene; wird bei Pixeländerungen verworfen. */
  private alphas = new Map<string, HTMLCanvasElement>();
  /** Ausgeblendete Ebene (Text in Bearbeitung: das Eingabefeld zeigt ihn). */
  hidden: string | null = null;
  /** Ebene, deren Maske allein gezeigt wird (⌥-Klick auf die Maskenminiatur). */
  soloMask: string | null = null;
  override: TransformOverride | null = null;
  pending: PendingAdjustment | null = null;
  /** Fertig zusammengesetzte Ebenen unterhalb der aktiven während eines Strichs: Teilbereiche müssen nur noch die Ebenen darüber zeichnen. */
  private under: { canvas: HTMLCanvasElement; layers: Layer[]; index: number } | null = null;

  constructor(private readonly px: LayerPixels) {}

  /** Textsatz einer Textebene mit echter Schriftbreite. */
  layout(l: TextLayer): TextLayout {
    const ctx = this.measureCtx;
    if (ctx) ctx.font = cssFont(l);
    return layoutText(l, (s) => (ctx ? ctx.measureText(s).width : s.length * l.size * 0.55));
  }

  private textRaster(l: TextLayer): Cached | null {
    const key = JSON.stringify([l.text, l.font, l.size, l.color, l.align, l.bold, l.italic, l.lineHeight]);
    const hit = this.cache.get(l.id);
    if (hit && hit.key === key) return hit;
    const layout = this.layout(l);
    const pad = Math.ceil(l.size * 0.3);
    const c = hit?.canvas ?? document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(layout.box.w + pad * 2));
    c.height = Math.max(1, Math.ceil(layout.box.h + pad * 2));
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.font = cssFont(l);
    ctx.fillStyle = l.color;
    ctx.textBaseline = 'top';
    for (const line of layout.lines) ctx.fillText(line.text, pad + line.x, pad + line.y);
    const entry = { key, canvas: c, dx: layout.box.x - l.x - pad, dy: -pad, layout };
    this.cache.set(l.id, entry);
    return entry;
  }

  private shapeRaster(l: ShapeLayer): Cached | null {
    const key = JSON.stringify([l.shape, l.width, l.height, l.fill, l.stroke, l.strokeWidth, l.radius]);
    const hit = this.cache.get(l.id);
    if (hit && hit.key === key) return hit;
    const pad = Math.ceil(l.stroke ? l.strokeWidth : 0) + 1;
    const c = hit?.canvas ?? document.createElement('canvas');
    c.width = l.width + pad * 2;
    c.height = l.height + pad * 2;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, c.width, c.height);
    drawShape(ctx, l, pad, pad);
    const entry = { key, canvas: c, dx: -pad, dy: -pad };
    this.cache.set(l.id, entry);
    return entry;
  }

  /** Rahmen der Ebene ohne Transformation (Text: gesetzter Kasten; Pixel: ganze Fläche; Einstellungsebene: leer). */
  baseBounds(l: Layer): Rect {
    if (l.kind === 'text') return this.layout(l).box;
    if (l.kind === 'pixel') {
      const c = this.px.canvas(l.id);
      return { x: l.x, y: l.y, w: c?.width ?? l.width, h: c?.height ?? l.height };
    }
    if (l.kind === 'shape') return { x: l.x, y: l.y, w: l.width, h: l.height };
    return { x: l.x, y: l.y, w: 0, h: 0 };
  }

  private matrixOf(l: Layer, base: Rect): Matrix | undefined {
    if (this.override && this.override.layerId === l.id) return this.override.m;
    if (l.kind === 'text' || l.kind === 'shape') return layerMatrix(l.tf, { x: base.x + base.w / 2, y: base.y + base.h / 2 }) ?? undefined;
    return undefined;
  }

  /** Bildquelle der Ebene samt Lage (Pixel: ihr Canvas; Text/Form: zwischengespeichert). */
  raster(l: Layer): Raster | null {
    if (l.kind === 'adjustment') return null;
    let src: CanvasImageSource;
    let x: number, y: number, w: number, h: number;
    if (l.kind === 'pixel') {
      const c = this.px.canvas(l.id);
      if (!c) return null;
      src = c;
      [x, y, w, h] = [l.x, l.y, c.width, c.height];
    } else {
      const r = l.kind === 'text' ? this.textRaster(l) : this.shapeRaster(l);
      if (!r) return null;
      src = r.canvas;
      [x, y, w, h] = [l.x + r.dx, l.y + r.dy, r.canvas.width, r.canvas.height];
    }
    // Drehpunkt = Mitte des Rahmens ohne Transformation (bei Text/Form der Kasten, nicht der Zwischenspeicher).
    const m = this.matrixOf(l, l.kind === 'pixel' ? { x, y, w, h } : this.baseBounds(l));
    const box = m ? boundsOf(rectCorners({ x, y, w, h }).map((p) => applyMatrix(m, p))) : { x, y, w, h };
    return { source: src, x, y, w, h, m, box };
  }

  /** Sichtbarer Rahmen einer Ebene im Dokument (mit Transformation: umfassendes Rechteck). */
  bounds(l: Layer): Rect {
    const b = this.baseBounds(l);
    const m = this.matrixOf(l, b);
    return m ? boundsOf(rectCorners(b).map((p) => applyMatrix(m, p))) : b;
  }

  /** Ecken des (gedrehten) Rahmens im Dokument. */
  outline(l: Layer): Point[] {
    const b = this.baseBounds(l);
    const m = this.matrixOf(l, b);
    return rectCorners(b).map((p) => (m ? applyMatrix(m, p) : p));
  }

  /** Zwischenspeicher für Ebenen, die es nicht mehr gibt, leeren. */
  prune(doc: BildDoc): void {
    const ids = new Set(doc.layers.map((l) => l.id));
    for (const id of this.cache.keys()) if (!ids.has(id)) this.cache.delete(id);
    for (const id of this.alphas.keys()) if (!ids.has(id)) this.alphas.delete(id);
  }

  // ---------- Masken ----------

  /** Maske der Ebene als Graustufen-Fläche (255 = sichtbar), wenn sie vorhanden ist. */
  maskCanvas(l: Layer): HTMLCanvasElement | null {
    return l.mask ? this.px.canvas(maskKey(l.id)) : null;
  }

  /** Pixel der Masken haben sich geändert: abgeleitete Flächen verwerfen. */
  invalidateMasks(): void {
    this.alphas.clear();
  }

  /** Während des Malens auf der Maske nur das Rechteck (Maskenkoordinaten) der abgeleiteten Fläche nachziehen. */
  refreshMask(layerId: string, r: Rect): void {
    const a = this.alphas.get(layerId);
    const raw = this.px.canvas(maskKey(layerId));
    if (!a || !raw) return;
    if (a.width !== raw.width || a.height !== raw.height) {
      this.alphas.delete(layerId);
      return;
    }
    const x = Math.max(0, Math.floor(r.x));
    const y = Math.max(0, Math.floor(r.y));
    const w = Math.min(raw.width, Math.ceil(r.x + r.w)) - x;
    const h = Math.min(raw.height, Math.ceil(r.y + r.h)) - y;
    if (w <= 0 || h <= 0) return;
    const src = raw.getContext('2d')?.getImageData(x, y, w, h);
    const actx = a.getContext('2d');
    if (!src || !actx) return;
    const d = src.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 3] = d[i];
      d[i] = d[i + 1] = d[i + 2] = 255;
    }
    actx.putImageData(src, x, y);
  }

  private alphaOf(l: Layer): HTMLCanvasElement | null {
    const raw = this.maskCanvas(l);
    if (!raw) return null;
    let a = this.alphas.get(l.id);
    if (a && a.width === raw.width && a.height === raw.height) return a;
    a = document.createElement('canvas');
    a.width = raw.width;
    a.height = raw.height;
    const src = raw.getContext('2d')?.getImageData(0, 0, raw.width, raw.height);
    const actx = a.getContext('2d');
    if (!src || !actx) return null;
    const d = src.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 3] = d[i];
      d[i] = d[i + 1] = d[i + 2] = 255;
    }
    actx.putImageData(src, 0, 0);
    this.alphas.set(l.id, a);
    return a;
  }

  /** Maskenwerte (0–255) für das Dokumentrechteck `r`; außerhalb der Maske 255. `null` ohne wirksame Maske. */
  maskValues(l: Layer, r: Rect): Uint8Array | null {
    const m = l.mask;
    const raw = this.maskCanvas(l);
    if (!m || !m.enabled || !raw) return null;
    const out = new Uint8Array(r.w * r.h).fill(255);
    const mr = maskRectOf(l, m);
    const x0 = Math.max(r.x, mr.x);
    const y0 = Math.max(r.y, mr.y);
    const x1 = Math.min(r.x + r.w, mr.x + mr.w);
    const y1 = Math.min(r.y + r.h, mr.y + mr.h);
    if (x1 <= x0 || y1 <= y0) return out;
    const d = raw.getContext('2d')?.getImageData(x0 - mr.x, y0 - mr.y, x1 - x0, y1 - y0)?.data;
    if (!d) return out;
    const w = x1 - x0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out[(y - r.y) * r.w + (x - r.x)] = d[((y - y0) * w + (x - x0)) * 4];
    return out;
  }

  // ---------- Zusammensetzen ----------

  private scratch(i: number, w: number, h: number): CanvasRenderingContext2D | null {
    const c = this.tmp[i];
    if (c.width < w) c.width = w;
    if (c.height < h) c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    return ctx;
  }

  /** Einstellungsebene: die Pixel darunter im Rechteck umrechnen (mit Deckkraft und Maske). */
  private drawAdjustment(ctx: CanvasRenderingContext2D, l: Layer & { kind: 'adjustment' }, r: Rect): void {
    if (isIdentity(l.adjustment)) return;
    const img = ctx.getImageData(r.x, r.y, r.w, r.h);
    applyAdjustment(img.data, l.adjustment, { opacity: l.opacity, mask: this.maskValues(l, r) });
    ctx.putImageData(img, r.x, r.y);
  }

  /** Eine Ebene in `ctx` (Dokumentkoordinaten) im Rechteck `r` über das bisherige Bild legen. */
  private drawLayer(ctx: CanvasRenderingContext2D, l: Layer, r: Rect): void {
    if (l.kind === 'adjustment') {
      this.drawAdjustment(ctx, l, r);
      return;
    }
    const ras = this.raster(l);
    if (!ras || !intersects(ras.box, r)) return;
    const op = blendOp(l.blendMode);
    const alpha = l.mask?.enabled ? this.alphaOf(l) : null;
    const pend = this.pending && this.pending.layerId === l.id ? this.pending.adjustment : null;
    if (!alpha && !pend && op === 'source-over') {
      ctx.globalAlpha = l.opacity;
      drawRaster(ctx, ras);
      ctx.globalAlpha = 1;
      return;
    }
    const t = this.scratch(0, r.w, r.h);
    if (!t) return;
    t.setTransform(1, 0, 0, 1, -r.x, -r.y);
    drawRaster(t, ras);
    t.setTransform(1, 0, 0, 1, 0, 0);
    if (pend) {
      const img = t.getImageData(0, 0, r.w, r.h);
      applyAdjustment(img.data, pend);
      t.putImageData(img, 0, 0);
    }
    if (alpha && l.mask) {
      const mr = maskRectOf(l, l.mask);
      const covers = mr.x <= r.x && mr.y <= r.y && mr.x + mr.w >= r.x + r.w && mr.y + mr.h >= r.y + r.h;
      t.globalCompositeOperation = 'destination-in';
      if (covers) t.drawImage(alpha, mr.x - r.x, mr.y - r.y);
      else {
        // Außerhalb der Maske ist die Ebene sichtbar: Deckfläche mit Loch, in das die Maske kommt.
        const m2 = this.scratch(1, r.w, r.h);
        if (m2) {
          m2.fillStyle = '#000000';
          m2.fillRect(0, 0, r.w, r.h);
          m2.clearRect(mr.x - r.x, mr.y - r.y, mr.w, mr.h);
          m2.drawImage(alpha, mr.x - r.x, mr.y - r.y);
          t.drawImage(this.tmp[1], 0, 0, r.w, r.h, 0, 0, r.w, r.h);
        }
      }
      t.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = l.opacity;
    ctx.globalCompositeOperation = op;
    ctx.drawImage(this.tmp[0], 0, 0, r.w, r.h, r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private normRect(doc: { width: number; height: number }, rect: Rect | null): Rect | null {
    if (!rect) return { x: 0, y: 0, w: doc.width, h: doc.height };
    const x = Math.max(0, Math.floor(rect.x));
    const y = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(doc.width, Math.ceil(rect.x + rect.w));
    const y1 = Math.min(doc.height, Math.ceil(rect.y + rect.h));
    return x1 <= x || y1 <= y ? null : { x, y, w: x1 - x, h: y1 - y };
  }

  /**
   * Merkt das Bild aus den Ebenen unterhalb von `index` (0 = unterste) für Teilbereiche, solange gemalt wird. Gilt nur für genau
   * dieses Ebenen-Feld (`doc.layers`); jede Änderung des Dokuments oder der Pixel muss `unfreeze` aufrufen.
   */
  freezeBelow(doc: BildDoc, index: number): void {
    this.under = null;
    if (index <= 0 || this.soloMask) return;
    const c = document.createElement('canvas');
    c.width = doc.width;
    c.height = doc.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const r = { x: 0, y: 0, w: doc.width, h: doc.height };
    this.paintBackground(ctx, doc, r);
    for (const l of doc.layers.slice(0, index)) if (l.visible && l.opacity > 0 && l.id !== this.hidden) this.drawLayer(ctx, l, r);
    this.under = { canvas: c, layers: doc.layers, index };
  }

  unfreeze(): void {
    if (this.under) {
      this.under.canvas.width = this.under.canvas.height = 0;
      this.under = null;
    }
  }

  private paintBackground(ctx: CanvasRenderingContext2D, doc: BildDoc, r: Rect): void {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (doc.background === 'transparent') ctx.clearRect(r.x, r.y, r.w, r.h);
    else {
      ctx.fillStyle = doc.background === 'black' ? '#000000' : '#ffffff';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
  }

  /**
   * Zusammensetzen: Hintergrund, dann alle sichtbaren Ebenen von unten nach oben mit Deckkraft, Füllmethode und Maske;
   * Einstellungsebenen wirken auf alles darunter. `rect` = nur dieser Bereich (Dokument-Pixel), sonst alles.
   */
  render(doc: BildDoc, rect: Rect | null = null): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.canvas.width !== doc.width || this.canvas.height !== doc.height) {
      this.canvas.width = doc.width;
      this.canvas.height = doc.height;
      rect = null;
    }
    const r = this.normRect(doc, rect);
    if (!r) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    const cached = rect !== null && this.under && this.under.layers === doc.layers && this.under.canvas.width === doc.width && this.under.canvas.height === doc.height ? this.under : null;
    if (cached) {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(cached.canvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      ctx.globalCompositeOperation = 'source-over';
    } else this.paintBackground(ctx, doc, r);
    const solo = this.soloMask ? doc.layers.find((l) => l.id === this.soloMask) : null;
    const soloRaw = solo ? this.maskCanvas(solo) : null;
    if (solo && soloRaw && solo.mask) {
      // Maske allein: Graustufenbild; außerhalb der Maske weiß (sichtbar).
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      const mr = maskRectOf(solo, solo.mask);
      ctx.drawImage(soloRaw, mr.x, mr.y);
      ctx.restore();
      return;
    }
    for (let i = cached ? cached.index : 0; i < doc.layers.length; i++) {
      const l = doc.layers[i];
      if (!l.visible || l.opacity <= 0 || l.id === this.hidden) continue;
      this.drawLayer(ctx, l, r);
    }
    ctx.restore();
  }

  /** Ebenen (unabhängig vom Dokument-Hintergrund) in ein neues Canvas in Dokumentgröße setzen: „Auf eine Ebene reduzieren“, Zusammenfügen. */
  flatten(doc: { width: number; height: number }, layers: Layer[]): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = doc.width;
    c.height = doc.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return c;
    const r = { x: 0, y: 0, w: doc.width, h: doc.height };
    for (const l of layers) {
      if (!l.visible || l.opacity <= 0) continue;
      this.drawLayer(ctx, l, r);
    }
    return c;
  }

  /** Farbe des zusammengesetzten Bildes an einem Dokumentpunkt (Pipette) oder `null` außerhalb. */
  sample(x: number, y: number): [number, number, number, number] | null {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.ctx || ix < 0 || iy < 0 || ix >= this.canvas.width || iy >= this.canvas.height) return null;
    const d = this.ctx.getImageData(ix, iy, 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }

  /** Oberste sichtbare Ebene unter dem Punkt (Pixelebenen: nur wo sie deckt); Einstellungsebenen zählen nicht. */
  hit(doc: BildDoc, x: number, y: number): Layer | null {
    for (let i = doc.layers.length - 1; i >= 0; i--) {
      const l = doc.layers[i];
      if (!l.visible || l.kind === 'adjustment') continue;
      const b = this.bounds(l);
      if (x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) continue;
      if (l.kind !== 'pixel') return l;
      const d = this.px.read(l.id, { x: Math.floor(x - l.x), y: Math.floor(y - l.y), w: 1, h: 1 });
      if (d && d[3] > 0) return l;
    }
    return null;
  }
}
