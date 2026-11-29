import type { PixelAccess } from '../domain/bild/history';
import type { Rect } from '../domain/bild/types';

/**
 * Pixel der Pixelebenen zur Laufzeit. In der App ein normales DOM-Canvas je Ebene (kein OffscreenCanvas: Safari 15),
 * in Unit-Tests (jsdom ohne Canvas) ein Speicherpuffer. Das Protokoll liest und schreibt Kacheln darüber.
 */
export interface LayerPixels extends PixelAccess {
  /** Neue, transparente Fläche `w`×`h` für die Ebene (ersetzt eine vorhandene). */
  create(id: string, w: number, h: number): void;
  has(id: string): boolean;
  size(id: string): { w: number; h: number } | null;
  /** Kopie einer Ebene unter neuer ID (Duplizieren). */
  copy(from: string, to: string): void;
  /** PNG/JPG dekodieren und in eine Fläche `w`×`h` (ohne Angabe: Bildgröße) ab der Ecke links oben zeichnen. Gibt die Bildgröße zurück. */
  decode(id: string, bytes: Uint8Array, w?: number, h?: number): Promise<{ w: number; h: number }>;
  encodePng(id: string): Promise<Uint8Array>;
  drop(id: string): void;
  ids(): string[];
  clear(): void;
  /** Canvas der Ebene zum Zeichnen und Zusammensetzen (nur DOM-Ausführung, sonst `null`). */
  canvas(id: string): HTMLCanvasElement | null;
}

const clip = (r: Rect, w: number, h: number): Rect | null => {
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(w, Math.ceil(r.x + r.w));
  const y1 = Math.min(h, Math.ceil(r.y + r.h));
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
};

/** DOM-Canvas je Ebene. */
export class CanvasPixels implements LayerPixels {
  private map = new Map<string, HTMLCanvasElement>();

  private ctx(id: string): CanvasRenderingContext2D | null {
    return this.map.get(id)?.getContext('2d') ?? null;
  }
  create(id: string, w: number, h: number): void {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    this.map.set(id, c);
  }
  has(id: string): boolean {
    return this.map.has(id);
  }
  size(id: string): { w: number; h: number } | null {
    const c = this.map.get(id);
    return c ? { w: c.width, h: c.height } : null;
  }
  read(id: string, r: Rect): Uint8ClampedArray | null {
    const c = this.map.get(id);
    const ctx = this.ctx(id);
    if (!c || !ctx || r.w <= 0 || r.h <= 0) return null;
    return ctx.getImageData(r.x, r.y, r.w, r.h).data;
  }
  write(id: string, r: Rect, data: Uint8ClampedArray): void {
    const ctx = this.ctx(id);
    if (!ctx || r.w <= 0 || r.h <= 0) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), r.w, r.h), r.x, r.y);
  }
  replace(id: string, w: number, h: number, data: Uint8ClampedArray | null): void {
    if (!data || w < 1 || h < 1) {
      this.drop(id);
      return;
    }
    const c = this.map.get(id);
    if (c && c.width === w && c.height === h) {
      this.ctx(id)?.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
      return;
    }
    this.create(id, w, h);
    this.ctx(id)?.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  }
  copy(from: string, to: string): void {
    const src = this.map.get(from);
    if (!src) return;
    this.create(to, src.width, src.height);
    this.ctx(to)?.drawImage(src, 0, 0);
  }
  async decode(id: string, bytes: Uint8Array, w?: number, h?: number): Promise<{ w: number; h: number }> {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('Das Bild ließ sich nicht lesen.'));
        i.src = url;
      });
      const size = { w: img.naturalWidth, h: img.naturalHeight };
      this.create(id, w ?? size.w, h ?? size.h);
      this.ctx(id)?.drawImage(img, 0, 0);
      return size;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async encodePng(id: string): Promise<Uint8Array> {
    const c = this.map.get(id);
    if (!c) throw new Error('Ebene fehlt');
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG ließ sich nicht erzeugen');
    return new Uint8Array(await blob.arrayBuffer());
  }
  drop(id: string): void {
    const c = this.map.get(id);
    // Speicher sofort freigeben (WebKit hält Canvas-Puffer sonst bis zur Speicherbereinigung).
    if (c) c.width = c.height = 0;
    this.map.delete(id);
  }
  ids(): string[] {
    return [...this.map.keys()];
  }
  clear(): void {
    for (const id of this.ids()) this.drop(id);
  }
  canvas(id: string): HTMLCanvasElement | null {
    return this.map.get(id) ?? null;
  }
}

const MAGIC = [0x4d, 0x57, 0x50, 0x58]; // „MWPX“

