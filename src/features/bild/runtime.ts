import { bildPixels } from '../../state/bildStore';
import { Compositor } from './compositor';

let comp: Compositor | null = null;
const listeners = new Set<() => void>();

/** Zusammensetzer des offenen Bildes (einer für Ansicht, Miniaturen, Export und „Auf eine Ebene reduzieren“). */
export function compositor(): Compositor {
  if (!comp) comp = new Compositor(bildPixels());
  return comp;
}

/** Die Ansicht neu zeichnen lassen (nach Pixel-Änderungen außerhalb des Stores, z. B. während eines Pinselstrichs). */
export function onInvalidate(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function invalidate(): void {
  for (const fn of listeners) fn();
}

/** Ein normales DOM-Canvas (kein OffscreenCanvas). */
export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
