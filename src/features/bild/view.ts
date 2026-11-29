import type { Point } from '../../domain/bild/types';

/** Ansicht der Arbeitsfläche: Zoom (1 = 100 %) und Lage der Dokumentecke links oben im Ansichtsbereich (CSS-Pixel). */
export type View = { zoom: number; x: number; y: number };

/** Zoomstufen wie in Photoshop (⌘+ / ⌘−, Zoom-Werkzeug), als Faktor. */
export const ZOOM_STEPS = [
  0.01, 0.02, 0.03, 0.04, 0.05, 0.0625, 0.0833, 0.125, 0.1667, 0.25, 0.3333, 0.5, 0.6667, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 32,
];
export const ZOOM_MIN = ZOOM_STEPS[0];
export const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1];
const FIT_MARGIN = 24;

export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** Nächste Zoomstufe größer (`dir` 1) oder kleiner (−1) als `z`. */
export function nextZoom(z: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > z * 1.0001) ?? ZOOM_MAX;
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < z / 1.0001) return ZOOM_STEPS[i];
  return ZOOM_MIN;
}

/** Ganzes Bild in den Ansichtsbereich einpassen, mittig (⌘0). */
export function fitView(doc: { w: number; h: number }, vp: { w: number; h: number }): View {
  if (vp.w <= 0 || vp.h <= 0) return { zoom: 1, x: 0, y: 0 };
  const zoom = clampZoom(Math.min((vp.w - FIT_MARGIN * 2) / doc.w, (vp.h - FIT_MARGIN * 2) / doc.h));
  return centered(doc, vp, zoom);
}

/** Bild in Zoom `zoom` mittig in den Ansichtsbereich setzen (⌥⌘0: 100 %). */
export function centered(doc: { w: number; h: number }, vp: { w: number; h: number }, zoom: number): View {
  return { zoom, x: Math.round((vp.w - doc.w * zoom) / 2), y: Math.round((vp.h - doc.h * zoom) / 2) };
}

/** Zoom ändern, der Dokumentpunkt unter `at` (Ansicht) bleibt stehen. */
export function zoomAt(v: View, zoom: number, at: Point): View {
  const z = clampZoom(zoom);
  const doc = toDoc(v, at);
  return { zoom: z, x: at.x - doc.x * z, y: at.y - doc.y * z };
}

export const toDoc = (v: View, p: Point): Point => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom });
export const toScreen = (v: View, p: Point): Point => ({ x: v.x + p.x * v.zoom, y: v.y + p.y * v.zoom });

/** „66,67 %“ für die Statuszeile. */
export function zoomLabel(z: number): string {
  const pct = z * 100;
  return `${pct.toLocaleString('de-DE', { maximumFractionDigits: pct < 10 ? 2 : pct < 100 ? 2 : 0 })} %`;
}
