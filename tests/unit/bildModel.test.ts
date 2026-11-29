import { describe, expect, it } from 'vitest';
import { stampsAlong, stepBrushSize, stepHardness, tipAlpha, renderTip } from '../../src/domain/bild/brush';
import { blendOver, hexToRgb, parseHex, rgbToHex } from '../../src/domain/bild/color';
import { applyCrop, cropHandleAt, dragCrop, roundCrop } from '../../src/domain/bild/crop';
import {
  addLayer, copyName, layerById, moveLayer, newBildDoc, newPixelLayer, newShapeLayer, newTextLayer, nextLayerName, removeLayer, sanitizeBildDoc, setActive, updateLayer,
} from '../../src/domain/bild/doc';
import { applyFill, floodRegion } from '../../src/domain/bild/fill';
import { gradientT, lerpColor, renderGradient, snap45 } from '../../src/domain/bild/gradient';
import { BildHistory, TileSet, changedTiles, tilesFrom, type PixelAccess } from '../../src/domain/bild/history';
import { clearMasked, combineMasks, dragRect, ellipseMask, fullMask, keepMasked, maskAt, maskBounds, maskEdges, maskEmpty, maskForLayer, polygonMask, rectMask } from '../../src/domain/bild/mask';
import { BILD_TEMPLATES, bildSetupOf, checkBildSize } from '../../src/domain/bild/templates';
import { anchorFor, cssFont, layoutText } from '../../src/domain/bild/text';
import type { BildDoc, Rect } from '../../src/domain/bild/types';
import { base64ToBytes, bytesToBase64, parseBildVersion } from '../../src/domain/bild/version';

const setup = { width: 40, height: 30, ppi: 72, background: 'white' as const };

