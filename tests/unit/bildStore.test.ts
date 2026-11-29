import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockBackend } from '../../src/backend/MockBackend';
import { addLayer, newPixelLayer, updateLayer } from '../../src/domain/bild/doc';
import { freeProjectsOf, newBildProject, newFreeProject, type BildProject } from '../../src/domain/projects';
import { PROJECT_FORMATS } from '../../src/domain/projects';
import { resetAppForTests, useApp } from '../../src/state/appStore';
import { MemoryPixels, memoryImage } from '../../src/state/bildPixels';
import { BILD_SAVE_DEBOUNCE_MS, resetBildForTests, setBildPixelsForTests, useBild } from '../../src/state/bildStore';
import { saveNow } from '../../src/state/autosave';
import { openTarget } from '../../src/state/openProject';
import { resetProjectForTests, useProject } from '../../src/state/projectStore';

const t0 = Date.parse('2026-11-28T10:00:00+01:00');
const bild = () => useBild.getState();
const setup = { width: 8, height: 4, ppi: 72, background: 'transparent' as const };
let px: MemoryPixels;

function project(name = 'Plakat', id = 'p-bild0001-aaaa-4bbb-8ccc-000000000001'): BildProject {
  return newBildProject(name, setup, t0, id);
}
const dirOf = (p: BildProject) => `/mock/Medienwerkstatt/${p.folder}`;
const rgba = (id: string, i: number) => Array.from(px.data(id)!.subarray(i * 4, i * 4 + 4));

beforeEach(() => {
  localStorage.clear();
  resetAppForTests();
  resetProjectForTests();
  resetBildForTests();
  px = new MemoryPixels();
  setBildPixelsForTests(px);
});
afterEach(() => {
  vi.useRealTimers();
  resetBildForTests();
  resetProjectForTests();
  resetAppForTests();
});

describe('App-Sammlung: Projekte gehören zu einem Programm', () => {
  it('ältere Einträge ohne app sind Schnitt; Bild-Projekte brauchen eine gültige Größe; Unbekanntes fällt weg', () => {
    const schnitt = newFreeProject('Film', PROJECT_FORMATS[0].format, t0, 'p-1');
    const list = freeProjectsOf([
      schnitt,
      { ...newBildProject('Bild', setup, t0, 'p-2') },
      { id: 'p-3', name: 'kaputt', app: 'bild', bild: { width: 0, height: 1, ppi: 72 } },
      { id: 'p-4', name: 'Später', app: 'motion', format: PROJECT_FORMATS[0].format },
    ]);
    expect(list.map((p) => [p.id, p.app ?? 'schnitt'])).toEqual([['p-1', 'schnitt'], ['p-2', 'bild']]);
    expect(list[1]).toMatchObject({ app: 'bild', bild: setup });
  });

  it('createBildProject legt das Projekt an; openTarget öffnet es im Bildprogramm, nicht im Schnitt', async () => {
    const b = new MockBackend();
    await useApp.getState().init(b, { now: () => t0 });
    const p = useApp.getState().createBildProject('  Thumbnail ', { width: 1280, height: 720, ppi: 72, background: 'white' })!;
    expect(p).toMatchObject({ name: 'Thumbnail', app: 'bild' });
    expect(await openTarget({ kind: 'free', project: p }, b)).toBe(true);
    expect(bild().status).toBe('ready');
    expect(bild().doc).toMatchObject({ width: 1280, height: 720, background: 'white' });
    expect(useProject.getState().target).toBeNull();
    expect(useApp.getState().state!.lastOpened).toEqual({ kind: 'free', id: p.id });
    // Wechsel zum Schnitt schließt das Bild (vorher gesichert)
    const film = useApp.getState().createProject('Film', PROJECT_FORMATS[0].format)!;
    expect(await openTarget({ kind: 'free', project: film }, b)).toBe(true);
    expect(useProject.getState().status).toBe('ready');
    expect(bild().status).toBe('idle');
    expect((await b.loadBild(dirOf(p))).value).not.toBeNull();
  });
});

