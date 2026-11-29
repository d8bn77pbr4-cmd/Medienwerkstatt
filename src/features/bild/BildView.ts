import { dabRect, brushSpacing, renderTip, stampsAlong } from '../../domain/bild/brush';
import { hexToRgb, rgbToHex, type RGB } from '../../domain/bild/color';
import { cropHandleAt, dragCrop, roundCrop, type CropHandle } from '../../domain/bild/crop';
import { activeLayer, addLayer, layerById, newShapeLayer, newTextLayer, nextLayerName, updateLayer } from '../../domain/bild/doc';
import { applyFill, floodRegion } from '../../domain/bild/fill';
import { renderGradient, snap45 } from '../../domain/bild/gradient';
import { TileSet, tilesFrom, type Tile } from '../../domain/bild/history';
import { combineMasks, dragRect, ellipseMask, maskAt, maskForLayer, polygonMask, rectMask } from '../../domain/bild/mask';
import { anchorFor } from '../../domain/bild/text';
import type { BildDoc, PixelLayer, Point, Rect } from '../../domain/bild/types';
import { uuid } from '../../domain/uuid';
import { bildPixels, useBild } from '../../state/bildStore';
import { commitText, paintTarget } from './actions';
import { useBildUi, type BildTool } from './bildUi';
import { intersects, drawShape } from './compositor';
import { compositor, makeCanvas, onInvalidate } from './runtime';
import { nextZoom, toDoc, toScreen, zoomAt, type View } from './view';

const PASTEBOARD = '#1e1e1e';
const store = () => useBild.getState();
const ui = () => useBildUi.getState();

type PaintGesture = {
  kind: 'paint';
  erase: boolean;
  layer: PixelLayer;
  last: Point;
  carry: number;
  spacing: number;
  tiles: TileSet;
  backup: HTMLCanvasElement;
  stroke: HTMLCanvasElement;
  tip: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  opacity: number;
  flow: number;
  size: number;
};
type Gesture =
  | { kind: 'pan'; start: Point; view0: View }
  | { kind: 'move'; layerId: string; start: Point; x0: number; y0: number; moved: boolean }
  | { kind: 'select'; shape: 'rect' | 'ellipse' | 'lasso'; start: Point; cur: Point; pts: Point[]; screenStart: Point; alt: boolean; shift: boolean }
  | PaintGesture
  | { kind: 'gradient'; start: Point; cur: Point }
  | { kind: 'shape'; start: Point; cur: Point }
  | { kind: 'crop'; handle: CropHandle | 'new'; start: Point; rect0: Rect }
  | { kind: 'eyedrop'; alt: boolean }
  | { kind: 'zoom'; at: Point; out: boolean };

/** Wiederverwendete Zwischenflächen für Pinselstriche (nur DOM-Canvas). */
const scratch = { backup: makeCanvas(1, 1), stroke: makeCanvas(1, 1), masked: makeCanvas(1, 1) };
function sized(c: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  } else c.getContext('2d')?.clearRect(0, 0, w, h);
  return c;
}

let tipCache: { key: string; canvas: HTMLCanvasElement } | null = null;
function tipCanvas(size: number, hardness: number, rgb: RGB): HTMLCanvasElement {
  const key = `${size}|${hardness}|${rgb.join(',')}`;
  if (tipCache?.key === key) return tipCache.canvas;
  const { side, alpha } = renderTip(size, hardness);
  const c = makeCanvas(side, side);
  const ctx = c.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(side, side);
    for (let i = 0; i < alpha.length; i++) {
      img.data[i * 4] = rgb[0];
      img.data[i * 4 + 1] = rgb[1];
      img.data[i * 4 + 2] = rgb[2];
      img.data[i * 4 + 3] = alpha[i];
    }
    ctx.putImageData(img, 0, 0);
  }
  tipCache = { key, canvas: c };
  return c;
}

function clipRect(r: Rect, w: number, h: number): Rect | null {
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(w, Math.ceil(r.x + r.w));
  const y1 = Math.min(h, Math.ceil(r.y + r.h));
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}

/** Schachbrett für Transparenz (fest in Bildschirmgröße wie in Photoshop). */
function checkerPattern(ctx: CanvasRenderingContext2D, dpr: number): CanvasPattern | null {
  const s = Math.round(8 * dpr);
  const c = makeCanvas(s * 2, s * 2);
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, s * 2, s * 2);
  g.fillStyle = '#cccccc';
  g.fillRect(0, 0, s, s);
  g.fillRect(s, s, s, s);
  return ctx.createPattern(c, 'repeat');
}

