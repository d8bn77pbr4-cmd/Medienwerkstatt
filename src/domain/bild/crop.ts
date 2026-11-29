import type { BildDoc, Point, Rect } from './types';

/** Griff des Freistellungsrahmens: Ecken, Kanten oder Verschieben (innen). */
export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

/** Griff unter dem Punkt (Toleranz `tol` in Dokument-Pixeln) oder `null` (außerhalb). */
export function cropHandleAt(r: Rect, p: Point, tol: number): CropHandle | null {
  const nearL = Math.abs(p.x - r.x) <= tol;
  const nearR = Math.abs(p.x - (r.x + r.w)) <= tol;
  const nearT = Math.abs(p.y - r.y) <= tol;
  const nearB = Math.abs(p.y - (r.y + r.h)) <= tol;
  const inX = p.x >= r.x - tol && p.x <= r.x + r.w + tol;
  const inY = p.y >= r.y - tol && p.y <= r.y + r.h + tol;
  if (nearT && nearL) return 'nw';
  if (nearT && nearR) return 'ne';
  if (nearB && nearL) return 'sw';
  if (nearB && nearR) return 'se';
  if (nearT && inX) return 'n';
  if (nearB && inX) return 's';
  if (nearL && inY) return 'w';
  if (nearR && inY) return 'e';
  if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) return 'move';
  return null;
}

/**
 * Rahmen beim Ziehen eines Griffs um (`dx`, `dy`) ändern. `keepRatio` (⇧) hält das Seitenverhältnis des Startrahmens
 * (Ecken). Über die Gegenseite gezogen kippt der Rahmen; er wird nie kleiner als 1 px.
 */
export function dragCrop(start: Rect, handle: CropHandle, dx: number, dy: number, keepRatio = false): Rect {
  if (handle === 'move') return { ...start, x: start.x + dx, y: start.y + dy };
  let x0 = start.x;
  let y0 = start.y;
  let x1 = start.x + start.w;
  let y1 = start.y + start.h;
  if (handle.includes('w')) x0 += dx;
  if (handle.includes('e')) x1 += dx;
  if (handle.includes('n')) y0 += dy;
  if (handle.includes('s')) y1 += dy;
  if (keepRatio && handle.length === 2 && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    if (w / ratio > h) {
      const nh = w / ratio;
      if (handle.includes('n')) y0 = y1 - Math.sign(y1 - y0 || 1) * nh;
      else y1 = y0 + Math.sign(y1 - y0 || 1) * nh;
    } else {
      const nw = h * ratio;
      if (handle.includes('w')) x0 = x1 - Math.sign(x1 - x0 || 1) * nw;
      else x1 = x0 + Math.sign(x1 - x0 || 1) * nw;
    }
  }
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  return { x, y, w: Math.max(1, Math.abs(x1 - x0)), h: Math.max(1, Math.abs(y1 - y0)) };
}

/** Auf ganze Pixel runden (Kanten, nicht Breite: so bleibt ein bündiger Rahmen bündig). */
export function roundCrop(r: Rect): Rect {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  return { x, y, w: Math.max(1, Math.round(r.x + r.w) - x), h: Math.max(1, Math.round(r.y + r.h) - y) };
}

/**
 * Freistellen: Das Dokument bekommt die Größe des Rahmens, alle Ebenen (und Hilfslinien) rücken um dessen Ecke. Pixel außerhalb
 * bleiben in den Ebenen erhalten (wie Photoshop ohne „Ausgeschnittene Pixel löschen“), Teil E kann das ergänzen.
 * Ein Rahmen über den Rand hinaus vergrößert die Arbeitsfläche.
 */
export function applyCrop(doc: BildDoc, rect: Rect): BildDoc {
  const r = roundCrop(rect);
  if (r.x === 0 && r.y === 0 && r.w === doc.width && r.h === doc.height) return doc;
  const layers = doc.layers.map((l) => ({ ...l, x: l.x - r.x, y: l.y - r.y }));
  const next: BildDoc = { ...doc, width: r.w, height: r.h, layers };
  if (doc.guides) next.guides = doc.guides.map((g) => ({ ...g, pos: g.pos - (g.axis === 'x' ? r.x : r.y) }));
  return next;
}