describe('Bild-Store: Speichern, Protokoll, Versionen', () => {
  it('neues Dokument wird sofort gesichert (bild.json und PNG der Ebene); Neuladen stellt den Stand her', async () => {
    const b = new MockBackend();
    const p = project();
    expect(await bild().open(p, b)).toBe(true);
    const doc = bild().doc!;
    const id = doc.layers[0].id;
    expect((await b.loadBild(dirOf(p))).value).toEqual(doc);
    expect(b.fileBytes(`${dirOf(p)}/Ebenen/${id}.png`)).not.toBeNull();
    // Malen: rotes Pixel bei (1,0)
    const data = new Uint8ClampedArray(8 * 4 * 4);
    data.set([255, 0, 0, 255], 4);
    expect(bild().paintRect('Pinsel', id, { x: 0, y: 0, w: 8, h: 4 }, data)).toBe(true);
    expect(bild().savePending).toBe(true);
    await bild().flush();
    expect(bild().savePending).toBe(false);
    // Neu öffnen (wie ein Neustart) liest die Pixel aus der PNG-Datei
    resetBildForTests();
    px = new MemoryPixels();
    setBildPixelsForTests(px);
    await bild().open(p, b);
    expect(rgba(id, 1)).toEqual([255, 0, 0, 255]);
    expect(bild().steps.map((s) => s.label)).toEqual(['Öffnen']);
  });

  it('Rückgängig/Wiederholen stellt Pixel und Dokument her; Protokoll-Sprung; Änderungen werden gesichert', async () => {
    vi.useFakeTimers();
    const b = new MockBackend();
    await bild().open(project(), b);
    const id = bild().doc!.layers[0].id;
    const red = new Uint8ClampedArray(4).fill(255);
    bild().paintRect('Pinsel', id, { x: 2, y: 1, w: 1, h: 1 }, red);
    const doc2 = addLayer(bild().doc!, newPixelLayer('neu', 'Ebene 2', 8, 4));
    px.create('neu', 8, 4);
    bild().commit('Neue Ebene', doc2, { touched: ['neu'] });
    expect(bild().steps.map((s) => s.label)).toEqual(['Öffnen', 'Pinsel', 'Neue Ebene']);
    bild().goTo(0);
    expect(bild().doc!.layers).toHaveLength(1);
    expect(rgba(id, 1 * 8 + 2)).toEqual([0, 0, 0, 0]);
    expect(bild().canRedo).toBe(true);
    bild().redo();
    expect(rgba(id, 1 * 8 + 2)).toEqual([255, 255, 255, 255]);
    bild().redo();
    expect(bild().doc!.layers.map((l) => l.id)).toEqual([id, 'neu']);
    // Geste: Deckkraft-Regler ist ein Schritt
    bild().commit('Deckkraft', updateLayer(bild().doc!, 'neu', { opacity: 0.8 }), { coalesce: 'op' });
    bild().commit('Deckkraft', updateLayer(bild().doc!, 'neu', { opacity: 0.4 }), { coalesce: 'op' });
    expect(bild().steps).toHaveLength(4);
    // aktive Ebene wählen ist kein Schritt
    bild().select(id);
    expect(bild().steps).toHaveLength(4);
    expect(bild().doc!.activeLayerId).toBe(id);
    await vi.advanceTimersByTimeAsync(BILD_SAVE_DEBOUNCE_MS + 10);
    expect((await b.loadBild(bild().dir!)).value!.layers.map((l) => l.opacity)).toEqual([1, 0.4]);
  });

  it('Sicherungsversion enthält die Ebenen-PNGs; Wiederherstellen holt Pixel zurück und sichert den Stand davor', async () => {
    const b = new MockBackend();
    const p = project();
    await bild().open(p, b);
    const id = bild().doc!.layers[0].id;
    const green = new Uint8ClampedArray(8 * 4 * 4);
    for (let i = 0; i < 32; i++) green.set([0, 255, 0, 255], i * 4);
    bild().paintRect('Füllen', id, { x: 0, y: 0, w: 8, h: 4 }, green);
    expect(await bild().saveVersion('2026-11-28 10-00-00.json')).toBe(true);
    expect(bild().rev).toBe(bild().versionedRev);
    // danach übermalen und Ebene verschieben
    bild().paintRect('Löschen', id, { x: 0, y: 0, w: 8, h: 4 }, new Uint8ClampedArray(8 * 4 * 4));
    bild().commit('Verschieben', updateLayer(bild().doc!, id, { x: 3 }));
    await bild().restoreVersion('2026-11-28 10-00-00.json', '2026-11-28 10-05-00.json');
    expect(rgba(id, 0)).toEqual([0, 255, 0, 255]);
    expect(bild().doc!.layers[0].x).toBe(0);
    expect(bild().steps.map((s) => s.label)).toEqual(['Version geladen']);
    const names = (await bild().listVersions()).map((v) => v.name);
    expect(names).toEqual(['2026-11-28 10-05-00.json', '2026-11-28 10-00-00.json']);
    // Die Sicherung des Stands davor hat die gelöschten Pixel und die Verschiebung.
    const before = await b.restoreBildVersion(bild().dir!, '2026-11-28 10-05-00.json');
    expect(before.doc.layers[0].x).toBe(3);
    const mem = new MemoryPixels();
    const { base64ToBytes } = await import('../../src/domain/bild/version');
    await mem.decode('x', base64ToBytes(before.layers[id]));
    expect(Array.from(mem.data('x')!.subarray(0, 4))).toEqual([0, 0, 0, 0]);
    // auf der Platte steht wieder der grüne Stand
    expect(Array.from(b.fileBytes(`${dirOf(p)}/Ebenen/${id}.png`)!.subarray(12, 16))).toEqual([0, 255, 0, 255]);
  });

  it('⌘S im Bildprogramm legt eine Bild-Version an', async () => {
    const b = new MockBackend();
    await useApp.getState().init(b, { now: () => t0 });
    await bild().open(project(), b);
    await saveNow('project', () => new Date(2026, 10, 28, 11, 0, 0));
    expect((await bild().listVersions()).map((v) => v.name)).toEqual(['2026-11-28 11-00-00.json']);
  });

  it('beschädigtes Dokument wird nicht überschrieben; unlesbare Ebene bleibt leer mit Hinweis', async () => {
    const b = new MockBackend();
    const p = project();
    localStorage.setItem(`mw-bild:${dirOf(p)}`, JSON.stringify({ version: 1, width: 0 }));
    await bild().open(p, b);
    expect(bild().status).toBe('error');
    expect(bild().loadError).toBe('Das Bilddokument ist beschädigt.');
    resetBildForTests();
    setBildPixelsForTests((px = new MemoryPixels()));
    localStorage.setItem(`mw-bild:${dirOf(p)}`, JSON.stringify({ version: 1, width: 8, height: 4, ppi: 72, background: 'white', activeLayerId: 'a', layers: [{ id: 'a', name: 'Foto', kind: 'pixel', width: 8, height: 4 }] }));
    await b.writeFile(dirOf(p), 'Ebenen/a.png', new Uint8Array([1, 2, 3]));
    await bild().open(p, b);
    expect(bild().status).toBe('ready');
    expect(bild().loadWarning).toBe('Die Ebene „Foto“ ließ sich nicht lesen und ist leer.');
    expect(px.size('a')).toEqual({ w: 8, h: 4 });
    // die unlesbare Datei wird beim Sichern nicht überschrieben, solange niemand darauf malt
    bild().commit('Verschieben', updateLayer(bild().doc!, 'a', { x: 1 }));
    await bild().flush();
    expect(Array.from(b.fileBytes(`${dirOf(p)}/Ebenen/a.png`)!)).toEqual([1, 2, 3]);
  });

  it('platzierte Bilder: MemoryPixels liest das Rohformat', async () => {
    const m = new MemoryPixels();
    await expect(m.decode('x', memoryImage(2, 1, [1, 2, 3, 4]))).resolves.toEqual({ w: 2, h: 1 });
    expect(Array.from(m.data('x')!)).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
    await expect(m.decode('y', new Uint8Array([1]))).rejects.toThrow();
  });
});