describe('Bild: Dokumentmodell', () => {
  it('neues Dokument hat Größe, Auflösung, Hintergrund und eine leere Pixelebene „Ebene 1“', () => {
    const d = newBildDoc(setup, 'l1');
    expect(d).toMatchObject({ version: 1, width: 40, height: 30, ppi: 72, background: 'white', activeLayerId: 'l1' });
    expect(d.layers).toEqual([{ id: 'l1', name: 'Ebene 1', visible: true, locked: false, opacity: 1, blendMode: 'normal', mask: null, x: 0, y: 0, kind: 'pixel', width: 40, height: 30 }]);
  });

  it('Vorlagen: YouTube, Instagram, Story, A4 bei 150 ppi', () => {
    expect(BILD_TEMPLATES.map((t) => `${t.width}×${t.height}@${t.ppi}`)).toEqual(['1280×720@72', '1080×1080@72', '1080×1350@72', '1080×1920@72', '1240×1754@150']);
  });

  it('eigene Größe wird geprüft', () => {
    expect(checkBildSize(1920, 1080, 72).ok).toBe(true);
    expect(checkBildSize(0, 10, 72).ok).toBe(false);
    expect(checkBildSize(10.5, 10, 72).ok).toBe(false);
    expect(checkBildSize(8001, 10, 72).ok).toBe(false);
    expect(checkBildSize(8000, 8000, 72).ok).toBe(false); // 64 Mio. Pixel > 40 Mio.
    expect(checkBildSize(100, 100, 0).ok).toBe(false);
    expect(bildSetupOf({ width: 100, height: 50, ppi: 150, background: 'lila' })).toEqual({ width: 100, height: 50, ppi: 150, background: 'white' });
    expect(bildSetupOf({ width: -1, height: 50, ppi: 72 })).toBeNull();
  });

  it('Ebenen anlegen, umbenennen, sortieren, löschen', () => {
    let d = newBildDoc(setup, 'a');
    expect(nextLayerName(d)).toBe('Ebene 2');
    d = addLayer(d, newPixelLayer('b', nextLayerName(d), 40, 30));
    expect(d.layers.map((l) => l.id)).toEqual(['a', 'b']);
    expect(d.activeLayerId).toBe('b');
    // über der aktiven einfügen
    d = setActive(d, 'a');
    d = addLayer(d, newTextLayer('t', 'Text 1', 5, 5, { text: 'Hi' }));
    expect(d.layers.map((l) => l.id)).toEqual(['a', 't', 'b']);
    expect(copyName(d, 'Ebene 1')).toBe('Ebene 1 Kopie');
    d = moveLayer(d, 'a', 2);
    expect(d.layers.map((l) => l.id)).toEqual(['t', 'b', 'a']);
    expect(moveLayer(d, 'a', 99)).toBe(d);
    const same = updateLayer(d, 'b', { opacity: 1 });
    expect(same).toBe(d);
    d = updateLayer(d, 'b', { opacity: 0.5, name: 'Wolken' });
    expect(layerById(d, 'b')).toMatchObject({ opacity: 0.5, name: 'Wolken' });
    d = setActive(d, 't');
    d = removeLayer(d, 't');
    expect(d.layers.map((l) => l.id)).toEqual(['b', 'a']);
    expect(d.activeLayerId).toBe('b');
  });

  it('Prüfen beim Laden: kaputte Ebenen und doppelte IDs fallen weg, Werte werden begrenzt', () => {
    const raw = {
      version: 1, width: 100, height: 50, ppi: 300, background: 'transparent', activeLayerId: 'gibt-es-nicht',
      layers: [
        { id: 'p1', kind: 'pixel', width: 100, height: 50, opacity: 7, x: 3, y: -2 },
        { id: 'p1', kind: 'pixel', width: 100, height: 50 },
        { id: '../böse', kind: 'pixel', width: 1, height: 1 },
        { id: 't1', kind: 'text', text: 'Hallo', size: 99999, color: 'rot', align: 'mitte' },
        { id: 's1', kind: 'shape', shape: 'ellipse', width: 10, height: 20, fill: '#ff0000', stroke: 5 },
        { id: 'v1', kind: 'video' },
      ],
      extra: 'weg',
    };
    const d = sanitizeBildDoc(raw)!;
    expect(d.layers.map((l) => l.id)).toEqual(['p1', 't1', 's1']);
    expect(d.layers[0]).toMatchObject({ opacity: 1, x: 3, y: -2, blendMode: 'normal', mask: null });
    expect(d.layers[1]).toMatchObject({ kind: 'text', size: 2000, color: '#000000', align: 'left' });
    expect(d.layers[2]).toMatchObject({ kind: 'shape', shape: 'ellipse', fill: '#ff0000', stroke: null });
    expect(d.activeLayerId).toBe('s1');
    expect(d.background).toBe('transparent');
    expect('extra' in d).toBe(false);
    for (const bad of [null, {}, { ...raw, version: 2 }, { ...raw, width: 0 }, { ...raw, layers: 'x' }, { ...raw, width: 8000, height: 8000 }]) expect(sanitizeBildDoc(bad)).toBeNull();
  });

  it('Formebene: Rechteck aus Ziehen, gerundet', () => {
    expect(newShapeLayer('s', 'Rechteck 1', 'rect', { x: 1.4, y: 2.6, w: 10.2, h: 0.2 })).toMatchObject({ x: 1, y: 3, width: 10, height: 1, fill: '#000000', stroke: null });
  });
});

describe('Bild: Farben', () => {
  it('Hex-Eingabe', () => {
    expect(parseHex('#ABC')).toBe('#aabbcc');
    expect(parseHex(' 1a2b3c ')).toBe('#1a2b3c');
    expect(parseHex('#12345')).toBeNull();
    expect(parseHex('grün')).toBeNull();
    expect(hexToRgb('#ff8000')).toEqual([255, 128, 0]);
    expect(rgbToHex([255, 128, 0])).toBe('#ff8000');
  });
  it('Quelle über Ziel', () => {
    const px = new Uint8ClampedArray([0, 0, 255, 255]);
    blendOver(px, 0, 255, 0, 0, 0.5);
    expect(Array.from(px)).toEqual([128, 0, 128, 255]);
    const clear = new Uint8ClampedArray([0, 0, 0, 0]);
    blendOver(clear, 0, 255, 0, 0, 0.5);
    expect(Array.from(clear)).toEqual([255, 0, 0, 128]);
  });
});