/** Speicherpuffer (Tests): RGBA je Ebene; „PNG“ ist hier ein einfaches Rohformat (MWPX + Breite + Höhe + RGBA). */
export class MemoryPixels implements LayerPixels {
  private map = new Map<string, { w: number; h: number; data: Uint8ClampedArray }>();

  create(id: string, w: number, h: number): void {
    this.map.set(id, { w, h, data: new Uint8ClampedArray(w * h * 4) });
  }
  has(id: string): boolean {
    return this.map.has(id);
  }
  size(id: string): { w: number; h: number } | null {
    const p = this.map.get(id);
    return p ? { w: p.w, h: p.h } : null;
  }
  read(id: string, r: Rect): Uint8ClampedArray | null {
    const p = this.map.get(id);
    if (!p) return null;
    const out = new Uint8ClampedArray(r.w * r.h * 4);
    const c = clip(r, p.w, p.h);
    if (!c) return out;
    for (let y = c.y; y < c.y + c.h; y++) {
      const src = (y * p.w + c.x) * 4;
      out.set(p.data.subarray(src, src + c.w * 4), ((y - r.y) * r.w + (c.x - r.x)) * 4);
    }
    return out;
  }
  write(id: string, r: Rect, data: Uint8ClampedArray): void {
    const p = this.map.get(id);
    if (!p) return;
    const c = clip(r, p.w, p.h);
    if (!c) return;
    for (let y = c.y; y < c.y + c.h; y++) {
      const src = ((y - r.y) * r.w + (c.x - r.x)) * 4;
      p.data.set(data.subarray(src, src + c.w * 4), (y * p.w + c.x) * 4);
    }
  }
  replace(id: string, w: number, h: number, data: Uint8ClampedArray | null): void {
    if (!data || w < 1 || h < 1) this.map.delete(id);
    else this.map.set(id, { w, h, data: new Uint8ClampedArray(data) });
  }
  copy(from: string, to: string): void {
    const p = this.map.get(from);
    if (p) this.map.set(to, { w: p.w, h: p.h, data: new Uint8ClampedArray(p.data) });
  }
  async decode(id: string, bytes: Uint8Array, w?: number, h?: number): Promise<{ w: number; h: number }> {
    if (bytes.length < 12 || MAGIC.some((m, i) => bytes[i] !== m)) throw new Error('Das Bild ließ sich nicht lesen.');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const iw = view.getUint32(4);
    const ih = view.getUint32(8);
    this.create(id, w ?? iw, h ?? ih);
    this.write(id, { x: 0, y: 0, w: iw, h: ih }, new Uint8ClampedArray(bytes.slice(12, 12 + iw * ih * 4)));
    return { w: iw, h: ih };
  }
  async encodePng(id: string): Promise<Uint8Array> {
    const p = this.map.get(id);
    if (!p) throw new Error('Ebene fehlt');
    const out = new Uint8Array(12 + p.data.length);
    out.set(MAGIC, 0);
    const view = new DataView(out.buffer);
    view.setUint32(4, p.w);
    view.setUint32(8, p.h);
    out.set(p.data, 12);
    return out;
  }
  drop(id: string): void {
    this.map.delete(id);
  }
  ids(): string[] {
    return [...this.map.keys()];
  }
  clear(): void {
    this.map.clear();
  }
  canvas(): HTMLCanvasElement | null {
    return null;
  }
  /** Nur Tests: ganze Ebene. */
  data(id: string): Uint8ClampedArray | null {
    return this.map.get(id)?.data ?? null;
  }
}

/** Speicherbild im Rohformat von `MemoryPixels` (Tests: „Bild platzieren“, Versionen). */
export function memoryImage(w: number, h: number, rgba: number[]): Uint8Array {
  const out = new Uint8Array(12 + w * h * 4);
  out.set(MAGIC, 0);
  const view = new DataView(out.buffer);
  view.setUint32(4, w);
  view.setUint32(8, h);
  for (let i = 0; i < w * h; i++) out.set(rgba, 12 + i * 4);
  return out;
}

/** Graustufenfläche `w`×`h` (undurchsichtig, R=G=B=`value`) anlegen: Ebenenmasken (255 = ganz sichtbar). */
export function fillGray(px: LayerPixels, id: string, w: number, h: number, value: number): void {
  px.create(id, w, h);
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i + 1] = d[i + 2] = value;
    d[i + 3] = 255;
  }
  px.write(id, { x: 0, y: 0, w, h }, d);
}

/** Canvas-2D vorhanden (Browser, Tauri)? In jsdom nicht. */
export function hasCanvas2d(): boolean {
  try {
    return typeof document !== 'undefined' && !!document.createElement('canvas').getContext('2d');
  } catch {
    return false;
  }
}