/**
 * Arbeitsfläche des Bildprogramms ohne React: zeichnet das zusammengesetzte Bild in Zoom und Lage der Ansicht, darüber eine
 * zweite Fläche für Auswahl („laufende Ameisen“), Freistellungsrahmen und Vorschauen, und setzt Zeigereingaben in Werkzeuge um.
 * Während eines Pinselstrichs wird nur das berührte Rechteck neu zusammengesetzt.
 */
export class BildView {
  private display: HTMLCanvasElement;
  private overlay: HTMLCanvasElement;
  private dpr = 1;
  private size = { w: 0, h: 0 };
  private frame = 0;
  private needs = { composite: false, display: false, overlay: false };
  private gesture: Gesture | null = null;
  private pointer: Point | null = null;
  private antsPhase = 0;
  private antsTimer: ReturnType<typeof setInterval> | null = null;
  /** Vorschau beim Verschieben (Dokument mit neuer Ebenenlage, noch kein Protokollschritt). */
  private preview: BildDoc | null = null;
  private lastPaint: { layerId: string; p: Point } | null = null;
  private pattern: CanvasPattern | null = null;
  private offs: (() => void)[] = [];
  private ro: ResizeObserver | null = null;
  private lastDoc: BildDoc | null = null;

  constructor(private readonly host: HTMLElement) {
    this.display = document.createElement('canvas');
    this.display.className = 'bild-canvas';
    this.display.setAttribute('aria-hidden', 'true');
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'bild-overlay';
    this.overlay.setAttribute('data-testid', 'bild-canvas');
    this.overlay.setAttribute('aria-hidden', 'true');
    host.append(this.display, this.overlay);
    this.overlay.addEventListener('pointerdown', this.onDown);
    this.overlay.addEventListener('pointermove', this.onMove);
    this.overlay.addEventListener('pointerup', this.onUp);
    this.overlay.addEventListener('pointercancel', this.onCancel);
    this.overlay.addEventListener('pointerleave', this.onLeave);
    this.overlay.addEventListener('wheel', this.onWheel, { passive: false });
    this.overlay.addEventListener('dblclick', this.onDblClick);
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(host);
    }
    this.resize();
    this.offs.push(
      useBild.subscribe((s, prev) => {
        if (s.doc !== prev.doc || s.pixelRev !== prev.pixelRev) {
          this.preview = null;
          if (s.doc) compositor().prune(s.doc);
          this.schedule('composite');
        }
      }),
      useBildUi.subscribe((s, prev) => {
        if (s.view !== prev.view) this.schedule('display');
        if (s.selection !== prev.selection) this.syncAnts();
        if (s.selection !== prev.selection || s.crop !== prev.crop || s.tool !== prev.tool || s.brush !== prev.brush || s.eraser !== prev.eraser || s.editing !== prev.editing) this.schedule('overlay');
        if (s.tool !== prev.tool || s.spaceHand !== prev.spaceHand) this.updateCursor();
        if (s.editing !== prev.editing) this.schedule('composite');
      }),
      onInvalidate(() => this.schedule('composite')),
    );
    this.updateCursor();
    this.schedule('composite');
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    if (this.antsTimer) clearInterval(this.antsTimer);
    this.ro?.disconnect();
    for (const off of this.offs) off();
    this.overlay.removeEventListener('pointerdown', this.onDown);
    this.overlay.removeEventListener('pointermove', this.onMove);
    this.overlay.removeEventListener('pointerup', this.onUp);
    this.overlay.removeEventListener('pointercancel', this.onCancel);
    this.overlay.removeEventListener('pointerleave', this.onLeave);
    this.overlay.removeEventListener('wheel', this.onWheel);
    this.overlay.removeEventListener('dblclick', this.onDblClick);
    this.display.remove();
    this.overlay.remove();
  }

  private get doc(): BildDoc | null {
    return this.preview ?? store().doc;
  }

  private resize(): void {
    const r = this.host.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const first = this.size.w <= 1;
    if (w === this.size.w && h === this.size.h && dpr === this.dpr) return;
    this.size = { w, h };
    this.dpr = dpr;
    for (const c of [this.display, this.overlay]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    this.pattern = null;
    useBildUi.getState().setViewport({ w, h });
    const doc = store().doc;
    if (first && doc && w > 1) ui().fit(doc);
    this.schedule('display');
    this.schedule('overlay');
  }

  /** Neu zeichnen im nächsten Bild (zusammengefasst). */
  schedule(what: 'composite' | 'display' | 'overlay'): void {
    this.needs[what] = true;
    if (what === 'composite') this.needs.display = true;
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.flushFrame();
    });
  }

  private flushFrame(): void {
    const doc = this.doc;
    if (this.needs.composite && doc) {
      compositor().render(doc);
      this.lastDoc = doc;
    }
    if (this.needs.display) this.drawDisplay();
    if (this.needs.display || this.needs.overlay) this.drawOverlay();
    this.needs = { composite: false, display: false, overlay: false };
  }

  /** Nur ein Teil hat sich geändert (Pinsel): diesen Bereich sofort neu zusammensetzen. */
  private compositeRect(r: Rect): void {
    const doc = this.doc;
    if (!doc) return;
    if (this.lastDoc !== doc) {
      this.schedule('composite');
      return;
    }
    compositor().render(doc, r);
    this.schedule('display');
  }

  private drawDisplay(): void {
    const ctx = this.display.getContext('2d');
    const doc = this.doc;
    if (!ctx) return;
    const { zoom, x, y } = ui().view;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PASTEBOARD;
    ctx.fillRect(0, 0, this.display.width, this.display.height);
    if (!doc) return;
    const rx = Math.round(x * dpr);
    const ry = Math.round(y * dpr);
    const rw = Math.round(doc.width * zoom * dpr);
    const rh = Math.round(doc.height * zoom * dpr);
    // Schachbrett unter dem Bild, wenn der Hintergrund transparent ist.
    if (doc.background === 'transparent') {
      if (!this.pattern) this.pattern = checkerPattern(ctx, dpr);
      ctx.fillStyle = this.pattern ?? '#ffffff';
      ctx.fillRect(rx, ry, rw, rh);
    }
    ctx.imageSmoothingEnabled = zoom < 2;
    ctx.drawImage(compositor().canvas, rx, ry, rw, rh);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx - 0.5, ry - 0.5, rw + 1, rh + 1);
  }

  // ---------- Überlagerung ----------

  private syncAnts(): void {
    const on = !!ui().selection;
    if (on && !this.antsTimer) {
      this.antsTimer = setInterval(() => {
        this.antsPhase = (this.antsPhase + 1) % 8;
        this.schedule('overlay');
      }, 140);
    } else if (!on && this.antsTimer) {
      clearInterval(this.antsTimer);
      this.antsTimer = null;
    }
  }

  private docPath(ctx: CanvasRenderingContext2D, v: View): void {
    ctx.setTransform(this.dpr * v.zoom, 0, 0, this.dpr * v.zoom, this.dpr * v.x, this.dpr * v.y);
  }

  private ants(ctx: CanvasRenderingContext2D, v: View, path: () => void): void {
    const z = v.zoom;
    this.docPath(ctx, v);
    ctx.lineWidth = 1 / z;
    ctx.setLineDash([4 / z, 4 / z]);
    ctx.strokeStyle = '#000000';
    ctx.lineDashOffset = -this.antsPhase / z;
    path();
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineDashOffset = -(this.antsPhase + 4) / z;
    path();
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawOverlay(): void {
    const ctx = this.overlay.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    const doc = this.doc;
    if (!doc) return;
    const s = ui();
    const v = s.view;
    const g = this.gesture;
    // Auswahl
    if (s.edges) {
      const edges = s.edges;
      this.ants(ctx, v, () => {
        ctx.beginPath();
        for (const e of edges) {
          ctx.moveTo(e.x1, e.y1);
          ctx.lineTo(e.x2, e.y2);
        }
      });
    }
    // Rahmen der aktiven Ebene beim Verschieben
    const tool = this.effectiveTool();
    const al = activeLayer(doc);
    if (tool === 'move' && al && al.visible) {
      const b = compositor().bounds(al);
      this.docPath(ctx, v);
      ctx.lineWidth = 1 / v.zoom;
      ctx.strokeStyle = 'rgba(122,162,255,0.9)';
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
    if (g?.kind === 'select') {
      const r = dragRect(g.start, g.cur, g.shift, g.alt);
      this.ants(ctx, v, () => {
        ctx.beginPath();
        if (g.shape === 'rect') ctx.rect(r.x, r.y, r.w, r.h);
        else if (g.shape === 'ellipse') ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.max(0, r.w / 2), Math.max(0, r.h / 2), 0, 0, Math.PI * 2);
        else {
          g.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        }
      });
    }
    if (g?.kind === 'shape') {
      const r = dragRect(g.start, g.cur, this.shift, this.alt);
      this.docPath(ctx, v);
      ctx.globalAlpha = 0.8;
      drawShape(ctx, { shape: s.shapeKind, width: r.w, height: r.h, fill: s.fg, stroke: s.shape.stroke, strokeWidth: s.shape.stroke ? s.shape.strokeWidth : 0, radius: s.shape.radius }, r.x, r.y);
      ctx.globalAlpha = 1;
    }
    if (g?.kind === 'gradient') {
      const a = toScreen(v, g.start);
      const b = toScreen(v, g.cur);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      for (const p of [a, b]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#000000';
        ctx.stroke();
      }
    }
    if (s.crop && s.tool === 'crop') this.drawCrop(ctx, v, s.crop);
    if (s.editing) {
      const b = compositor().layout(s.editing.draft).box;
      this.docPath(ctx, v);
      ctx.lineWidth = 1 / v.zoom;
      ctx.setLineDash([3 / v.zoom, 3 / v.zoom]);
      ctx.strokeStyle = 'rgba(122,162,255,0.9)';
      ctx.strokeRect(b.x - 2 / v.zoom, b.y, Math.max(b.w, 1) + 4 / v.zoom, b.h);
      ctx.setLineDash([]);
    }
    // Pinselspitze am Zeiger
    if ((tool === 'brush' || tool === 'eraser') && this.pointer) {
      const size = tool === 'brush' ? s.brush.size : s.eraser.size;
      const p = toScreen(v, this.pointer);
      const r = Math.max(1, (size * v.zoom) / 2);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawCrop(ctx: CanvasRenderingContext2D, v: View, crop: Rect): void {
    const a = toScreen(v, { x: crop.x, y: crop.y });
    const w = crop.w * v.zoom;
    const h = crop.h * v.zoom;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.rect(0, 0, this.size.w, this.size.h);
    ctx.rect(a.x, a.y, w, h);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(a.x + 0.5, a.y + 0.5, w - 1, h - 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    for (const k of [1 / 3, 2 / 3]) {
      ctx.moveTo(a.x + w * k, a.y);
      ctx.lineTo(a.x + w * k, a.y + h);
      ctx.moveTo(a.x, a.y + h * k);
      ctx.lineTo(a.x + w, a.y + h * k);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    for (const [hx, hy] of [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]]) ctx.fillRect(a.x + w * hx - 4, a.y + h * hy - 4, 8, 8);
  }

  // ---------- Zeiger ----------

  private shift = false;
  private alt = false;

  private effectiveTool(): BildTool {
    const s = ui();
    return s.spaceHand ? 'hand' : s.tool;
  }

  private updateCursor(): void {
    const tool = this.effectiveTool();
    const map: Record<BildTool, string> = {
      move: 'move', marquee: 'crosshair', lasso: 'crosshair', brush: 'none', eraser: 'none', fill: 'crosshair', text: 'text', shape: 'crosshair',
      crop: 'crosshair', eyedropper: 'crosshair', hand: this.gesture?.kind === 'pan' ? 'grabbing' : 'grab', zoom: 'zoom-in',
    };
    this.overlay.style.cursor = map[tool];
  }

  private screenPoint(e: PointerEvent | MouseEvent): Point {
    const r = this.overlay.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.gesture) return;
    const doc = store().doc;
    if (!doc) return;
    // Kein Fokuswechsel und keine Textauswahl durch den Klick (das Eingabefeld für Text behält den Fokus).
    e.preventDefault();
    // Fokus aus Bedienelementen nehmen, damit Kürzel (B, [, ] …) gleich wieder wirken.
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body && !ui().editing) document.activeElement.blur();
    const sp = this.screenPoint(e);
    const p = toDoc(ui().view, sp);
    this.shift = e.shiftKey;
    this.alt = e.altKey;
    const tool = this.effectiveTool();
    if (ui().editing && tool !== 'text') commitText();
    const g = this.begin(tool, doc, p, sp, e);
    if (!g) return;
    this.gesture = g;
    this.overlay.setPointerCapture?.(e.pointerId);
    this.updateCursor();
    this.schedule('overlay');
  };

  private onMove = (e: PointerEvent): void => {
    const sp = this.screenPoint(e);
    const p = toDoc(ui().view, sp);
    this.pointer = p;
    this.shift = e.shiftKey;
    this.alt = e.altKey;
    const g = this.gesture;
    if (g) this.update(g, p, sp);
    const tool = this.effectiveTool();
    if (g || tool === 'brush' || tool === 'eraser') this.schedule('overlay');
  };

  private onUp = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g) return;
    const sp = this.screenPoint(e);
    const p = toDoc(ui().view, sp);
    this.gesture = null;
    this.overlay.releasePointerCapture?.(e.pointerId);
    this.finish(g, p, sp);
    this.updateCursor();
    this.schedule('overlay');
  };

  private onCancel = (): void => {
    const g = this.gesture;
    this.gesture = null;
    if (g?.kind === 'paint') this.finish(g, g.last, { x: 0, y: 0 });
    else if (g?.kind === 'move') {
      this.preview = null;
      this.schedule('composite');
    }
    this.updateCursor();
    this.schedule('overlay');
  };

  private onLeave = (): void => {
    if (this.gesture) return;
    this.pointer = null;
    this.schedule('overlay');
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const v = ui().view;
    const sp = this.screenPoint(e);
    // Zusammenziehen auf dem Trackpad (Strg) oder ⌥ + Rad: zoomen; sonst verschieben.
    if (e.ctrlKey || e.altKey) {
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
      ui().setView(zoomAt(v, v.zoom * factor, sp));
    } else ui().setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
  };

  private onDblClick = (e: MouseEvent): void => {
    const tool = this.effectiveTool();
    const doc = store().doc;
    if (!doc) return;
    // Doppelklick wie in Photoshop: Hand = ganzes Bild, Zoom = 100 %.
    if (tool === 'hand') ui().fit(doc);
    else if (tool === 'zoom') ui().setView(zoomAt(ui().view, 1, this.screenPoint(e)));
  };

  private begin(tool: BildTool, doc: BildDoc, p: Point, sp: Point, e: PointerEvent): Gesture | null {
    const s = ui();
    switch (tool) {
      case 'hand':
        return { kind: 'pan', start: sp, view0: s.view };
      case 'zoom':
        return { kind: 'zoom', at: sp, out: e.altKey };
      case 'move': {
        const l = activeLayer(doc);
        if (!l) return null;
        if (l.locked) {
          s.showNotice('Die Ebene ist gesperrt. Entsperre sie im Bedienfeld „Ebenen“.');
          return null;
        }
        return { kind: 'move', layerId: l.id, start: p, x0: l.x, y0: l.y, moved: false };
      }
      case 'marquee':
      case 'lasso':
        return { kind: 'select', shape: tool === 'lasso' ? 'lasso' : s.marquee, start: p, cur: p, pts: [p], screenStart: sp, alt: e.altKey, shift: e.shiftKey };
      case 'brush':
      case 'eraser':
        return this.beginPaint(tool === 'eraser', p, e.shiftKey);
      case 'fill':
        if (s.fillMode === 'gradient') return paintTarget() ? { kind: 'gradient', start: p, cur: p } : null;
        this.bucket(p);
        return null;
      case 'shape':
        return { kind: 'shape', start: p, cur: p };
      case 'crop': {
        const crop = s.crop ?? { x: 0, y: 0, w: doc.width, h: doc.height };
        const handle = cropHandleAt(crop, p, 8 / s.view.zoom);
        return { kind: 'crop', handle: handle ?? 'new', start: p, rect0: crop };
      }
      case 'eyedropper':
        this.pick(p, e.altKey);
        return { kind: 'eyedrop', alt: e.altKey };
      case 'text':
        this.textAt(doc, p);
        return null;
    }
  }

  private update(g: Gesture, p: Point, sp: Point): void {
    const s = ui();
    switch (g.kind) {
      case 'pan':
        s.setView({ ...g.view0, x: g.view0.x + sp.x - g.start.x, y: g.view0.y + sp.y - g.start.y });
        return;
      case 'move': {
        const doc = store().doc;
        if (!doc) return;
        const dx = Math.round(p.x - g.start.x);
        const dy = Math.round(p.y - g.start.y);
        g.moved = g.moved || dx !== 0 || dy !== 0;
        this.preview = updateLayer(doc, g.layerId, { x: g.x0 + dx, y: g.y0 + dy });
        this.schedule('composite');
        return;
      }
      case 'select':
        g.cur = p;
        g.shift = this.shift;
        g.alt = this.alt;
        if (g.shape === 'lasso') {
          const last = g.pts[g.pts.length - 1];
          if (Math.hypot(p.x - last.x, p.y - last.y) * s.view.zoom >= 2) g.pts.push(p);
        }
        return;
      case 'paint':
        this.paintTo(g, p);
        return;
      case 'gradient':
        g.cur = this.shift ? snap45(g.start, p) : p;
        return;
      case 'shape':
        g.cur = p;
        return;
      case 'crop': {
        const dx = p.x - g.start.x;
        const dy = p.y - g.start.y;
        const r = g.handle === 'new' ? dragRect(g.start, p, this.shift, this.alt) : dragCrop(g.rect0, g.handle, dx, dy, this.shift);
        s.setCrop(r.w >= 1 && r.h >= 1 ? r : g.rect0);
        return;
      }
      case 'eyedrop':
        this.pick(p, g.alt);
        return;
      case 'zoom':
        return;
    }
  }

  private finish(g: Gesture, p: Point, sp: Point): void {
    const s = ui();
    const doc = store().doc;
    switch (g.kind) {
      case 'move': {
        const next = this.preview;
        this.preview = null;
        if (doc && next && g.moved) store().commit('Verschieben', next);
        else this.schedule('composite');
        return;
      }
      case 'select': {
        if (!doc) return;
        const tiny = Math.hypot(sp.x - g.screenStart.x, sp.y - g.screenStart.y) < 3;
        if (tiny && g.shape !== 'lasso') {
          // Klick ohne Ziehen: Auswahl aufheben (nur „Neue Auswahl“).
          if (s.selectMode === 'replace') s.setSelection(null);
          return;
        }
        const r = dragRect(g.start, g.cur, g.shift, g.alt);
        const m =
          g.shape === 'rect' ? rectMask(doc.width, doc.height, r) : g.shape === 'ellipse' ? ellipseMask(doc.width, doc.height, r) : polygonMask(doc.width, doc.height, [...g.pts, p]);
        s.setSelection(combineMasks(s.selection, m, s.selectMode));
        return;
      }
      case 'paint':
        this.endPaint(g);
        return;
      case 'gradient':
        this.gradientFill(g.start, this.shift ? snap45(g.start, p) : p);
        return;
      case 'shape': {
        if (!doc) return;
        const r = dragRect(g.start, p, this.shift, this.alt);
        if (r.w * s.view.zoom < 2 || r.h * s.view.zoom < 2) return;
        const kind = s.shapeKind;
        const name = nextLayerName(doc, kind === 'rect' ? 'Rechteck' : 'Ellipse');
        const layer = newShapeLayer(uuid(), name, kind, r, {
          fill: s.fg,
          stroke: s.shape.stroke,
          strokeWidth: s.shape.stroke ? s.shape.strokeWidth : 0,
          radius: kind === 'rect' ? s.shape.radius : 0,
        });
        store().commit(kind === 'rect' ? 'Rechteck' : 'Ellipse', addLayer(doc, layer));
        return;
      }
      case 'crop':
        if (s.crop) s.setCrop(roundCrop(s.crop));
        return;
      case 'zoom': {
        const v = s.view;
        s.setView(zoomAt(v, nextZoom(v.zoom, g.out ? -1 : 1), g.at));
        return;
      }
      default:
        return;
    }
  }

  // ---------- Malen ----------

  private beginPaint(erase: boolean, p: Point, shift: boolean): PaintGesture | null {
    const l = paintTarget();
    if (!l) return null;
    const px = bildPixels();
    const canvas = px.canvas(l.id);
    if (!canvas) return null;
    const s = ui();
    const o = erase ? s.eraser : s.brush;
    const backup = sized(scratch.backup, l.width, l.height);
    backup.getContext('2d')?.drawImage(canvas, 0, 0);
    const stroke = sized(scratch.stroke, l.width, l.height);
    let mask: HTMLCanvasElement | null = null;
    if (s.selection) {
      mask = makeCanvas(l.width, l.height);
      const mctx = mask.getContext('2d');
      const a = maskForLayer(s.selection, l.x, l.y, l.width, l.height);
      if (mctx) {
        const img = mctx.createImageData(l.width, l.height);
        for (let i = 0; i < a.length; i++) img.data[i * 4 + 3] = a[i];
        mctx.putImageData(img, 0, 0);
      }
    }
    const local = { x: p.x - l.x, y: p.y - l.y };
    const g: PaintGesture = {
      kind: 'paint',
      erase,
      layer: l,
      last: local,
      carry: 0,
      spacing: brushSpacing(o.size),
      tiles: new TileSet(l.width, l.height),
      backup,
      stroke,
      tip: tipCanvas(o.size, o.hardness, erase ? [0, 0, 0] : hexToRgb(s.fg)),
      mask,
      opacity: o.opacity,
      flow: o.flow,
      size: o.size,
    };
    // ⇧-Klick: gerade Linie vom Ende des letzten Strichs (gleiche Ebene).
    if (shift && this.lastPaint && this.lastPaint.layerId === l.id) {
      g.last = { x: this.lastPaint.p.x - l.x, y: this.lastPaint.p.y - l.y };
      this.dab(g, g.last);
      this.paintTo(g, p);
    } else {
      this.dab(g, local);
      this.apply(g, dabRect(local, g.size));
    }
    return g;
  }

  private dab(g: PaintGesture, p: Point): void {
    const ctx = g.stroke.getContext('2d');
    if (!ctx) return;
    ctx.globalAlpha = g.flow;
    ctx.drawImage(g.tip, p.x - g.tip.width / 2, p.y - g.tip.height / 2);
  }

  private paintTo(g: PaintGesture, docP: Point): void {
    const p = { x: docP.x - g.layer.x, y: docP.y - g.layer.y };
    const { points, carry } = stampsAlong(g.last, p, g.spacing, g.carry);
    if (!points.length) {
      g.carry = carry;
      g.last = p;
      return;
    }
    let dirty: Rect | null = null;
    for (const q of points) {
      this.dab(g, q);
      const r = dabRect(q, g.size);
      dirty = dirty ? { x: Math.min(dirty.x, r.x), y: Math.min(dirty.y, r.y), w: Math.max(dirty.x + dirty.w, r.x + r.w) - Math.min(dirty.x, r.x), h: Math.max(dirty.y + dirty.h, r.y + r.h) - Math.min(dirty.y, r.y) } : r;
    }
    g.carry = carry;
    g.last = p;
    if (dirty) this.apply(g, dirty);
  }

  /** Ebene im Rechteck neu berechnen: Vorher-Stand + Strich (in der Auswahl) mit Deckkraft; nur dieser Bereich wird zusammengesetzt. */
  private apply(g: PaintGesture, r0: Rect): void {
    const canvas = bildPixels().canvas(g.layer.id);
    const ctx = canvas?.getContext('2d');
    const r = clipRect(r0, g.layer.width, g.layer.height);
    if (!ctx || !r) return;
    let src: HTMLCanvasElement = g.stroke;
    if (g.mask) {
      const m = sized(scratch.masked, g.layer.width, g.layer.height);
      const mctx = m.getContext('2d');
      if (mctx) {
        mctx.save();
        mctx.beginPath();
        mctx.rect(r.x, r.y, r.w, r.h);
        mctx.clip();
        mctx.drawImage(g.stroke, 0, 0);
        mctx.globalCompositeOperation = 'destination-in';
        mctx.drawImage(g.mask, 0, 0);
        mctx.restore();
        src = m;
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.clearRect(r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(g.backup, 0, 0);
    ctx.globalAlpha = g.opacity;
    ctx.globalCompositeOperation = g.erase ? 'destination-out' : 'source-over';
    ctx.drawImage(src, 0, 0);
    ctx.restore();
    g.tiles.mark(r);
    const docRect = { x: r.x + g.layer.x, y: r.y + g.layer.y, w: r.w, h: r.h };
    const doc = this.doc;
    if (doc && intersects(docRect, { x: 0, y: 0, w: doc.width, h: doc.height })) this.compositeRect(docRect);
  }

  private endPaint(g: PaintGesture): void {
    const bounds = g.tiles.bounds();
    const doc = store().doc;
    this.lastPaint = { layerId: g.layer.id, p: { x: g.last.x + g.layer.x, y: g.last.y + g.layer.y } };
    if (!bounds || !doc) return;
    const bctx = g.backup.getContext('2d');
    if (!bctx) return;
    const before = bctx.getImageData(bounds.x, bounds.y, bounds.w, bounds.h).data;
    const tiles: Tile[] = tilesFrom(before, bounds.w, g.tiles.rects().map((r) => ({ ...r, x: r.x - bounds.x, y: r.y - bounds.y }))).map((t) => ({ ...t, x: t.x + bounds.x, y: t.y + bounds.y }));
    store().commit(g.erase ? 'Radiergummi' : 'Pinsel', doc, { patches: [{ layerId: g.layer.id, tiles }] });
  }

  // ---------- Füllen, Verlauf, Pipette, Text ----------

  private bucket(p: Point): void {
    const l = paintTarget();
    if (!l) return;
    const s = ui();
    const lx = p.x - l.x;
    const ly = p.y - l.y;
    if (lx < 0 || ly < 0 || lx >= l.width || ly >= l.height) return;
    if (s.selection && maskAt(s.selection, p.x, p.y) === 0) return;
    const px = bildPixels();
    const full = { x: 0, y: 0, w: l.width, h: l.height };
    const data = px.read(l.id, full);
    if (!data) return;
    const region = floodRegion(data, l.width, l.height, lx, ly, s.fill.tolerance, s.fill.contiguous);
    if (!region) return;
    const next = new Uint8ClampedArray(data);
    applyFill(next, region, hexToRgb(s.fg), s.fill.opacity, s.selection ? maskForLayer(s.selection, l.x, l.y, l.width, l.height) : null);
    store().paintRect('Füllen', l.id, full, next);
  }

  private gradientFill(a: Point, b: Point): void {
    const l = paintTarget();
    if (!l) return;
    const s = ui();
    const px = bildPixels();
    const full = { x: 0, y: 0, w: l.width, h: l.height };
    const data = px.read(l.id, full);
    if (!data) return;
    const next = new Uint8ClampedArray(data);
    const fg = hexToRgb(s.fg);
    const bg = hexToRgb(s.bg);
    renderGradient(next, l.width, l.height, {
      ox: l.x,
      oy: l.y,
      kind: s.gradient.kind,
      a,
      b,
      from: [fg[0], fg[1], fg[2], 1],
      to: [bg[0], bg[1], bg[2], 1],
      opacity: s.gradient.opacity,
      sel: s.selection ? maskForLayer(s.selection, l.x, l.y, l.width, l.height) : null,
    });
    store().paintRect('Verlauf', l.id, full, next);
  }

  private pick(p: Point, alt: boolean): void {
    const c = compositor().sample(p.x, p.y);
    if (!c) return;
    ui().setColor(alt ? 'bg' : 'fg', rgbToHex(c));
  }

  private textAt(doc: BildDoc, p: Point): void {
    const s = ui();
    if (s.editing) {
      commitText();
      return;
    }
    // Klick auf eine vorhandene Textebene: bearbeiten.
    const hit = compositor().hit(doc, p.x, p.y);
    if (hit && hit.kind === 'text') {
      if (hit.locked) {
        s.showNotice('Die Ebene ist gesperrt. Entsperre sie im Bedienfeld „Ebenen“.');
        return;
      }
      store().select(hit.id);
      compositor().hidden = hit.id;
      s.setEditing({ layerId: hit.id, draft: hit });
      return;
    }
    const t = s.text;
    const draft = newTextLayer(uuid(), nextLayerName(doc, 'Text'), anchorFor(t.align, Math.round(p.x), 0), Math.round(p.y - t.size * t.lineHeight * 0.5), {
      font: t.font,
      size: t.size,
      bold: t.bold,
      italic: t.italic,
      align: t.align,
      lineHeight: t.lineHeight,
      color: s.fg,
    });
    s.setEditing({ layerId: null, draft });
  }

  /** Aktive Ebene im Dokument (für die Textbearbeitung von außen). */
  static layer(id: string | null) {
    const doc = store().doc;
    return doc ? layerById(doc, id) : null;
  }
}