/** Ebene w×h aus einer Farbe je Pixel (Funktion). */
function img(w: number, h: number, f: (x: number, y: number) => number[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(f(x, y), (y * w + x) * 4);
  return out;
}
const count = (m: Uint8Array) => m.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);

describe('Bild: Füllen mit Toleranz', () => {
  // links schwarz, rechts dunkelgrau (20) – getrennt durch eine weiße Spalte
  const w = 9;
  const h = 4;
  const data = img(w, h, (x) => (x === 4 ? [255, 255, 255, 255] : x < 4 ? [0, 0, 0, 255] : [20, 20, 20, 255]));

  it('benachbart: nur die zusammenhängende Fläche', () => {
    expect(count(floodRegion(data, w, h, 0, 0, 0)!)).toBe(16);
    expect(count(floodRegion(data, w, h, 0, 0, 32)!)).toBe(16); // Weiß trennt
  });
  it('nicht benachbart: alle passenden Pixel im Toleranzbereich', () => {
    expect(count(floodRegion(data, w, h, 0, 0, 10, false)!)).toBe(16);
    expect(count(floodRegion(data, w, h, 0, 0, 20, false)!)).toBe(32);
    expect(count(floodRegion(data, w, h, 0, 0, 255, false)!)).toBe(36);
  });
  it('außerhalb: nichts; transparente Pixel gelten als gleich', () => {
    expect(floodRegion(data, w, h, -1, 0, 0)).toBeNull();
    const t = img(3, 1, (x) => (x === 1 ? [9, 9, 9, 0] : [0, 0, 0, 0]));
    expect(count(floodRegion(t, 3, 1, 0, 0, 0)!)).toBe(3);
  });
  it('Füllen färbt nur den Bereich, begrenzt auf die Auswahl', () => {
    const d = new Uint8ClampedArray(data);
    const region = floodRegion(d, w, h, 0, 0, 0)!;
    const sel = new Uint8Array(w * h);
    sel[0] = 255;
    sel[1] = 255;
    applyFill(d, region, [255, 0, 0], 1, sel);
    expect(Array.from(d.subarray(0, 12))).toEqual([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 255]);
  });
});

describe('Bild: Verlauf', () => {
  it('linear: Projektion auf die Strecke, davor 0, dahinter 1', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 0 };
    expect(gradientT('linear', a, b, { x: 5, y: 99 })).toBeCloseTo(0.5);
    expect(gradientT('linear', a, b, { x: -3, y: 0 })).toBe(0);
    expect(gradientT('linear', a, b, { x: 30, y: 0 })).toBe(1);
  });
  it('radial: Abstand im Verhältnis zum Radius', () => {
    const a = { x: 5, y: 5 };
    expect(gradientT('radial', a, { x: 5, y: 15 }, { x: 10, y: 5 })).toBeCloseTo(0.5);
    expect(gradientT('radial', a, { x: 5, y: 15 }, { x: 50, y: 50 })).toBe(1);
    expect(gradientT('radial', a, a, { x: 0, y: 0 })).toBe(1);
  });
  it('Farbe mischen und in eine Ebene malen (mit Versatz)', () => {
    expect(lerpColor([0, 0, 0, 1], [200, 100, 0, 1], 0.5)).toEqual([100, 50, 0, 1]);
    const d = new Uint8ClampedArray(4 * 4);
    renderGradient(d, 4, 1, { ox: 10, oy: 0, kind: 'linear', a: { x: 10, y: 0 }, b: { x: 14, y: 0 }, from: [0, 0, 0, 1], to: [255, 255, 255, 1], opacity: 1 });
    const reds = [0, 1, 2, 3].map((i) => d[i * 4]);
    expect(reds).toEqual([32, 96, 159, 223]);
    expect(d[3]).toBe(255);
  });
  it('⇧ rastet auf 45° ein', () => {
    const p = snap45({ x: 0, y: 0 }, { x: 10, y: 1 });
    expect(p.y).toBeCloseTo(0);
    expect(p.x).toBeCloseTo(Math.hypot(10, 1));
  });
});

