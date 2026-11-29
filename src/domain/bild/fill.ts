import { blendOver, type RGB } from './color';

/**
 * Füllwerkzeug: Bereich ab dem Startpunkt, dessen Farbe höchstens `tolerance` (0–255, je Kanal inklusive Alpha) vom Startpixel
 * abweicht. `contiguous` (Photoshop „Benachbart“) = nur zusammenhängend (4er-Nachbarschaft), sonst alle passenden Pixel.
 * Transparente Pixel gelten untereinander als gleich, egal welche Farbe in ihnen steht. Ergebnis 0/255 je Pixel oder `null`.
 */
export function floodRegion(rgba: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, tolerance: number, contiguous = true): Uint8Array | null {
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) return null;
  const s = (y0 * w + x0) * 4;
  const [sr, sg, sb, sa] = [rgba[s], rgba[s + 1], rgba[s + 2], rgba[s + 3]];
  const tol = Math.max(0, Math.min(255, tolerance));
  const match = (p: number): boolean => {
    const i = p * 4;
    const a = rgba[i + 3];
    if (a === 0 && sa === 0) return true;
    return Math.abs(rgba[i] - sr) <= tol && Math.abs(rgba[i + 1] - sg) <= tol && Math.abs(rgba[i + 2] - sb) <= tol && Math.abs(a - sa) <= tol;
  };
  const out = new Uint8Array(w * h);
  if (!contiguous) {
    for (let p = 0; p < w * h; p++) if (match(p)) out[p] = 255;
    return out;
  }
  // Zeilenweises Füllen mit Stapel (ohne Rekursion; auch große Flächen).
  const stack = [y0 * w + x0];
  while (stack.length) {
    const p = stack.pop()!;
    const y = Math.floor(p / w);
    let x = p % w;
    while (x > 0 && !out[y * w + x - 1] && match(y * w + x - 1)) x--;
    let up = false;
    let down = false;
    for (; x < w; x++) {
      const q = y * w + x;
      if (out[q] || !match(q)) break;
      out[q] = 255;
      if (y > 0) {
        const u = q - w;
        const ok = !out[u] && match(u);
        if (ok && !up) stack.push(u);
        up = ok;
      }
      if (y < h - 1) {
        const d = q + w;
        const ok = !out[d] && match(d);
        if (ok && !down) stack.push(d);
        down = ok;
      }
    }
  }
  return out;
}

/** Färbt die Pixel des Bereichs mit `color` (Deckkraft 0–1), begrenzt auf die Auswahl `sel` (gleiche Ebene) falls vorhanden. */
export function applyFill(rgba: Uint8ClampedArray, region: Uint8Array, color: RGB, opacity: number, sel?: Uint8Array | null): void {
  for (let p = 0; p < region.length; p++) {
    if (!region[p]) continue;
    const a = (region[p] / 255) * opacity * (sel ? sel[p] / 255 : 1);
    blendOver(rgba, p * 4, color[0], color[1], color[2], a);
  }
}
