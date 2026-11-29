import type { BildDoc, Rect } from './types';

/** Kachelgröße für Pixel-Änderungen im Protokoll. */
export const TILE = 64;
/** So viele Schritte bleiben im Protokoll (wie die Voreinstellung von Photoshop). */
export const HISTORY_STEPS = 50;
/** Obergrenze für gespeicherte Pixel (Bytes) aller Schritte; darüber fallen die ältesten Schritte heraus. */
export const HISTORY_BYTES = 256 * 1024 * 1024;

/** Ein Rechteck einer Pixelebene samt RGBA-Inhalt (Ebenen-Koordinaten). */
export type Tile = Rect & { data: Uint8ClampedArray };
/** Pixel-Änderung eines Schritts an einer Ebene: je Kachel der jeweils *andere* Stand (vor dem Schritt bzw. nach Rückgängig). */
export type PixelPatch = { layerId: string; tiles: Tile[] };

/** Zugriff auf die Pixel der Ebenen (Canvas in der App, Speicher in Tests). */
export interface PixelAccess {
  read(layerId: string, r: Rect): Uint8ClampedArray | null;
  write(layerId: string, r: Rect, data: Uint8ClampedArray): void;
}

export type HistoryStep = { id: number; label: string; doc: BildDoc; patches: PixelPatch[] };

