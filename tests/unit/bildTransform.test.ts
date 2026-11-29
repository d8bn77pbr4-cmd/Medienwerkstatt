import { describe, expect, it } from 'vitest';
import {
  IDENTITY,
  applyMatrix,
  around,
  boundsOf,
  contentBounds,
  dragHandle,
  dragMove,
  dragRotate,
  handlePoint,
  hitTransform,
  invert,
  multiply,
  setSize,
  startTransform,
  stateCorners,
  stateMatrix,
  stateSize,
  toLayerTransform,
} from '../../src/domain/bild/transform';

const close = (a: number, b: number, d = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(d);
const box = { x: 100, y: 50, w: 200, h: 100 };
const free = { proportional: false, fromCenter: false, snap: false };

describe('Bild: Matrizen', () => {
  it('Skalieren und Drehen um die Mitte lässt die Mitte stehen', () => {
    const m = around({ x: 10, y: 10 }, { x: 10, y: 10 }, 2, 3, 90);
    const c = applyMatrix(m, { x: 10, y: 10 });
    close(c.x, 10);
    close(c.y, 10);
    // Punkt rechts der Mitte, 90° im Uhrzeigersinn (y nach unten): landet unterhalb, doppelte Länge.
    const p = applyMatrix(m, { x: 15, y: 10 });
    close(p.x, 10);
    close(p.y, 20);
  });
  it('multiply und invert', () => {
    const a = around({ x: 0, y: 0 }, { x: 5, y: 7 }, 2, 2, 30);
    const inv = invert(a)!;
    const id = multiply(a, inv);
    id.forEach((v, i) => close(v, IDENTITY[i]));
    expect(invert([0, 0, 0, 0, 1, 1])).toBeNull();
  });
  it('contentBounds findet die Pixel mit Deckung', () => {
    const w = 6;
    const h = 5;
    const px = new Uint8ClampedArray(w * h * 4);
    px[(2 * w + 3) * 4 + 3] = 255;
    px[(3 * w + 1) * 4 + 3] = 9;
    expect(contentBounds(px, w, h)).toEqual({ x: 1, y: 2, w: 3, h: 2 });
    expect(contentBounds(new Uint8ClampedArray(w * h * 4), w, h)).toBeNull();
  });
});

describe('Bild: Frei transformieren', () => {
  it('Grundzustand: Ecken = Rahmen, Griffe auf den Kanten', () => {
    const s = startTransform(box);
    expect(stateCorners(s).map((p) => [p.x, p.y])).toEqual([[100, 50], [300, 50], [300, 150], [100, 150]]);
    expect(handlePoint(s, 'e')).toEqual({ x: 300, y: 100 });
    expect(handlePoint(s, 'nw')).toEqual({ x: 100, y: 50 });
    expect(stateSize(s)).toEqual({ w: 200, h: 100, angle: 0 });
    expect(toLayerTransform(s)).toBeUndefined();
  });
  it('Rechten Griff ziehen: Gegenseite bleibt stehen', () => {
    const s = dragHandle(startTransform(box), 'e', { x: 500, y: 100 }, free);
    close(s.sx, 2);
    expect(s.sy).toBe(1);
    const c = stateCorners(s);
    close(c[0].x, 100);
    close(c[1].x, 500);
  });
  it('Mit ⌥ von der Mitte aus', () => {
    const s = dragHandle(startTransform(box), 'e', { x: 400, y: 100 }, { ...free, fromCenter: true });
    close(s.sx, 2);
    close(s.cx, 200);
    const c = stateCorners(s);
    close(c[0].x, 0);
    close(c[1].x, 400);
  });
  it('Proportional: Eckgriff skaliert beide Achsen gleich, Anker bleibt', () => {
    const s = dragHandle(startTransform(box), 'se', { x: 500, y: 150 }, { ...free, proportional: true });
    close(s.sx, 2);
    close(s.sy, 2);
    const c = stateCorners(s);
    close(c[0].x, 100);
    close(c[0].y, 50);
    close(c[2].x, 500);
    close(c[2].y, 250);
  });
  it('Über die Gegenseite ziehen spiegelt', () => {
    const s = dragHandle(startTransform(box), 'e', { x: 0, y: 100 }, free);
    close(s.sx, -0.5);
    expect(toLayerTransform(s)).toEqual({ sx: -0.5, sy: 1, rot: 0 });
  });
  it('Gedrehter Rahmen: Ziehen im lokalen System', () => {
    const start = { ...startTransform(box), rot: 90 };
    // Bei 90° liegt der rechte Griff unterhalb der Mitte.
    const h = handlePoint(start, 'e');
    close(h.x, 200);
    close(h.y, 200);
    const s = dragHandle(start, 'e', { x: 200, y: 300 }, free);
    close(s.sx, 1.5);
  });
  it('Drehen: Winkeldifferenz, ⇧ rastet auf 15°', () => {
    const s = startTransform(box);
    const r = dragRotate(s, { x: 300, y: 100 }, { x: 200, y: 200 }, false);
    close(r.rot, 90);
    const q = dragRotate(s, { x: 300, y: 100 }, { x: 290, y: 130 }, true);
    expect(q.rot % 15).toBe(0);
  });
  it('Verschieben und Größe aus der Optionsleiste', () => {
    const m = dragMove(startTransform(box), 10, -5);
    expect([m.cx, m.cy]).toEqual([210, 95]);
    const w = setSize(startTransform(box), 'w', 400, true);
    expect(stateSize(w)).toEqual({ w: 400, h: 200, angle: 0 });
    const w2 = setSize(startTransform(box), 'w', 400, false);
    expect(stateSize(w2)).toEqual({ w: 400, h: 100, angle: 0 });
  });
  it('Trefferprüfung: Griff, innen, Drehbereich, außen', () => {
    const s = startTransform(box);
    expect(hitTransform(s, { x: 300, y: 100 }, 6)).toBe('e');
    expect(hitTransform(s, { x: 200, y: 100 }, 6)).toBe('move');
    expect(hitTransform(s, { x: 320, y: 100 }, 6)).toBe('rotate');
    expect(hitTransform(s, { x: 600, y: 600 }, 6)).toBeNull();
  });
  it('Matrix des Zustands stimmt mit den Ecken überein', () => {
    const s = { ...startTransform(box), sx: 1.5, sy: 0.5, rot: 30, cx: 250, cy: 120 };
    const m = stateMatrix(s);
    const via = [boundsOf(stateCorners(s))];
    const corner = applyMatrix(m, { x: box.x, y: box.y });
    close(corner.x, stateCorners(s)[0].x);
    close(corner.y, stateCorners(s)[0].y);
    expect(via[0].w).toBeGreaterThan(0);
  });
});

import { growPixels, sameRect, unionOf } from '../../src/domain/bild/grow';

describe('Bild: Ebenen vergrößern', () => {
  it('Vereinigung und Vergleich', () => {
    expect(unionOf({ x: 10, y: 10, w: 5, h: 5 }, { x: 0, y: 12, w: 8, h: 20 })).toEqual({ x: 0, y: 10, w: 15, h: 22 });
    expect(sameRect({ x: 1, y: 2, w: 3, h: 4 }, { x: 1, y: 2, w: 3, h: 4 })).toBe(true);
  });
  it('alte Pixel an neuer Stelle, Rest durchsichtig oder (Maske) weiß', () => {
    const old = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
    const out = growPixels(old, 2, 1, 1, 1, 4, 3);
    expect(Array.from(out.subarray((1 * 4 + 1) * 4, (1 * 4 + 3) * 4))).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
    expect(out[3]).toBe(0);
    const m = growPixels(new Uint8ClampedArray([0, 0, 0, 255]), 1, 1, 1, 0, 2, 1, 255);
    expect(Array.from(m)).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  });
});

import { featherMask, growMask, invertMask, maskBounds, maskEmpty, rectMask, wandMask } from '../../src/domain/bild/mask';
import { floodRegion } from '../../src/domain/bild/fill';

describe('Bild: Auswahl ändern', () => {
  it('Umkehren tauscht ausgewählt und nicht ausgewählt', () => {
    const m = rectMask(6, 4, { x: 1, y: 1, w: 2, h: 2 });
    const inv = invertMask(m);
    expect(inv.data[0]).toBe(255);
    expect(inv.data[1 * 6 + 1]).toBe(0);
    expect(invertMask(inv).data).toEqual(m.data);
    expect(maskEmpty(invertMask({ w: 2, h: 2, data: new Uint8Array(4).fill(255) }))).toBe(true);
  });
  it('Erweitern und Verkleinern wachsen um die Pixelzahl, rundlich', () => {
    const m = rectMask(20, 20, { x: 8, y: 8, w: 4, h: 4 });
    expect(maskBounds(growMask(m, 2))).toEqual({ x: 6, y: 6, w: 8, h: 8 });
    // Ecken sind abgerundet: das Eckpixel fehlt nach zwei Schritten.
    expect(growMask(m, 2).data[6 * 20 + 6]).toBe(0);
    expect(maskBounds(growMask(m, 1, false))).toEqual({ x: 9, y: 9, w: 2, h: 2 });
    expect(maskEmpty(growMask(m, 2, false))).toBe(true);
    expect(growMask(m, 0)).toEqual(m);
  });
  it('Weiche Kante verläuft stetig und erhält die Fläche ungefähr', () => {
    const m = rectMask(40, 40, { x: 10, y: 10, w: 20, h: 20 });
    const f = featherMask(m, 6);
    expect(f.data[20 * 40 + 20]).toBe(255);
    expect(f.data[0]).toBe(0);
    const edge = f.data[20 * 40 + 10];
    expect(edge).toBeGreaterThan(80);
    expect(edge).toBeLessThan(180);
    const sum = (a: Uint8Array) => a.reduce((n, v) => n + v, 0);
    expect(Math.abs(sum(f.data) - sum(m.data)) / sum(m.data)).toBeLessThan(0.03);
    expect(featherMask(m, 0)).toBe(m);
  });
  it('Zauberstab wählt eine gefüllte Fläche (benachbart und nicht)', () => {
    // 6×1: rot rot blau rot rot blau
    const px = new Uint8ClampedArray(6 * 4);
    const set = (i: number, c: number[]) => px.set([...c, 255], i * 4);
    [[255, 0, 0], [255, 0, 0], [0, 0, 255], [255, 0, 0], [255, 0, 0], [0, 0, 255]].forEach((c, i) => set(i, c));
    const near = wandMask(6, 1, px, 6, 1, 0, 0, 0, 0, 10, true, floodRegion);
    expect(Array.from(near.data)).toEqual([255, 255, 0, 0, 0, 0]);
    const all = wandMask(6, 1, px, 6, 1, 0, 0, 0, 0, 10, false, floodRegion);
    expect(Array.from(all.data)).toEqual([255, 255, 0, 255, 255, 0]);
    // Ebene liegt versetzt im Dokument.
    const off = wandMask(8, 1, px, 6, 1, 2, 0, 2, 0, 10, true, floodRegion);
    expect(Array.from(off.data)).toEqual([0, 0, 255, 255, 0, 0, 0, 0]);
  });
});