describe('Bild: Auswahl als Maske', () => {
  it('Rechteck aus Ziehen mit ⇧ (Quadrat) und ⌥ (aus der Mitte)', () => {
    expect(dragRect({ x: 10, y: 10 }, { x: 4, y: 14 })).toEqual({ x: 4, y: 10, w: 6, h: 4 });
    expect(dragRect({ x: 10, y: 10 }, { x: 16, y: 12 }, true)).toEqual({ x: 10, y: 10, w: 6, h: 6 });
    expect(dragRect({ x: 10, y: 10 }, { x: 13, y: 12 }, false, true)).toEqual({ x: 7, y: 8, w: 6, h: 4 });
  });
  it('Rechteck, Ellipse und Lasso', () => {
    const r = rectMask(10, 10, { x: 2, y: 3, w: 4, h: 2 });
    expect(count(r.data)).toBe(8);
    expect(maskBounds(r)).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    const e = ellipseMask(20, 20, { x: 0, y: 0, w: 20, h: 20 });
    expect(maskAt(e, 10, 10)).toBe(255);
    expect(maskAt(e, 0, 0)).toBe(0);
    const covered = e.data.reduce((n, v) => n + v / 255, 0);
    expect(covered).toBeGreaterThan(Math.PI * 100 - 6);
    expect(covered).toBeLessThan(Math.PI * 100 + 6);
    const tri = polygonMask(10, 10, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]);
    expect(count(tri.data)).toBeGreaterThan(40);
    expect(count(tri.data)).toBeLessThan(60);
    expect(maskAt(tri, 1, 1)).toBe(255);
    expect(maskAt(tri, 9, 9)).toBe(0);
  });
  it('hinzufügen, abziehen, Schnittmenge, leer', () => {
    const a = rectMask(10, 1, { x: 0, y: 0, w: 6, h: 1 });
    const b = rectMask(10, 1, { x: 4, y: 0, w: 6, h: 1 });
    expect(count(combineMasks(a, b, 'add').data)).toBe(10);
    expect(count(combineMasks(a, b, 'subtract').data)).toBe(4);
    expect(count(combineMasks(a, b, 'intersect').data)).toBe(2);
    expect(combineMasks(a, b, 'replace')).toBe(b);
    expect(combineMasks(null, b, 'add')).toBe(b);
    expect(maskEmpty(combineMasks(null, b, 'subtract'))).toBe(true);
    expect(maskEmpty(null)).toBe(true);
    expect(maskEmpty(fullMask(2, 2))).toBe(false);
  });
  it('Umriss für die Ameisen: ein Rechteck hat vier zusammengefasste Kanten', () => {
    const edges = maskEdges(rectMask(10, 10, { x: 2, y: 3, w: 4, h: 2 }));
    expect(edges).toHaveLength(4);
    expect(edges).toContainEqual({ x1: 2, y1: 3, x2: 6, y2: 3 });
    expect(edges).toContainEqual({ x1: 6, y1: 3, x2: 6, y2: 5 });
  });
  it('auf eine versetzte Ebene übertragen, löschen und behalten', () => {
    const m = rectMask(10, 10, { x: 2, y: 2, w: 2, h: 2 });
    const local = maskForLayer(m, 1, 1, 4, 4);
    expect(Array.from(local)).toEqual([0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0]);
    const px = img(4, 4, () => [10, 20, 30, 255]);
    clearMasked(px, local);
    expect(px[5 * 4 + 3]).toBe(0);
    expect(px[3]).toBe(255);
    const keep = img(4, 4, () => [10, 20, 30, 255]);
    keepMasked(keep, local);
    expect(keep[3]).toBe(0);
    expect(keep[5 * 4 + 3]).toBe(255);
  });
});

