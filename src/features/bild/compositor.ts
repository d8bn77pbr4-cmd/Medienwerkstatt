import { layoutText, cssFont, type TextLayout } from '../../domain/bild/text';
import type { BildDoc, Layer, Rect, ShapeLayer, TextLayer } from '../../domain/bild/types';
import type { LayerPixels } from '../../state/bildPixels';

/** Fertig gezeichnete Ebene: Bildquelle und Lage im Dokument. */
export type Raster = { source: CanvasImageSource; x: number; y: number; w: number; h: number };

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

/**
 * Setzt das Dokument in einem Canvas in voller Auflösung zusammen (nur normale DOM-Canvas, kein OffscreenCanvas: Safari 15).
 * Neu gezeichnet wird nur das schmutzige Rechteck; Text- und Formebenen liegen fertig gezeichnet im Zwischenspeicher, bis sich ihr
 * Inhalt (nicht ihre Lage) ändert. Die Ansicht skaliert danach nur noch dieses eine Bild.
 */
export class Compositor {
  readonly canvas: HTMLCanvasElement = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D | null = this.canvas.getContext('2d');
  private cache = new Map<string, Cached>();
  private measureCtx: CanvasRenderingContext2D | null = document.createElement('canvas').getContext('2d');
  /** Ausgeblendete Ebene (Text in Bearbeitung: das Eingabefeld zeigt ihn). */
  hidden: string | null = null;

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

  /** Bildquelle der Ebene samt Lage (Pixel: ihr Canvas; Text/Form: zwischengespeichert). */
  raster(l: Layer): Raster | null {
    if (l.kind === 'pixel') {
      const c = this.px.canvas(l.id);
      return c ? { source: c, x: l.x, y: l.y, w: c.width, h: c.height } : null;
    }
    const r = l.kind === 'text' ? this.textRaster(l) : this.shapeRaster(l);
    return r ? { source: r.canvas, x: l.x + r.dx, y: l.y + r.dy, w: r.canvas.width, h: r.canvas.height } : null;
  }

  /** Sichtbarer Rahmen einer Ebene im Dokument (Text: gesetzter Kasten). */
  bounds(l: Layer): Rect {
    if (l.kind === 'text') return this.layout(l).box;
    return { x: l.x, y: l.y, w: l.width, h: l.height };
  }

  /** Zwischenspeicher für Ebenen, die es nicht mehr gibt, leeren. */
  prune(doc: BildDoc): void {
    const ids = new Set(doc.layers.map((l) => l.id));
    for (const id of this.cache.keys()) if (!ids.has(id)) this.cache.delete(id);
  }

  /**
   * Zusammensetzen: Hintergrund, dann alle sichtbaren Ebenen von unten nach oben mit ihrer Deckkraft. `rect` = nur dieser Bereich
   * (Dokument-Pixel), sonst alles.
   */
  render(doc: BildDoc, rect: Rect | null = null): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.canvas.width !== doc.width || this.canvas.height !== doc.height) {
      this.canvas.width = doc.width;
      this.canvas.height = doc.height;
      rect = null;
    }
    const full = { x: 0, y: 0, w: doc.width, h: doc.height };
    let r = full;
    if (rect) {
      const x = Math.max(0, Math.floor(rect.x));
      const y = Math.max(0, Math.floor(rect.y));
      const x1 = Math.min(doc.width, Math.ceil(rect.x + rect.w));
      const y1 = Math.min(doc.height, Math.ceil(rect.y + rect.h));
      if (x1 <= x || y1 <= y) return;
      r = { x, y, w: x1 - x, h: y1 - y };
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (doc.background === 'transparent') ctx.clearRect(r.x, r.y, r.w, r.h);
    else {
      ctx.fillStyle = doc.background === 'black' ? '#000000' : '#ffffff';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    for (const l of doc.layers) {
      if (!l.visible || l.opacity <= 0 || l.id === this.hidden) continue;
      const ras = this.raster(l);
      if (!ras || !intersects(ras, r)) continue;
      ctx.globalAlpha = l.opacity;
      ctx.drawImage(ras.source, ras.x, ras.y);
    }
    ctx.restore();
  }

  /** Farbe des zusammengesetzten Bildes an einem Dokumentpunkt (Pipette) oder `null` außerhalb. */
  sample(x: number, y: number): [number, number, number, number] | null {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.ctx || ix < 0 || iy < 0 || ix >= this.canvas.width || iy >= this.canvas.height) return null;
    const d = this.ctx.getImageData(ix, iy, 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }

  /** Oberste sichtbare Ebene unter dem Punkt (Pixelebenen: nur wo sie deckt). */
  hit(doc: BildDoc, x: number, y: number): Layer | null {
    for (let i = doc.layers.length - 1; i >= 0; i--) {
      const l = doc.layers[i];
      if (!l.visible) continue;
      const b = this.bounds(l);
      if (x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) continue;
      if (l.kind !== 'pixel') return l;
      const d = this.px.read(l.id, { x: Math.floor(x - l.x), y: Math.floor(y - l.y), w: 1, h: 1 });
      if (d && d[3] > 0) return l;
    }
    return null;
  }
}
