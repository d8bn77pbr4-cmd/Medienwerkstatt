import { dabRect, brushSpacing, renderTip, stampsAlong } from '../../domain/bild/brush';
import { rgbToHex, type RGB } from '../../domain/bild/color';
import { cropHandleAt, dragCrop, roundCrop, type CropHandle } from '../../domain/bild/crop';
import { activeLayer, addLayer, layerById, newShapeLayer, newTextLayer, nextLayerName, updateLayer } from '../../domain/bild/doc';
import { applyFill, floodRegion } from '../../domain/bild/fill';
import { renderGradient, snap45 } from '../../domain/bild/gradient';
import { TileSet, changedTiles, tilesFrom, type PixelPatch, type Tile } from '../../domain/bild/history';
import { clearMasked, combineMasks, dragRect, ellipseMask, keepMasked, maskAt, maskBounds, maskForLayer, polygonMask, rectMask, shiftMask, wandMask, type MaskMode } from '../../domain/bild/mask';
import { anchorFor } from '../../domain/bild/text';
import { dragHandle, dragMove, dragRotate, hitTransform, HANDLES, handlePoint, stateCorners, type TransformHandle, type TransformHit, type TransformState } from '../../domain/bild/transform';
import type { BildDoc, Point, Rect } from '../../domain/bild/types';
import { uuid } from '../../domain/uuid';
import { bildPixels, useBild } from '../../state/bildStore';
import { commitText, updateTransform } from './actions';
import { useBildUi, type BildTool } from './bildUi';
import { intersects, drawShape } from './compositor';
import { colorFor, fullOf, growTarget, paintTarget, type PaintTarget } from './paint';
import { compositor, makeCanvas, onInvalidate } from './runtime';
import { nextZoom, toDoc, toScreen, zoomAt, type View } from './view';

const PASTEBOARD = '#1e1e1e';
const store = () => useBild.getState();
const ui = () => useBildUi.getState();

