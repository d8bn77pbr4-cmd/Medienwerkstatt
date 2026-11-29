import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockBackend } from '../../src/backend/MockBackend';
import { defaultAdjustment } from '../../src/domain/bild/adjust';
import { BLEND_IDS, BLEND_MODES, blendOp } from '../../src/domain/bild/blend';
import { addLayer, maskKey, newAdjustmentLayer, newBildDoc, newPixelLayer, sanitizeBildDoc, updateLayer } from '../../src/domain/bild/doc';
import { fullMask, rectMask } from '../../src/domain/bild/mask';
import { newBildProject } from '../../src/domain/projects';
import { resetAppForTests } from '../../src/state/appStore';
import { fillGray, MemoryPixels } from '../../src/state/bildPixels';
import { resetBildForTests, setBildPixelsForTests, useBild } from '../../src/state/bildStore';
import { resetProjectForTests } from '../../src/state/projectStore';

const bild = () => useBild.getState();
const t0 = Date.parse('2026-11-28T10:00:00+01:00');
const setup = { width: 8, height: 4, ppi: 72, background: 'white' as const };
let px: MemoryPixels;
const project = () => newBildProject('Maskentest', setup, t0, 'p-bild0001-aaaa-4bbb-8ccc-000000000002');

beforeEach(() => {
  localStorage.clear();
  resetAppForTests();
  resetProjectForTests();
  resetBildForTests();
  px = new MemoryPixels();
  setBildPixelsForTests(px);
});
afterEach(() => {
  resetBildForTests();
  resetProjectForTests();
  resetAppForTests();
});

