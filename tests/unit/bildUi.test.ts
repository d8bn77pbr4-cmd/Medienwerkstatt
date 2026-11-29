import { describe, expect, it } from 'vitest';
import { BILD_COMMANDS, BILD_KEYMAP, matchBildKey } from '../../src/features/bild/bildKeymap';
import { exportFileName, exportSize } from '../../src/features/bild/BildExportSheet';
import { centered, fitView, nextZoom, toDoc, toScreen, zoomAt, zoomLabel } from '../../src/features/bild/view';
import { KEYMAP, matchKey } from '../../src/features/werkstatt/keymap';
import { entryApp, filterEntries, latestOfApp, appFilterOf, projectEntries } from '../../src/features/werkstatt/projectList';
import { newBildProject, newFreeProject, PROJECT_FORMATS } from '../../src/domain/projects';
import type { AppState } from '../../src/backend/types';

const key = (k: string, o: Partial<KeyboardEvent> = {}) => ({ key: k, code: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o });

describe('Bild: Tastenkürzel nach Photoshop', () => {
  it('jeder Befehl hat eine Belegung, keine Kombination ist doppelt belegt', () => {
    for (const c of BILD_COMMANDS) expect(BILD_KEYMAP.some((b) => b.command === c), c).toBe(true);
    const seen = new Map<string, string>();
    for (const b of BILD_KEYMAP) {
      const shifts = b.loose ? [false, true] : [!!b.shift];
      const alts = b.loose ? [false, true] : [!!b.alt];
      for (const k of b.keys) for (const s of shifts) for (const a of alts) {
        const id = `${b.meta ? 'm' : ''}${s ? 's' : ''}${a ? 'a' : ''}+${k}`;
        expect(seen.get(id) ?? b.command, id).toBe(b.command);
        seen.set(id, b.command);
      }
    }
  });
  it('Werkzeuge und Farben', () => {
    expect(matchBildKey(key('b'))?.command).toBe('tool.brush');
    expect(matchBildKey(key('M', { shiftKey: true }))?.command).toBe('tool.marqueeCycle');
    expect(matchBildKey(key('G', { shiftKey: true }))?.command).toBe('tool.fillCycle');
    expect(matchBildKey(key('d'))?.command).toBe('color.reset');
    expect(matchBildKey(key('d', { metaKey: true }))?.command).toBe('select.none');
    expect(matchBildKey(key('x'))?.command).toBe('color.swap');
    expect(matchBildKey(key('d', { ctrlKey: true }))).toBeNull();
  });
  it('Klammern auch auf deutscher Tastatur (⌥5/⌥6), Härte mit ⇧', () => {
    expect(matchBildKey(key('[', { altKey: true }))?.command).toBe('brush.smaller');
    expect(matchBildKey(key(']'))?.command).toBe('brush.bigger');
    expect(matchBildKey(key('{', { shiftKey: true }))?.command).toBe('brush.softer');
    expect(matchBildKey(key(']', { metaKey: true, altKey: true }))?.command).toBe('layer.up');
  });
  it('Kürzel mit ⌥ greifen auch über den Tastencode (⌥ ändert das Zeichen auf dem Mac)', () => {
    expect(matchBildKey(key('º', { code: 'Digit0', metaKey: true, altKey: true }))?.command).toBe('zoom.actual');
    expect(matchBildKey(key('0', { metaKey: true }))?.command).toBe('zoom.fit');
    expect(matchBildKey(key('„', { code: 'KeyW', metaKey: true, altKey: true, shiftKey: true }))?.command).toBe('export.as');
    expect(matchBildKey(key('Ω', { code: 'KeyZ', metaKey: true, altKey: true }))?.command).toBe('history.back');
    expect(matchBildKey(key('Backspace', { altKey: true }))?.command).toBe('edit.fillFg');
    expect(matchBildKey(key('Backspace'))?.command).toBe('edit.clear');
  });
  it('keine Überschneidung mit den globalen Kürzeln ⌘1–⌘4 und ⌘S', () => {
    for (const k of ['1', '2', '3', '4', 's']) expect(matchBildKey(key(k, { metaKey: true })), k).toBeNull();
  });
  it('Teil E: Zauberstab, Kopierstempel, ⌘T, ⇧⌘I, ⇧F6, ⌘L, ⌘M, ⌘U wie Photoshop; ⌘M ist hier Gradationskurven', () => {
    expect(matchBildKey(key('w'))?.command).toBe('tool.wand');
    expect(matchBildKey(key('s'))?.command).toBe('tool.stamp');
    expect(matchBildKey(key('t', { metaKey: true }))?.command).toBe('transform.free');
    expect(matchBildKey(key('t'))?.command).toBe('tool.text');
    expect(matchBildKey(key('I', { metaKey: true, shiftKey: true }))?.command).toBe('select.invert');
    expect(matchBildKey(key('i'))?.command).toBe('tool.eyedropper');
    expect(matchBildKey(key('F6', { shiftKey: true }))?.command).toBe('select.feather');
    expect(matchBildKey(key('l', { metaKey: true }))?.command).toBe('adjust.levels');
    expect(matchBildKey(key('m', { metaKey: true }))?.command).toBe('adjust.curves');
    expect(matchBildKey(key('m'))?.command).toBe('tool.marquee');
    expect(matchBildKey(key('u', { metaKey: true }))?.command).toBe('adjust.hueSat');
    // Die Übersicht erklärt die Ausnahme bei ⌘M
    expect(KEYMAP.length).toBeGreaterThan(0);
    expect(BILD_KEYMAP.find((b) => b.command === 'adjust.curves')?.label).toMatch(/Minimieren/);
  });
  it('Schnitt- und Bild-Keymap sind getrennt: gleiche Taste, anderer Befehl', () => {
    expect(matchKey(key('i'))?.command).toBe('mark.in');
    expect(matchBildKey(key('i'))?.command).toBe('tool.eyedropper');
    expect(matchKey(key('c'))?.command).toBe('tool.razor');
    expect(matchBildKey(key('c'))?.command).toBe('tool.crop');
    expect(KEYMAP.length).toBeGreaterThan(0);
  });
});