describe('Bild: Pinsel', () => {
  it('Stempel in festem Abstand, Rest wird mitgenommen', () => {
    const a = stampsAlong({ x: 0, y: 0 }, { x: 10, y: 0 }, 4, 0);
    expect(a.points.map((p) => p.x)).toEqual([4, 8]);
    expect(a.carry).toBeCloseTo(2);
    const b = stampsAlong({ x: 10, y: 0 }, { x: 13, y: 0 }, 4, a.carry);
    expect(b.points.map((p) => p.x)).toEqual([12]);
  });
  it('Spitze: hart mit glatter Kante, weich auslaufend', () => {
    expect(tipAlpha(0, 10, 1)).toBe(1);
    expect(tipAlpha(10, 10, 1)).toBe(0.5);
    expect(tipAlpha(11, 10, 1)).toBe(0);
    expect(tipAlpha(2, 10, 0.5)).toBe(1);
    expect(tipAlpha(7.5, 10, 0.5)).toBeCloseTo(0.5);
    expect(tipAlpha(10, 10, 0)).toBe(0);
    const t = renderTip(5, 1);
    expect(t.side).toBe(5);
    expect(t.alpha[2 * 5 + 2]).toBe(255);
  });
  it('Größe mit [ ] in Schritten wie Photoshop, Härte in 25 %', () => {
    expect(stepBrushSize(5, 1)).toBe(6);
    expect(stepBrushSize(10, 1)).toBe(20);
    expect(stepBrushSize(95, 1)).toBe(100);
    expect(stepBrushSize(100, 1)).toBe(125);
    expect(stepBrushSize(10, -1)).toBe(9);
    expect(stepBrushSize(15, -1)).toBe(10);
    expect(stepBrushSize(125, -1)).toBe(100);
    expect(stepBrushSize(1, -1)).toBe(1);
    expect(stepHardness(0.5, 1)).toBe(0.75);
    expect(stepHardness(0.6, -1)).toBe(0.5);
    expect(stepHardness(1, 1)).toBe(1);
  });
});

describe('Bild: Freistellen', () => {
  const doc: BildDoc = { ...newBildDoc({ width: 100, height: 80, ppi: 72, background: 'white' }, 'a'), guides: [{ axis: 'x', pos: 50 }] };
  it('Griffe finden und ziehen (⇧ hält das Seitenverhältnis)', () => {
    const r: Rect = { x: 10, y: 10, w: 40, h: 20 };
    expect(cropHandleAt(r, { x: 10, y: 10 }, 3)).toBe('nw');
    expect(cropHandleAt(r, { x: 30, y: 30 }, 3)).toBe('s');
    expect(cropHandleAt(r, { x: 30, y: 20 }, 3)).toBe('move');
    expect(cropHandleAt(r, { x: 90, y: 90 }, 3)).toBeNull();
    expect(dragCrop(r, 'e', 10, 0)).toEqual({ x: 10, y: 10, w: 50, h: 20 });
    expect(dragCrop(r, 'move', -5, 5)).toEqual({ x: 5, y: 15, w: 40, h: 20 });
    expect(dragCrop(r, 'w', 50, 0)).toEqual({ x: 50, y: 10, w: 10, h: 20 }); // kippt
    const k = dragCrop(r, 'se', 40, 0, true);
    expect(k.w / k.h).toBeCloseTo(2);
    expect(roundCrop({ x: 0.4, y: 0.6, w: 10.2, h: 5 })).toEqual({ x: 0, y: 1, w: 11, h: 5 });
  });
  it('Anwenden: neue Größe, Ebenen und Hilfslinien rücken mit', () => {
    const d = applyCrop(doc, { x: 20, y: 10, w: 50, h: 40 });
    expect([d.width, d.height]).toEqual([50, 40]);
    expect(d.layers[0]).toMatchObject({ x: -20, y: -10, width: 100, height: 80 });
    expect(d.guides).toEqual([{ axis: 'x', pos: 30 }]);
    expect(applyCrop(doc, { x: 0, y: 0, w: 100, h: 80 })).toBe(doc);
  });
});