type PaintGesture = {
  kind: 'paint';
  erase: boolean;
  /** Fläche (Pixelebene oder Maske) samt Lage im Dokument, nach dem Vergrößern. */
  t: PaintTarget;
  /** Dokument nach dem Vergrößern der Fläche und die Schritte dazu (Protokoll). */
  doc: BildDoc;
  prior: PixelPatch[];
  /** Kopierstempel: Versatz Quelle − Ziel und Zwischenfläche für einen Stempel. */
  stamp: { off: Point; dab: HTMLCanvasElement } | null;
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
  | MoveSelGesture
  | { kind: 'transform'; hit: TransformHit; start: Point; s0: TransformState; keep: boolean }
  | { kind: 'select'; shape: 'rect' | 'ellipse' | 'lasso'; start: Point; cur: Point; pts: Point[]; screenStart: Point; alt: boolean; shift: boolean; mode: MaskMode; startShift: boolean; startAlt: boolean; shiftFree: boolean; altFree: boolean }
  | PaintGesture
  | { kind: 'gradient'; start: Point; cur: Point }
  | { kind: 'shape'; start: Point; cur: Point }
  | { kind: 'crop'; handle: CropHandle | 'new'; start: Point; rect0: Rect }
  | { kind: 'eyedrop'; alt: boolean }
  | { kind: 'zoom'; at: Point; out: boolean };

/** Verschieben mit Auswahl: nur die ausgewählten Pixel wandern (Rest und Stück liegen getrennt, bis du loslässt). */
type MoveSelGesture = {
  kind: 'movesel';
  t: PaintTarget;
  start: Point;
  rest: HTMLCanvasElement;
  piece: HTMLCanvasElement;
  backup: Uint8ClampedArray;
  box: Rect;
  dx: number;
  dy: number;
};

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

/** Kacheln (64 px) über einem Bereich, Koordinaten relativ zum Bereich. */
function tileRects(area: Rect): Rect[] {
  const ts = new TileSet(area.w, area.h);
  ts.mark({ x: 0, y: 0, w: area.w, h: area.h });
  return ts.rects();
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
          compositor().unfreeze();
          if (s.pixelRev !== prev.pixelRev) compositor().invalidateMasks();
          if (s.doc) compositor().prune(s.doc);
          this.schedule('composite');
        }
      }),
      useBildUi.subscribe((s, prev) => {
        if (s.view !== prev.view) this.schedule('display');
        if (s.selection !== prev.selection) this.syncAnts();
        if (s.selection !== prev.selection || s.crop !== prev.crop || s.tool !== prev.tool || s.brush !== prev.brush || s.eraser !== prev.eraser || s.stamp !== prev.stamp || s.editing !== prev.editing || s.transform !== prev.transform || s.stampSource !== prev.stampSource) this.schedule('overlay');
        if (s.tool !== prev.tool || s.spaceHand !== prev.spaceHand || s.transform !== prev.transform) this.updateCursor();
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
    if (tool === 'move' && al && al.visible && al.kind !== 'adjustment' && !s.transform) {
      const o = compositor().outline(al);
      this.docPath(ctx, v);
      ctx.lineWidth = 1 / v.zoom;
      ctx.strokeStyle = 'rgba(122,162,255,0.9)';
      ctx.beginPath();
      o.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.stroke();
    }
    if (s.transform) this.drawTransform(ctx, v, s.transform.cur);
    // Kopierstempel: Quelle als Fadenkreuz (folgt dem Zeiger mit festem Versatz, sonst steht sie an der gewählten Stelle).
    if (tool === 'stamp' && s.stampSource) {
      const src = this.stampOffset && this.pointer ? { x: this.pointer.x + this.stampOffset.x, y: this.pointer.y + this.stampOffset.y } : s.stampSource;
      const q = toScreen(v, src);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.lineWidth = 1;
      for (const [col, w] of [['#000000', 3], ['#ffffff', 1]] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(q.x - 7, q.y);
        ctx.lineTo(q.x + 7, q.y);
        ctx.moveTo(q.x, q.y - 7);
        ctx.lineTo(q.x, q.y + 7);
        ctx.stroke();
      }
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
    // Pinselspitze am Zeiger
    if ((tool === 'brush' || tool === 'eraser' || tool === 'stamp') && this.pointer) {
      const size = tool === 'brush' ? s.brush.size : tool === 'eraser' ? s.eraser.size : s.stamp.size;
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

  /** Rahmen und acht Griffe von „Frei transformieren“ (gedreht wie die Ebene). */
  private drawTransform(ctx: CanvasRenderingContext2D, v: View, st: TransformState): void {
    const pts = stateCorners(st).map((q) => toScreen(v, q));
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#7aa2ff';
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.stroke();
    for (const h of HANDLES) {
      const q = toScreen(v, handlePoint(st, h));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.fillRect(q.x - 4, q.y - 4, 8, 8);
      ctx.strokeRect(q.x - 3.5, q.y - 3.5, 7, 7);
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
      move: 'move', marquee: 'crosshair', lasso: 'crosshair', wand: 'crosshair', brush: 'none', eraser: 'none', stamp: 'none', fill: 'crosshair', text: 'text', shape: 'crosshair',
      crop: 'crosshair', eyedropper: 'crosshair', hand: this.gesture?.kind === 'pan' ? 'grabbing' : 'grab', zoom: 'zoom-in',
    };
    this.overlay.style.cursor = ui().transform && tool !== 'hand' ? 'default' : map[tool];
  }

  /** Mauszeiger über dem Rahmen von „Frei transformieren“: Griff, Drehen oder Verschieben. */
  private transformCursor(p: Point): void {
    const t = ui().transform;
    if (!t) return;
    const hit = hitTransform(t.cur, p, 6 / ui().view.zoom, 28 / ui().view.zoom);
    const map: Record<string, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', rotate: 'alias', move: 'move' };
    this.overlay.style.cursor = hit ? map[hit] : 'default';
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
    else if (ui().transform && this.effectiveTool() !== 'hand') this.transformCursor(p);
    const tool = this.effectiveTool();
    if (g || tool === 'brush' || tool === 'eraser' || tool === 'stamp') this.schedule('overlay');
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
    } else if (g?.kind === 'movesel') this.finishMoveSel(g, true);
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
    // Während „Frei transformieren“ gehören Klicks dem Rahmen (außer Hand/Leertaste).
    if (s.transform && tool !== 'hand') {
      const hit = hitTransform(s.transform.cur, p, 6 / s.view.zoom, 28 / s.view.zoom);
      return hit ? { kind: 'transform', hit, start: p, s0: s.transform.cur, keep: s.transform.keep } : null;
    }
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
        if (l.kind === 'adjustment') {
          s.showNotice('Eine Einstellungsebene wirkt auf das ganze Bild; sie lässt sich nicht verschieben. Mit der Maske steuerst du, wo sie wirkt.');
          return null;
        }
        // Mit Auswahl auf einer Pixelebene wandern nur die ausgewählten Pixel.
        if (s.selection && l.kind === 'pixel' && !(l.mask && s.maskTarget === l.id)) return this.beginMoveSel(p);
        return { kind: 'move', layerId: l.id, start: p, x0: l.x, y0: l.y, moved: false };
      }
      case 'marquee':
      case 'lasso':
        return {
          kind: 'select', shape: tool === 'lasso' ? 'lasso' : s.marquee, start: p, cur: p, pts: [p], screenStart: sp, alt: false, shift: false,
          mode: this.selectMode(e), startShift: e.shiftKey, startAlt: e.altKey, shiftFree: !e.shiftKey, altFree: !e.altKey,
        };
      case 'wand':
        this.wand(doc, p, e);
        return null;
      case 'brush':
      case 'eraser':
      case 'stamp':
        return this.beginPaint(tool, p, e);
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

  /** Auswahlmodus aus den Tasten beim Klick: ⇧ hinzufügen, ⌥ abziehen, ⇧⌥ Schnittmenge; sonst der Modus der Optionsleiste. */
  private selectMode(e: { shiftKey: boolean; altKey: boolean }): MaskMode {
    if (e.shiftKey && e.altKey) return 'intersect';
    if (e.shiftKey) return 'add';
    if (e.altKey) return 'subtract';
    return ui().selectMode;
  }

  private update(g: Gesture, p: Point, sp: Point): void {
    const s = ui();
    switch (g.kind) {
      case 'transform': {
        const t = s.transform;
        if (!t) return;
        let cur: TransformState;
        if (g.hit === 'move') {
          let dx = p.x - g.start.x;
          let dy = p.y - g.start.y;
          if (this.shift) {
            if (Math.abs(dx) > Math.abs(dy)) dy = 0;
            else dx = 0;
          }
          cur = dragMove(g.s0, dx, dy);
        } else if (g.hit === 'rotate') cur = dragRotate(g.s0, g.start, p, this.shift);
        else {
          const corner = g.hit.length === 2;
          // ⇧ kehrt die Voreinstellung um (Pixel/Text: proportional, Form: frei); Kanten skalieren nur eine Achse.
          cur = dragHandle(g.s0, g.hit as TransformHandle, p, { proportional: corner && g.keep !== this.shift, fromCenter: this.alt, snap: false });
        }
        updateTransform(cur);
        return;
      }
      case 'movesel':
        this.moveSelTo(g, p);
        return;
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
        if (!this.shift) g.shiftFree = true;
        if (!this.alt) g.altFree = true;
        // Die Taste, mit der der Modus gewählt wurde, begrenzt erst, wenn du sie losgelassen und neu gedrückt hast (wie Photoshop).
        g.shift = this.shift && (!g.startShift || g.shiftFree);
        g.alt = this.alt && (!g.startAlt || g.altFree);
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
          if (g.mode === 'replace') s.setSelection(null, 'Auswahl aufheben');
          return;
        }
        const r = dragRect(g.start, g.cur, g.shift, g.alt);
        const m =
          g.shape === 'rect' ? rectMask(doc.width, doc.height, r) : g.shape === 'ellipse' ? ellipseMask(doc.width, doc.height, r) : polygonMask(doc.width, doc.height, [...g.pts, p]);
        s.setSelection(combineMasks(s.selection, m, g.mode), g.shape === 'rect' ? 'Auswahlrechteck' : g.shape === 'ellipse' ? 'Auswahlellipse' : 'Lasso');
        return;
      }
      case 'paint':
        this.endPaint(g);
        return;
      case 'movesel':
        this.finishMoveSel(g, false);
        return;
      case 'transform':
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

  /** Versatz des Kopierstempels (Quelle − Ziel); bei „Ausgerichtet“ bleibt er über Striche hinweg. */
  private stampOffset: Point | null = null;

  private beginPaint(kind: 'brush' | 'eraser' | 'stamp', p: Point, e: PointerEvent): PaintGesture | null {
    const s = ui();
    if (kind === 'stamp' && e.altKey) {
      // ⌥-Klick wählt die Quelle.
      s.setStampSource({ x: p.x, y: p.y });
      this.stampOffset = null;
      return null;
    }
    const t0 = paintTarget();
    if (!t0) return null;
    if (kind === 'stamp') {
      if (t0.isMask) {
        s.showNotice('Der Kopierstempel arbeitet nur auf Pixelebenen. Wähle die Ebenenminiatur statt der Maske.');
        return null;
      }
      if (!s.stampSource) {
        s.showNotice('Wähle zuerst mit ⌥-Klick die Quelle, von der kopiert wird.');
        return null;
      }
    }
    const { target: t, doc, prior } = growTarget(t0);
    if (prior.length) this.preview = doc;
    const px = bildPixels();
    const canvas = px.canvas(t.key);
    if (!canvas) return null;
    // Während des Strichs ändern sich nur Ebene und Maske: das Bild darunter einmal zusammensetzen.
    compositor().freezeBelow(this.preview ?? doc, doc.layers.findIndex((l) => l.id === t.layer.id));
    const o = kind === 'eraser' ? s.eraser : kind === 'stamp' ? s.stamp : s.brush;
    // Auf der Maske malt der Pinsel den Grauwert der Vordergrundfarbe, der Radiergummi den der Hintergrundfarbe.
    const erase = kind === 'eraser' && !t.isMask;
    const rgb: RGB = kind === 'eraser' && t.isMask ? colorFor(t, 'bg') : colorFor(t, 'fg');
    const backup = sized(scratch.backup, t.w, t.h);
    backup.getContext('2d')?.drawImage(canvas, 0, 0);
    const stroke = sized(scratch.stroke, t.w, t.h);
    let mask: HTMLCanvasElement | null = null;
    if (s.selection) {
      mask = makeCanvas(t.w, t.h);
      const mctx = mask.getContext('2d');
      const a = maskForLayer(s.selection, t.ox, t.oy, t.w, t.h);
      if (mctx) {
        const img = mctx.createImageData(t.w, t.h);
        for (let i = 0; i < a.length; i++) img.data[i * 4 + 3] = a[i];
        mctx.putImageData(img, 0, 0);
      }
    }
    const local = { x: p.x - t.ox, y: p.y - t.oy };
    let stamp: PaintGesture['stamp'] = null;
    if (kind === 'stamp' && s.stampSource) {
      if (!s.stamp.aligned || !this.stampOffset) this.stampOffset = { x: s.stampSource.x - p.x, y: s.stampSource.y - p.y };
      stamp = { off: this.stampOffset, dab: makeCanvas(Math.max(1, Math.ceil(o.size)), Math.max(1, Math.ceil(o.size))) };
    }
    const g: PaintGesture = {
      kind: 'paint',
      erase,
      t,
      doc,
      prior,
      stamp,
      last: local,
      carry: 0,
      spacing: brushSpacing(o.size),
      tiles: new TileSet(t.w, t.h),
      backup,
      stroke,
      tip: tipCanvas(o.size, o.hardness, erase ? [0, 0, 0] : rgb),
      mask,
      opacity: o.opacity,
      flow: o.flow,
      size: o.size,
    };
    // ⇧-Klick: gerade Linie vom Ende des letzten Strichs (gleiche Fläche).
    if (kind !== 'stamp' && e.shiftKey && this.lastPaint && this.lastPaint.layerId === t.key) {
      g.last = { x: this.lastPaint.p.x - t.ox, y: this.lastPaint.p.y - t.oy };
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
    if (g.stamp) {
      // Kopierstempel: Pixel der Quelle (Stand beim Strichbeginn) durch die Spitze, an die Stelle des Stempels.
      const d = g.stamp.dab;
      const dctx = d.getContext('2d');
      if (!dctx) return;
      const sx = p.x + g.stamp.off.x - d.width / 2;
      const sy = p.y + g.stamp.off.y - d.height / 2;
      dctx.globalCompositeOperation = 'source-over';
      dctx.clearRect(0, 0, d.width, d.height);
      dctx.drawImage(g.backup, Math.round(sx), Math.round(sy), d.width, d.height, 0, 0, d.width, d.height);
      dctx.globalCompositeOperation = 'destination-in';
      dctx.drawImage(g.tip, 0, 0, d.width, d.height);
      ctx.drawImage(d, p.x - d.width / 2, p.y - d.height / 2);
      return;
    }
    ctx.drawImage(g.tip, p.x - g.tip.width / 2, p.y - g.tip.height / 2);
  }

  private paintTo(g: PaintGesture, docP: Point): void {
    const p = { x: docP.x - g.t.ox, y: docP.y - g.t.oy };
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

  /** Fläche im Rechteck neu berechnen: Vorher-Stand + Strich (in der Auswahl) mit Deckkraft; nur dieser Bereich wird zusammengesetzt. */
  private apply(g: PaintGesture, r0: Rect): void {
    const canvas = bildPixels().canvas(g.t.key);
    const ctx = canvas?.getContext('2d');
    const r = clipRect(r0, g.t.w, g.t.h);
    if (!ctx || !r) return;
    let src: HTMLCanvasElement = g.stroke;
    if (g.mask) {
      const m = sized(scratch.masked, g.t.w, g.t.h);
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
    if (g.t.isMask) compositor().refreshMask(g.t.layer.id, r);
    const docRect = { x: r.x + g.t.ox, y: r.y + g.t.oy, w: r.w, h: r.h };
    const doc = this.doc;
    if (doc && intersects(docRect, { x: 0, y: 0, w: doc.width, h: doc.height })) this.compositeRect(docRect);
  }

  private endPaint(g: PaintGesture): void {
    compositor().unfreeze();
    const bounds = g.tiles.bounds();
    const cur = store().doc;
    this.lastPaint = { layerId: g.t.key, p: { x: g.last.x + g.t.ox, y: g.last.y + g.t.oy } };
    if (!cur) return;
    const label = g.stamp ? 'Kopierstempel' : g.t.isMask ? 'Maske malen' : g.erase ? 'Radiergummi' : 'Pinsel';
    if (!bounds) {
      if (g.prior.length) store().commit('Ebene vergrößern', g.doc, { patches: g.prior, touched: g.prior.map((x) => x.layerId) });
      return;
    }
    const bctx = g.backup.getContext('2d');
    if (!bctx) return;
    const before = bctx.getImageData(bounds.x, bounds.y, bounds.w, bounds.h).data;
    const tiles: Tile[] = tilesFrom(before, bounds.w, g.tiles.rects().map((r) => ({ ...r, x: r.x - bounds.x, y: r.y - bounds.y }))).map((t) => ({ ...t, x: t.x + bounds.x, y: t.y + bounds.y }));
    store().commit(label, g.doc === cur || g.prior.length ? g.doc : cur, { patches: [...g.prior, { layerId: g.t.key, tiles }], touched: [g.t.key] });
  }

  // ---------- Zauberstab, Verschieben mit Auswahl ----------

  /** Zauberstab: Bereich gleicher Farbe um den Klick (aktive Pixelebene bzw. das ganze Bild) als Auswahl. */
  private wand(doc: BildDoc, p: Point, e: PointerEvent): void {
    const s = ui();
    const al = activeLayer(doc);
    const px = bildPixels();
    let data: Uint8ClampedArray | null = null;
    let w = doc.width;
    let h = doc.height;
    let ox = 0;
    let oy = 0;
    if (!s.wand.sampleAll && al?.kind === 'pixel') {
      const sz = px.size(al.id);
      data = sz ? px.read(al.id, { x: 0, y: 0, w: sz.w, h: sz.h }) : null;
      if (sz) [w, h, ox, oy] = [sz.w, sz.h, al.x, al.y];
    }
    if (!data) {
      const comp = compositor();
      comp.render(doc);
      data = comp.canvas.getContext('2d')?.getImageData(0, 0, doc.width, doc.height).data ?? null;
      [w, h, ox, oy] = [doc.width, doc.height, 0, 0];
    }
    if (!data) return;
    const m = wandMask(doc.width, doc.height, data, w, h, ox, oy, Math.floor(p.x), Math.floor(p.y), s.wand.tolerance, s.wand.contiguous, floodRegion);
    const mode = this.selectMode(e);
    s.setSelection(combineMasks(s.selection, m, mode), 'Zauberstab');
  }

  private beginMoveSel(p: Point): MoveSelGesture | null {
    const t = paintTarget(false);
    const sel = ui().selection;
    if (!t || !sel) return null;
    const px = bildPixels();
    const data = px.read(t.key, fullOf(t));
    const canvas = px.canvas(t.key);
    if (!data || !canvas) return null;
    const region = maskForLayer(sel, t.ox, t.oy, t.w, t.h);
    const rest = makeCanvas(t.w, t.h);
    const piece = makeCanvas(t.w, t.h);
    const restData = new Uint8ClampedArray(data);
    clearMasked(restData, region);
    const pieceData = new Uint8ClampedArray(data);
    keepMasked(pieceData, region);
    rest.getContext('2d')?.putImageData(new ImageData(restData, t.w, t.h), 0, 0);
    piece.getContext('2d')?.putImageData(new ImageData(pieceData, t.w, t.h), 0, 0);
    const b = maskBounds(sel);
    const box = b ? { x: b.x - t.ox, y: b.y - t.oy, w: b.w, h: b.h } : fullOf(t);
    return { kind: 'movesel', t, start: p, rest, piece, backup: data, box, dx: 0, dy: 0 };
  }

  private moveSelTo(g: MoveSelGesture, p: Point): void {
    const dx = Math.round(p.x - g.start.x);
    const dy = Math.round(p.y - g.start.y);
    if (dx === g.dx && dy === g.dy) return;
    const canvas = bildPixels().canvas(g.t.key);
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const old = { x: g.box.x + g.dx, y: g.box.y + g.dy, w: g.box.w, h: g.box.h };
    g.dx = dx;
    g.dy = dy;
    ctx.clearRect(0, 0, g.t.w, g.t.h);
    ctx.drawImage(g.rest, 0, 0);
    ctx.drawImage(g.piece, dx, dy);
    const nw = { x: g.box.x + dx, y: g.box.y + dy, w: g.box.w, h: g.box.h };
    const u = { x: Math.min(old.x, nw.x, g.box.x), y: Math.min(old.y, nw.y, g.box.y), w: 0, h: 0 };
    u.w = Math.max(old.x + old.w, nw.x + nw.w, g.box.x + g.box.w) - u.x;
    u.h = Math.max(old.y + old.h, nw.y + nw.h, g.box.y + g.box.h) - u.y;
    this.compositeRect({ x: u.x + g.t.ox, y: u.y + g.t.oy, w: u.w, h: u.h });
  }

  /** Loslassen: ein Schritt „Auswahl verschieben“ mit den geänderten Kacheln; die Auswahl wandert mit. Abbruch stellt den Stand her. */
  private finishMoveSel(g: MoveSelGesture, cancel: boolean): void {
    const px = bildPixels();
    const sel = ui().selection;
    if (cancel || (g.dx === 0 && g.dy === 0) || !sel) {
      px.write(g.t.key, fullOf(g.t), g.backup);
      this.compositeRect({ x: g.box.x + g.t.ox, y: g.box.y + g.t.oy, w: g.box.w, h: g.box.h });
      return;
    }
    const doc = store().doc;
    if (!doc) return;
    // Geändert hat sich nur, was die Auswahl vorher und nachher bedeckt.
    const u = {
      x: Math.max(0, Math.min(g.box.x, g.box.x + g.dx)),
      y: Math.max(0, Math.min(g.box.y, g.box.y + g.dy)),
      x1: Math.min(g.t.w, Math.max(g.box.x + g.box.w, g.box.x + g.dx + g.box.w)),
      y1: Math.min(g.t.h, Math.max(g.box.y + g.box.h, g.box.y + g.dy + g.box.h)),
    };
    const area = { x: u.x, y: u.y, w: Math.max(1, u.x1 - u.x), h: Math.max(1, u.y1 - u.y) };
    const before = new Uint8ClampedArray(area.w * area.h * 4);
    for (let y = 0; y < area.h; y++) before.set(g.backup.subarray(((area.y + y) * g.t.w + area.x) * 4, ((area.y + y) * g.t.w + area.x + area.w) * 4), y * area.w * 4);
    const tiles = changedTiles(
      tilesFrom(before, area.w, tileRects(area)).map((t) => ({ ...t, x: t.x + area.x, y: t.y + area.y })),
      (r) => px.read(g.t.key, r),
    );
    store().commit('Auswahl verschieben', doc, { patches: [{ layerId: g.t.key, tiles }], touched: [g.t.key], selection: shiftMask(sel, g.dx, g.dy) });
  }

  // ---------- Füllen, Verlauf, Pipette, Text ----------

  private bucket(p: Point): void {
    const t0 = paintTarget();
    if (!t0) return;
    const s = ui();
    const doc0 = store().doc;
    if (!doc0 || p.x < 0 || p.y < 0 || p.x >= doc0.width || p.y >= doc0.height) return;
    if (s.selection && maskAt(s.selection, p.x, p.y) === 0) return;
    const { target: t, doc, prior } = growTarget(t0);
    const data = bildPixels().read(t.key, fullOf(t));
    if (!data) return;
    const region = floodRegion(data, t.w, t.h, p.x - t.ox, p.y - t.oy, s.fill.tolerance, s.fill.contiguous);
    if (!region) return;
    const next = new Uint8ClampedArray(data);
    applyFill(next, region, colorFor(t, 'fg'), s.fill.opacity, s.selection ? maskForLayer(s.selection, t.ox, t.oy, t.w, t.h) : null);
    store().paintRect('Füllen', t.key, fullOf(t), next, doc, prior);
  }

  private gradientFill(a: Point, b: Point): void {
    const t0 = paintTarget();
    if (!t0) return;
    const s = ui();
    const { target: t, doc, prior } = growTarget(t0);
    const data = bildPixels().read(t.key, fullOf(t));
    if (!data) return;
    const next = new Uint8ClampedArray(data);
    const fg = colorFor(t, 'fg');
    const bg = colorFor(t, 'bg');
    renderGradient(next, t.w, t.h, {
      ox: t.ox,
      oy: t.oy,
      kind: s.gradient.kind,
      a,
      b,
      from: [fg[0], fg[1], fg[2], 1],
      to: [bg[0], bg[1], bg[2], 1],
      opacity: s.gradient.opacity,
      sel: s.selection ? maskForLayer(s.selection, t.ox, t.oy, t.w, t.h) : null,
    });
    store().paintRect('Verlauf', t.key, fullOf(t), next, doc, prior);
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