describe('Bild: Ansicht', () => {
  it('Zoomstufen wie Photoshop', () => {
    expect(nextZoom(1, 1)).toBe(2);
    expect(nextZoom(1, -1)).toBe(0.6667);
    expect(nextZoom(0.7719, 1)).toBe(1);
    expect(nextZoom(0.7719, -1)).toBe(0.6667);
    expect(nextZoom(32, 1)).toBe(32);
  });
  it('Einpassen, 100 % mittig, Zoom um einen Punkt', () => {
    const v = fitView({ w: 1000, h: 500 }, { w: 548, h: 600 });
    expect(v.zoom).toBe(0.5);
    expect(v.x).toBe(24);
    expect(v.y).toBe(175);
    expect(centered({ w: 100, h: 100 }, { w: 300, h: 200 }, 1)).toEqual({ zoom: 1, x: 100, y: 50 });
    const z = zoomAt({ zoom: 1, x: 0, y: 0 }, 2, { x: 50, y: 50 });
    expect(toDoc(z, { x: 50, y: 50 })).toEqual({ x: 50, y: 50 });
    expect(toScreen(z, { x: 0, y: 0 })).toEqual({ x: -50, y: -50 });
    expect(zoomLabel(0.6667)).toBe('66,67 %');
    expect(zoomLabel(2)).toBe('200 %');
  });
});

describe('Bild: Export', () => {
  it('Dateiname ohne Pfadzeichen, mit Endung; Größe in Prozent', () => {
    expect(exportFileName('Mein Bild', 'png')).toBe('Mein Bild.png');
    expect(exportFileName('../x/y:z.jpg', 'jpg')).toBe('-x-y-z.jpg');
    expect(exportFileName('...', 'png')).toBe('Bild.png');
    expect(exportSize(1280, 720, 50)).toEqual({ w: 640, h: 360 });
    expect(exportSize(3, 3, 1)).toEqual({ w: 1, h: 1 });
  });
});

describe('App-Sammlung: Übersicht', () => {
  const t0 = 1_000;
  const state = (projects: AppState['projects'], lastOpened?: AppState['lastOpened']) => ({ projects, lastOpened, assignments: [] }) as unknown as AppState;
  it('Filter und zuletzt geöffnetes Projekt je Programm', () => {
    const film = { ...newFreeProject('Film', PROJECT_FORMATS[0].format, t0, 'p-1'), openedAt: 3 };
    const bild1 = { ...newBildProject('Plakat', { width: 10, height: 10, ppi: 72, background: 'white' }, t0, 'p-2'), openedAt: 2 };
    const bild2 = { ...newBildProject('Thumb', { width: 10, height: 10, ppi: 72, background: 'white' }, t0, 'p-3'), openedAt: 1 };
    const s = state([film, bild1, bild2], { kind: 'free', id: 'p-3' });
    const all = projectEntries(s);
    expect(all.map(entryApp)).toEqual(['bild', 'schnitt', 'bild']);
    expect(filterEntries(all, 'bild').map((e) => (e.kind === 'free' ? e.project.name : ''))).toEqual(['Thumb', 'Plakat']);
    expect(filterEntries(all, 'alle')).toHaveLength(3);
    const latest = latestOfApp(s, 'bild');
    expect(latest?.kind === 'free' && latest.project.id).toBe('p-3');
    expect(latestOfApp(state([bild1]), 'schnitt')).toBeNull();
    expect(appFilterOf('bild')).toBe('bild');
    expect(appFilterOf('motion')).toBe('motion');
    expect(appFilterOf('ton')).toBe('ton');
    expect(appFilterOf('audio')).toBe('alle');
    expect(appFilterOf(null)).toBe('alle');
  });
});