describe('Bild: Textsatz', () => {
  const measure = (s: string) => s.length * 10;
  it('Zeilen, Zeilenhöhe und Ausrichtung', () => {
    const t = newTextLayer('t', 'Text 1', 100, 50, { text: 'Hallo\nWelt!!', size: 20, lineHeight: 1.5 });
    const left = layoutText(t, measure);
    expect(left.box).toEqual({ x: 100, y: 50, w: 60, h: 60 });
    expect(left.lines.map((l) => [l.text, l.x, l.y])).toEqual([['Hallo', 0, 5], ['Welt!!', 0, 35]]);
    const center = layoutText({ ...t, align: 'center' }, measure);
    expect(center.box.x).toBe(70);
    expect(center.lines[0].x).toBe(5);
    const right = layoutText({ ...t, align: 'right' }, measure);
    expect(right.box.x).toBe(40);
    expect(right.lines[0].x).toBe(10);
    expect(anchorFor('center', 70, 60)).toBe(100);
  });
  it('CSS-Schrift mit Schnitt und Stil', () => {
    expect(cssFont({ font: 'Georgia', size: 40, bold: true, italic: true }, 0.5)).toBe('italic 700 20px "Georgia", "Helvetica Neue", Helvetica, Arial, sans-serif');
  });
});

/** Pixel im Speicher für das Protokoll. */
function memory(): PixelAccess & { layers: Map<string, { w: number; data: Uint8ClampedArray }> } {
  const layers = new Map<string, { w: number; data: Uint8ClampedArray }>();
  return {
    layers,
    size(id) {
      const l = layers.get(id);
      return l ? { w: l.w, h: l.data.length / 4 / l.w } : null;
    },
    replace(id, w, _h, data) {
      if (data) layers.set(id, { w, data: new Uint8ClampedArray(data) });
      else layers.delete(id);
    },
    read(id, r) {
      const l = layers.get(id)!;
      const out = new Uint8ClampedArray(r.w * r.h * 4);
      for (let y = 0; y < r.h; y++) out.set(l.data.subarray(((r.y + y) * l.w + r.x) * 4, ((r.y + y) * l.w + r.x + r.w) * 4), y * r.w * 4);
      return out;
    },
    write(id, r, d) {
      const l = layers.get(id)!;
      for (let y = 0; y < r.h; y++) l.data.set(d.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.y + y) * l.w + r.x) * 4);
    },
  };
}