describe('Bild: Füllmethoden', () => {
  it('15 Füllmethoden mit Photoshop-Namen; 14 davon sind Canvas-Operationen', () => {
    expect(BLEND_MODES.map((b) => b.label)).toEqual([
      'Normal', 'Multiplizieren', 'Negativ multiplizieren', 'Ineinanderkopieren', 'Weiches Licht', 'Hartes Licht', 'Farbig abwedeln',
      'Farbig nachbelichten', 'Abdunkeln', 'Aufhellen', 'Differenz', 'Farbton', 'Sättigung', 'Farbe', 'Luminanz',
    ]);
    expect(new Set(BLEND_IDS).size).toBe(15);
    expect(BLEND_MODES.slice(1).map((b) => b.op)).toEqual(['multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'color-burn', 'darken', 'lighten', 'difference', 'hue', 'saturation', 'color', 'luminosity']);
    expect(blendOp('normal')).toBe('source-over');
  });
});

describe('Bild: Dokument aus Teil D lädt, neue Felder werden geprüft', () => {
  it('ein Dokument aus Teil D (ohne Maske, Transformation, Einstellungsebenen) bleibt unverändert', () => {
    const old = { version: 1, width: 40, height: 30, ppi: 72, background: 'white', activeLayerId: 'l1', layers: [{ id: 'l1', name: 'Ebene 1', visible: true, locked: false, opacity: 0.5, blendMode: 'normal', mask: null, x: 3, y: -2, kind: 'pixel', width: 40, height: 30 }] };
    const doc = sanitizeBildDoc(old)!;
    expect(doc.layers[0]).toEqual(old.layers[0]);
    expect(doc.layers[0]).not.toHaveProperty('tf');
  });
  it('unbekannte Füllmethode → Normal; Maske und Transformation werden begrenzt; kaputte Einstellungsebene fällt weg', () => {
    const raw = {
      version: 1, width: 40, height: 30, ppi: 72, background: 'white', activeLayerId: 'a',
      layers: [
        { id: 'a', kind: 'adjustment', blendMode: 'multiply', adjustment: { type: 'brightnessContrast', brightness: 500, contrast: 0 }, mask: { enabled: false, ox: 1.4, oy: 0, w: 40, h: 30 } },
        { id: 'b', kind: 'adjustment', adjustment: { type: 'unbekannt' } },
        { id: 'c', kind: 'text', blendMode: 'wirr', mask: { w: 0, h: 5 }, tf: { sx: 2, sy: 0, rot: 400 }, text: 'x' },
        { id: 'd', kind: 'shape', width: 5, height: 5, tf: { sx: 1, sy: 1, rot: 0 } },
      ],
    };
    const doc = sanitizeBildDoc(raw)!;
    expect(doc.layers.map((l) => l.id)).toEqual(['a', 'c', 'd']);
    expect(doc.layers[0]).toMatchObject({ kind: 'adjustment', blendMode: 'multiply', adjustment: { brightness: 150 }, mask: { enabled: false, ox: 1, w: 40, h: 30 } });
    expect(doc.layers[1]).toMatchObject({ blendMode: 'normal', mask: null, tf: { sx: 2, sy: 1, rot: 400 } });
    // die Identität wird nicht gespeichert
    expect(doc.layers[2]).not.toHaveProperty('tf');
  });
});

describe('Bild-Store: Masken, vergrößerte Ebenen, Auswahl im Protokoll', () => {
  it('Maske wird als PNG gesichert, kommt in die Version und beim Wiederherstellen und Neuladen zurück', async () => {
    const b = new MockBackend();
    const p = project();
    await bild().open(p, b);
    const dir = bild().dir!;
    const base = bild().doc!;
    const adj = { ...newAdjustmentLayer('adj-1', 'Kurven 1', 'curves', defaultAdjustment('curves')), mask: { enabled: true, ox: 0, oy: 0, w: 8, h: 4 } };
    fillGray(px, maskKey('adj-1'), 8, 4, 255);
    bild().commit('Neue Einstellungsebene', addLayer(base, adj), { touched: [maskKey('adj-1')] });
    // eine Zeile der Maske schwarz malen (als Schritt mit Kacheln)
    const black = new Uint8ClampedArray(8 * 4);
    for (let i = 0; i < 8; i++) black.set([0, 0, 0, 255], i * 4);
    bild().paintRect('Maske malen', maskKey('adj-1'), { x: 0, y: 0, w: 8, h: 1 }, black.subarray(0, 32));
    await bild().flush();
    expect(b.fileBytes(`${dir}/Ebenen/adj-1.mask.png`)).not.toBeNull();
    expect(await bild().saveVersion('2026-11-28 10-00-00.json')).toBe(true);
    const v = await b.restoreBildVersion(dir, '2026-11-28 10-00-00.json');
    expect(Object.keys(v.layers).sort()).toEqual([base.layers[0].id, 'adj-1.mask'].sort());
    // Maske auf Weiß zurücksetzen, dann die Version wiederherstellen
    bild().paintRect('Maske malen', maskKey('adj-1'), { x: 0, y: 0, w: 8, h: 1 }, new Uint8ClampedArray(32).fill(255));
    await bild().restoreVersion('2026-11-28 10-00-00.json', '2026-11-28 10-01-00.json');
    expect(Array.from(px.data(maskKey('adj-1'))!.subarray(0, 4))).toEqual([0, 0, 0, 255]);
    // Neuladen
    resetBildForTests();
    px = new MemoryPixels();
    setBildPixelsForTests(px);
    await bild().open(p, b);
    expect(bild().doc!.layers.map((l) => l.kind)).toEqual(['pixel', 'adjustment']);
    expect(Array.from(px.data(maskKey('adj-1'))!.subarray(0, 4))).toEqual([0, 0, 0, 255]);
    expect(Array.from(px.data(maskKey('adj-1'))!.subarray(32, 36))).toEqual([255, 255, 255, 255]);
  });

  it('fehlt die Maskendatei, ist die Ebene ganz sichtbar (weiß); eine unlesbare Datei gibt zusätzlich einen Hinweis', async () => {
    const b = new MockBackend();
    const p = project();
    await bild().open(p, b);
    const dir = bild().dir!;
    const base = bild().doc!;
    const l = { ...newAdjustmentLayer('adj-2', 'Belichtung 1', 'exposure'), mask: { enabled: true, ox: 0, oy: 0, w: 8, h: 4 } };
    // Dokument mit Maske, aber ohne Maskendatei im Projektordner
    await b.saveBild(dir, addLayer(base, l));
    resetBildForTests();
    px = new MemoryPixels();
    setBildPixelsForTests(px);
    await bild().open(p, b);
    expect(bild().status).toBe('ready');
    expect(bild().loadWarning).toBeNull();
    expect(px.size(maskKey('adj-2'))).toEqual({ w: 8, h: 4 });
    expect(Array.from(px.data(maskKey('adj-2'))!.subarray(0, 4))).toEqual([255, 255, 255, 255]);
    // beschädigte Datei: weiß und Hinweis
    await b.writeFile(dir, 'Ebenen/adj-2.mask.png', new Uint8Array([1, 2, 3]));
    resetBildForTests();
    px = new MemoryPixels();
    setBildPixelsForTests(px);
    await bild().open(p, b);
    expect(bild().loadWarning).toBe('Die Maske von „Belichtung 1“ ließ sich nicht lesen; die Ebene ist ganz sichtbar.');
    expect(Array.from(px.data(maskKey('adj-2'))!.subarray(0, 4))).toEqual([255, 255, 255, 255]);
  });

  it('Ebene vergrößern ist ein Schritt mit ganzer Fläche: Rückgängig stellt Größe und Pixel her', async () => {
    const b = new MockBackend();
    await bild().open(project(), b);
    const doc = bild().doc!;
    const id = doc.layers[0].id;
    // Ebene auf 4×2 verkleinern (Ausgangslage: Dokument 8×4 ist größer als die Ebene)
    px.replace(id, 4, 2, new Uint8ClampedArray(4 * 2 * 4).fill(7));
    const small = updateLayer(doc, id, { width: 4, height: 2 } as never);
    bild().commit('Klein', small, { touched: [id] });
    const old = px.read(id, { x: 0, y: 0, w: 4, h: 2 })!;
    // wachsen: neue Fläche 8×4, alte Pixel bei (2,1)
    const grown = new Uint8ClampedArray(8 * 4 * 4);
    for (let y = 0; y < 2; y++) grown.set(old.subarray(y * 16, (y + 1) * 16), ((y + 1) * 8 + 2) * 4);
    px.replace(id, 8, 4, grown);
    const next = updateLayer(small, id, { x: -2, y: -1, width: 8, height: 4 } as never);
    bild().commit('Ebene vergrößern', next, { patches: [{ layerId: id, tiles: [], replace: { w: 4, h: 2, data: old } }], touched: [id] });
    expect(px.size(id)).toEqual({ w: 8, h: 4 });
    bild().undo();
    expect(px.size(id)).toEqual({ w: 4, h: 2 });
    expect(Array.from(px.data(id)!.subarray(0, 4))).toEqual([7, 7, 7, 7]);
    bild().redo();
    expect(px.size(id)).toEqual({ w: 8, h: 4 });
    expect(Array.from(px.data(id)!.subarray((1 * 8 + 2) * 4, (1 * 8 + 2) * 4 + 4))).toEqual([7, 7, 7, 7]);
  });

  it('Auswahl gehört zum Protokoll: Schritte, Rückgängig, Wiederholen, Springen; Leeres hebt auf', async () => {
    const b = new MockBackend();
    await bild().open(project(), b);
    expect(bild().selection).toBeNull();
    const m = rectMask(8, 4, { x: 1, y: 1, w: 3, h: 2 });
    bild().setSelection('Auswahlrechteck', m);
    expect(bild().selection).toBe(m);
    bild().setSelection('Alles auswählen', fullMask(8, 4));
    expect(bild().steps.map((s) => s.label)).toEqual(['Öffnen', 'Auswahlrechteck', 'Alles auswählen']);
    bild().undo();
    expect(bild().selection).toBe(m);
    bild().undo();
    expect(bild().selection).toBeNull();
    bild().redo();
    expect(bild().selection).toBe(m);
    // dieselbe Auswahl noch einmal ist kein Schritt
    const n = bild().steps.length;
    bild().setSelection('Auswahlrechteck', m);
    expect(bild().steps).toHaveLength(n);
    // ein Dokumentschritt trägt die Auswahl weiter, `selection: null` hebt sie auf (Freistellen)
    bild().commit('Verschieben', updateLayer(bild().doc!, bild().doc!.layers[0].id, { x: 2 }));
    expect(bild().selection).toBe(m);
    bild().commit('Freistellen', bild().doc!, { selection: null });
    expect(bild().selection).toBeNull();
    bild().goTo(1);
    expect(bild().selection).toBe(m);
    bild().setSelection('Leer', { w: 8, h: 4, data: new Uint8Array(32) });
    expect(bild().selection).toBeNull();
  });

  it('Pixelebene mit Maske wird zusammen mit der Ebene kopiert (Schlüssel .mask)', () => {
    const d = newBildDoc(setup, 'l');
    expect(maskKey(d.layers[0].id)).toBe('l.mask');
    expect(newPixelLayer('x', 'X', 2, 2).mask).toBeNull();
  });
});
