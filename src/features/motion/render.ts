import { activeAt, stateAt } from '../../domain/motion/eval';
import type { MotionDoc, MotionLayer } from '../../domain/motion/types';
import { getBackend } from '../../backend';

/** Geladene Bilder der Bildebenen (`Bilder/<id>.png`), Schlüssel = Dateiname im Dokument. */
const images = new Map<string, HTMLImageElement>();
const loading = new Map<string, Promise<void>>();
export const imageOf = (file: string): HTMLImageElement | null => images.get(file) ?? null;
export function clearImages(): void {
  images.clear();
  loading.clear();
}

function decode(bytes: Uint8Array, file: string): Promise<HTMLImageElement> {
  const type = /\.jpe?g$/i.test(file) ? 'image/jpeg' : 'image/png';
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Bild nicht lesbar'));
    };
    img.src = url;
  });
}

/** Lädt die noch fehlenden Bilder des Dokuments; `true`, wenn etwas neu geladen wurde. Nicht lesbare Bilder bleiben leer. */
export async function ensureImages(dir: string, doc: MotionDoc): Promise<boolean> {
  const jobs: Promise<void>[] = [];
  for (const l of doc.layers) {
    if (l.kind !== 'image' || images.has(l.file)) continue;
    const file = l.file;
    let job = loading.get(file);
    if (!job) {
      job = (async () => {
        try {
          const bytes = await getBackend().readImageFile(`${dir}/${file}`);
          if (bytes) images.set(file, await decode(bytes, file));
        } catch {
          /* Bild bleibt leer */
        }
      })().finally(() => loading.delete(file));
      loading.set(file, job);
    }
    jobs.push(job);
  }
  if (!jobs.length) return false;
  await Promise.all(jobs);
  return true;
}
/** Neu platziertes Bild sofort verfügbar machen. */
export async function registerImage(file: string, bytes: Uint8Array): Promise<{ w: number; h: number }> {
  const img = await decode(bytes, file);
  images.set(file, img);
  return { w: img.naturalWidth, h: img.naturalHeight };
}

const FONT = '-apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
let measureCtx: CanvasRenderingContext2D | null = null;
const measurer = (): CanvasRenderingContext2D | null => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  return measureCtx;
};
const fontOf = (l: { size: number; bold: boolean }) => `${l.bold ? 700 : 400} ${l.size}px ${FONT}`;

/** Größe des Inhalts einer Ebene (Text: gemessen, sonst gespeichert). */
export function contentSize(l: MotionLayer): { w: number; h: number } {
  if (l.kind !== 'text') return { w: l.w, h: l.h };
  const ctx = measurer();
  const lines = l.text.split('\n');
  let w = l.size;
  if (ctx) {
    ctx.font = fontOf(l);
    w = Math.max(l.size, ...lines.map((x) => ctx.measureText(x).width));
  }
  return { w, h: lines.length * l.size * 1.2 };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

function drawContent(ctx: CanvasRenderingContext2D, l: MotionLayer, chars: number): void {
  switch (l.kind) {
    case 'solid':
      ctx.fillStyle = l.color;
      ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h);
      return;
    case 'shape': {
      if (l.shape === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(0, 0, l.w / 2, l.h / 2, 0, 0, Math.PI * 2);
      } else roundRectPath(ctx, -l.w / 2, -l.h / 2, l.w, l.h, l.radius);
      ctx.fillStyle = l.fill;
      ctx.fill();
      if (l.stroke && l.strokeWidth > 0) {
        ctx.strokeStyle = l.stroke;
        ctx.lineWidth = l.strokeWidth;
        ctx.stroke();
      }
      return;
    }
    case 'image': {
      const img = imageOf(l.file);
      if (img) ctx.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h);
      return;
    }
    case 'text': {
      // Links bündig in einer Box, die vom ganzen Text bestimmt wird: Die Schreibmaschine verschiebt nichts.
      const full = l.text.split('\n');
      const shown = l.text.slice(0, Math.round((l.text.length * chars) / 100)).split('\n');
      const box = contentSize(l);
      ctx.font = fontOf(l);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = l.color;
      full.forEach((_, i) => {
        if (shown[i]) ctx.fillText(shown[i], -box.w / 2, -box.h / 2 + (i + 0.5) * l.size * 1.2);
      });
    }
  }
}

/** Setzt die Transformation einer Ebene (Position, Drehung, Skalierung, Ankerpunkt) auf den Zeichenkontext. */
export function applyTransform(ctx: CanvasRenderingContext2D, s: { posX: number; posY: number; rotation: number; scale: number; anchorX: number; anchorY: number }): void {
  ctx.translate(s.posX, s.posY);
  ctx.rotate((s.rotation * Math.PI) / 180);
  ctx.scale(s.scale / 100, s.scale / 100);
  ctx.translate(-s.anchorX, -s.anchorY);
}

/** Zeichnet das Bild der Komposition zur Zeit `t` (Bilder). `flatten`: transparenten Hintergrund auf diese Farbe setzen. */
export function drawFrame(ctx: CanvasRenderingContext2D, doc: MotionDoc, t: number, flatten?: string): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, doc.width, doc.height);
  const bg = doc.background ?? flatten;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, doc.width, doc.height);
  }
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i];
    if (!activeAt(l, t)) continue;
    const s = stateAt(l, t);
    if (s.opacity <= 0) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, s.opacity / 100);
    applyTransform(ctx, s);
    drawContent(ctx, l, s.chars);
    ctx.restore();
  }
}

/** Eckpunkte des Ebenenrahmens in Kompositionskoordinaten (oben links, oben rechts, unten rechts, unten links) und Position. */
export function layerCorners(l: MotionLayer, t: number): { pts: [number, number][]; pos: [number, number]; rot: number; scale: number } {
  const s = stateAt(l, t);
  const { w, h } = contentSize(l);
  const k = s.scale / 100;
  const a = (s.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const pt = (x: number, y: number): [number, number] => {
    const dx = (x - s.anchorX) * k;
    const dy = (y - s.anchorY) * k;
    return [s.posX + dx * cos - dy * sin, s.posY + dx * sin + dy * cos];
  };
  return { pts: [pt(-w / 2, -h / 2), pt(w / 2, -h / 2), pt(w / 2, h / 2), pt(-w / 2, h / 2)], pos: [s.posX, s.posY], rot: s.rotation, scale: s.scale };
}

/** Oberste sichtbare, nicht gesperrte Ebene unter dem Punkt (Kompositionskoordinaten) oder `null`. */
export function hitLayer(doc: MotionDoc, t: number, x: number, y: number): MotionLayer | null {
  for (const l of doc.layers) {
    if (!activeAt(l, t) || l.locked) continue;
    const s = stateAt(l, t);
    if (s.opacity <= 0) continue;
    const a = (-s.rotation * Math.PI) / 180;
    const dx = x - s.posX;
    const dy = y - s.posY;
    const k = s.scale / 100 || 1e-6;
    const lx = (dx * Math.cos(a) - dy * Math.sin(a)) / k + s.anchorX;
    const ly = (dx * Math.sin(a) + dy * Math.cos(a)) / k + s.anchorY;
    const { w, h } = contentSize(l);
    if (Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2) return l;
  }
  return null;
}