describe('Bild: Protokoll mit Pixel-Kacheln', () => {
  it('Kacheln einer Geste: nur die berührten, am Rand beschnitten', () => {
    const t = new TileSet(100, 70, 64);
    t.mark({ x: 60, y: 10, w: 10, h: 5 });
    expect(t.rects()).toEqual([{ x: 0, y: 0, w: 64, h: 64 }, { x: 64, y: 0, w: 36, h: 64 }]);
    t.mark({ x: 99, y: 69, w: 30, h: 30 });
    expect(t.count).toBe(3);
    expect(t.bounds()).toEqual({ x: 0, y: 0, w: 100, h: 70 });
    t.mark({ x: -50, y: -50, w: 10, h: 10 });
    expect(t.count).toBe(3);
  });

  it('Rückgängig/Wiederholen tauscht nur die Kacheln; Sprung im Protokoll', () => {
    const px = memory();
    const w = 128;
    const h = 64;
    px.layers.set('l', { w, data: new Uint8ClampedArray(w * h * 4) });
    const doc = newBildDoc({ width: w, height: h, ppi: 72, background: 'white' }, 'l');
    const hist = new BildHistory(doc);
    // „Pinselstrich“ in der rechten Kachel
    const before = new Uint8ClampedArray(px.layers.get('l')!.data);
    const stroke = new Uint8ClampedArray(64 * 64 * 4).fill(200);
    px.write('l', { x: 64, y: 0, w: 64, h: 64 }, stroke);
    const tiles = new TileSet(w, h);
    tiles.mark({ x: 70, y: 5, w: 3, h: 3 });
    hist.push('Pinsel', doc, [{ layerId: 'l', tiles: tilesFrom(before, w, tiles.rects()) }]);
    expect(hist.bytes).toBe(64 * 64 * 4);
    const moved = updateLayer(doc, 'l', { x: 5 });
    hist.push('Verschieben', moved);
    expect(hist.steps.map((s) => s.label)).toEqual(['Öffnen', 'Pinsel', 'Verschieben']);
    expect(hist.goTo(0, px)).toEqual(['l']);
    expect(hist.present).toBe(doc);
    expect(px.layers.get('l')!.data[64 * 4]).toBe(0);
    expect(hist.redo(px)).toEqual(['l']);
    expect(px.layers.get('l')!.data[64 * 4]).toBe(200);
    expect(hist.bytes).toBe(64 * 64 * 4); // nur ein Stand je Kachel
    hist.redo(px);
    expect(hist.present).toBe(moved);
    // neuer Schritt nach Rückgängig verwirft den Wiederholen-Zweig
    hist.undo(px);
    hist.push('Neue Ebene', doc);
    expect(hist.canRedo).toBe(false);
    expect(hist.steps.map((s) => s.label)).toEqual(['Öffnen', 'Pinsel', 'Neue Ebene']);
  });

  it('höchstens 50 Schritte und eine Byte-Grenze; ältester wird Grundlage', () => {
    const doc = newBildDoc({ width: 8, height: 8, ppi: 72, background: 'white' }, 'l');
    const hist = new BildHistory(doc, 'Öffnen', 50, 1000);
    for (let i = 0; i < 60; i++) hist.push(`Schritt ${i}`, updateLayer(doc, 'l', { x: i + 1 }));
    expect(hist.steps).toHaveLength(51);
    expect(hist.steps[0].label).toBe('Schritt 9');
    const big = [{ layerId: 'l', tiles: [{ x: 0, y: 0, w: 8, h: 8, data: new Uint8ClampedArray(256) }] }];
    for (let i = 0; i < 6; i++) hist.push('Pinsel', doc, big);
    expect(hist.bytes).toBeLessThanOrEqual(1000);
    expect(hist.canUndo).toBe(true);
  });

  it('unveränderte Kacheln fallen weg; aktive Ebene ändern ohne Schritt', () => {
    const t = [{ x: 0, y: 0, w: 1, h: 1, data: new Uint8ClampedArray([1, 2, 3, 4]) }, { x: 1, y: 0, w: 1, h: 1, data: new Uint8ClampedArray([1, 2, 3, 4]) }];
    expect(changedTiles(t, (r) => (r.x === 0 ? new Uint8ClampedArray([1, 2, 3, 4]) : new Uint8ClampedArray([9, 9, 9, 9])))).toHaveLength(1);
    const doc = newBildDoc(setup, 'l');
    const hist = new BildHistory(doc);
    hist.push('Neue Ebene', addLayer(doc, newPixelLayer('m', 'Ebene 2', 40, 30)));
    hist.undo({ read: () => null, write: () => undefined, size: () => null, replace: () => undefined });
    hist.amend({ ...hist.present, activeLayerId: null });
    expect(hist.canRedo).toBe(true);
    expect(hist.referencedLayers()).toEqual(new Set(['l', 'm']));
  });
});

describe('Bild: Versionsdatei', () => {
  it('Dokument und Ebenen-PNGs (Base64) lesen; Kaputtes wird abgelehnt', () => {
    const doc = newBildDoc(setup, 'l');
    const bytes = new Uint8Array([137, 80, 78, 71, 0, 255]);
    const v = parseBildVersion({ bildVersion: 1, doc, layers: { l: bytesToBase64(bytes), x: 5 } })!;
    expect(v.doc).toEqual(doc);
    expect(Object.keys(v.layers)).toEqual(['l']);
    expect(Array.from(base64ToBytes(v.layers.l))).toEqual(Array.from(bytes));
    expect(parseBildVersion({ bildVersion: 2, doc, layers: {} })).toBeNull();
    expect(parseBildVersion({ bildVersion: 1, doc: { version: 1 }, layers: {} })).toBeNull();
    expect(parseBildVersion(null)).toBeNull();
  });
});
