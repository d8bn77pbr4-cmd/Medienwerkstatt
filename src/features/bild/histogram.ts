import { useEffect, useRef, useState } from 'react';
import { histogram, type Histogram } from '../../domain/bild/adjust';
import type { BildDoc, Layer } from '../../domain/bild/types';
import { bildPixels, useBild } from '../../state/bildStore';
import { Compositor } from './compositor';

let comp: Compositor | null = null;
let small: HTMLCanvasElement | null = null;

/** Histogramm des Bildes aus den Ebenen unterhalb von `untilLayerId` (`null` = ganzes Bild), auf höchstens 480 px verkleinert. */
export function computeHistogram(doc: BildDoc, untilLayerId: string | null): Histogram | null {
  if (!comp) comp = new Compositor(bildPixels());
  const idx = untilLayerId ? doc.layers.findIndex((l) => l.id === untilLayerId) : doc.layers.length;
  const sub: BildDoc = { ...doc, layers: doc.layers.slice(0, idx < 0 ? doc.layers.length : idx) };
  comp.render(sub);
  const k = Math.min(1, 480 / Math.max(doc.width, doc.height));
  const w = Math.max(1, Math.round(doc.width * k));
  const h = Math.max(1, Math.round(doc.height * k));
  if (!small) small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(comp.canvas, 0, 0, w, h);
  return histogram(ctx.getImageData(0, 0, w, h).data);
}

const same = (a: readonly Layer[], b: readonly Layer[]) => a.length === b.length && a.every((l, i) => l === b[i]);

/** Histogramm für Einstellungsebenen und direkte Korrekturen: neu berechnet (verzögert), wenn sich die Ebenen darunter oder ihre Pixel ändern. */
export function useHistogram(untilLayerId: string | null): Histogram | null {
  const doc = useBild((s) => s.doc);
  const rev = useBild((s) => s.pixelRev);
  const [h, setH] = useState<Histogram | null>(null);
  const last = useRef<{ below: readonly Layer[]; rev: number; id: string | null } | null>(null);
  useEffect(() => {
    if (!doc) return;
    const idx = untilLayerId ? doc.layers.findIndex((l) => l.id === untilLayerId) : doc.layers.length;
    const below = doc.layers.slice(0, idx < 0 ? doc.layers.length : idx);
    const prev = last.current;
    if (prev && prev.rev === rev && prev.id === untilLayerId && same(prev.below, below)) return;
    const t = setTimeout(() => {
      last.current = { below, rev, id: untilLayerId };
      setH(computeHistogram(doc, untilLayerId));
    }, 80);
    return () => clearTimeout(t);
  }, [doc, rev, untilLayerId]);
  return h;
}