/** Gesammelte Kacheln einer Ebene, die eine Geste berührt (Pinselstrich, Füllen …). */
export class TileSet {
  private keys = new Set<number>();
  constructor(
    readonly width: number,
    readonly height: number,
    readonly size = TILE,
  ) {}
  private get cols(): number {
    return Math.ceil(this.width / this.size);
  }
  /** Markiert alle Kacheln, die das Rechteck schneidet (außerhalb der Ebene zählt nicht). */
  mark(r: Rect): void {
    const x0 = Math.max(0, Math.floor(r.x / this.size));
    const y0 = Math.max(0, Math.floor(r.y / this.size));
    const x1 = Math.min(this.cols - 1, Math.floor((r.x + r.w - 1e-9) / this.size));
    const y1 = Math.min(Math.ceil(this.height / this.size) - 1, Math.floor((r.y + r.h - 1e-9) / this.size));
    if (r.w <= 0 || r.h <= 0) return;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) this.keys.add(ty * this.cols + tx);
  }
  get count(): number {
    return this.keys.size;
  }
  get empty(): boolean {
    return this.keys.size === 0;
  }
  /** Kachel-Rechtecke (am Rand der Ebene beschnitten), zeilenweise sortiert. */
  rects(): Rect[] {
    return [...this.keys]
      .sort((a, b) => a - b)
      .map((k) => {
        const tx = k % this.cols;
        const ty = Math.floor(k / this.cols);
        const x = tx * this.size;
        const y = ty * this.size;
        return { x, y, w: Math.min(this.size, this.width - x), h: Math.min(this.size, this.height - y) };
      });
  }
  /** Umfassendes Rechteck aller Kacheln (oder `null`). */
  bounds(): Rect | null {
    const rs = this.rects();
    if (!rs.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rs) {
      x0 = Math.min(x0, r.x);
      y0 = Math.min(y0, r.y);
      x1 = Math.max(x1, r.x + r.w);
      y1 = Math.max(y1, r.y + r.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
}

/** Kacheln aus einem Vorher-Stand ausschneiden (`before` = ganze Ebene, Breite `w`). */
export function tilesFrom(before: Uint8ClampedArray, w: number, rects: Rect[]): Tile[] {
  return rects.map((r) => {
    const data = new Uint8ClampedArray(r.w * r.h * 4);
    for (let y = 0; y < r.h; y++) {
      const src = ((r.y + y) * w + r.x) * 4;
      data.set(before.subarray(src, src + r.w * 4), y * r.w * 4);
    }
    return { ...r, data };
  });
}

/** Nur die Kacheln behalten, deren Inhalt sich wirklich geändert hat. */
export function changedTiles(tiles: Tile[], current: (r: Rect) => Uint8ClampedArray | null): Tile[] {
  return tiles.filter((t) => {
    const now = current(t);
    if (!now || now.length !== t.data.length) return true;
    for (let i = 0; i < now.length; i++) if (now[i] !== t.data[i]) return true;
    return false;
  });
}

const patchBytes = (p: PixelPatch[]) => p.reduce((n, x) => n + x.tiles.reduce((m, t) => m + t.data.byteLength, 0), 0);

/**
 * Protokoll (Rückgängig/Wiederholen) als Folge von Schritten: jeder Schritt hält den Dokumentstand danach und die Pixel-Kacheln,
 * die er geändert hat. Pixel werden getauscht: Rückgängig liest die aktuellen Kacheln, schreibt die gespeicherten und behält die
 * gelesenen für Wiederholen – so liegt je Kachel immer nur ein Stand im Speicher. Höchstens `limit` Schritte und `maxBytes` Pixel.
 */
export class BildHistory {
  private list: HistoryStep[];
  private at = 0;
  private nextId = 1;

  constructor(
    doc: BildDoc,
    label = 'Öffnen',
    private readonly limit = HISTORY_STEPS,
    private readonly maxBytes = HISTORY_BYTES,
  ) {
    this.list = [{ id: 0, label, doc, patches: [] }];
  }

  get present(): BildDoc {
    return this.list[this.at].doc;
  }
  get index(): number {
    return this.at;
  }
  get steps(): readonly HistoryStep[] {
    return this.list;
  }
  get canUndo(): boolean {
    return this.at > 0;
  }
  get canRedo(): boolean {
    return this.at < this.list.length - 1;
  }
  get bytes(): number {
    return this.list.reduce((n, s) => n + patchBytes(s.patches), 0);
  }

  /** Neuer Schritt; verwirft Schritte nach dem aktuellen (wie Photoshop) und kürzt vorn auf die Grenzen. */
  push(label: string, doc: BildDoc, patches: PixelPatch[] = []): void {
    this.list = this.list.slice(0, this.at + 1);
    this.list.push({ id: this.nextId++, label, doc, patches: patches.filter((p) => p.tiles.length > 0) });
    this.at = this.list.length - 1;
    this.trim();
  }

  /** Ersetzt den Dokumentstand des aktuellen Schritts (eine Geste, z. B. Regler ziehen); Pixel kommen dazu. */
  replace(doc: BildDoc, patches: PixelPatch[] = []): void {
    const cur = this.list[this.at];
    this.list = this.list.slice(0, this.at + 1);
    this.list[this.at] = { ...cur, doc, patches: [...cur.patches, ...patches.filter((p) => p.tiles.length > 0)] };
  }

  /** Ändert den Dokumentstand des aktuellen Schritts ohne neuen Schritt und ohne den Wiederholen-Zweig zu verwerfen (aktive Ebene wählen). */
  amend(doc: BildDoc): void {
    this.list[this.at] = { ...this.list[this.at], doc };
  }

  private trim(): void {
    let bytes = this.bytes;
    // Der älteste Schritt wird zur neuen Grundlage: seine Pixel braucht niemand mehr.
    while (this.list.length > 1 && (this.list.length > this.limit + 1 || (bytes > this.maxBytes && this.at > 0))) {
      bytes -= patchBytes(this.list[1].patches);
      this.list.shift();
      this.list[0] = { ...this.list[0], patches: [] };
      this.at--;
    }
  }

  private swap(step: HistoryStep, px: PixelAccess, reverse: boolean): void {
    const patches = reverse ? [...step.patches].reverse() : step.patches;
    for (const p of patches) {
      const tiles = reverse ? [...p.tiles].reverse() : p.tiles;
      for (const t of tiles) {
        const cur = px.read(p.layerId, t);
        px.write(p.layerId, t, t.data);
        if (cur) t.data = cur;
      }
    }
  }

  /** Einen Schritt zurück; gibt die Ebenen zurück, deren Pixel sich geändert haben. */
  undo(px: PixelAccess): string[] {
    if (!this.canUndo) return [];
    const step = this.list[this.at];
    this.swap(step, px, true);
    this.at--;
    return step.patches.map((p) => p.layerId);
  }

  redo(px: PixelAccess): string[] {
    if (!this.canRedo) return [];
    const step = this.list[this.at + 1];
    this.swap(step, px, false);
    this.at++;
    return step.patches.map((p) => p.layerId);
  }

  /** Springt auf Schritt `i` (Klick im Protokoll). */
  goTo(i: number, px: PixelAccess): string[] {
    const target = Math.max(0, Math.min(this.list.length - 1, i));
    const touched = new Set<string>();
    while (this.at > target) for (const id of this.undo(px)) touched.add(id);
    while (this.at < target) for (const id of this.redo(px)) touched.add(id);
    return [...touched];
  }

  /** Alle Ebenen, die irgendein Schritt noch kennt (Laufzeit-Canvas der übrigen darf weg). */
  referencedLayers(): Set<string> {
    const ids = new Set<string>();
    for (const s of this.list) {
      for (const l of s.doc.layers) ids.add(l.id);
      for (const p of s.patches) ids.add(p.layerId);
    }
    return ids;
  }
}
