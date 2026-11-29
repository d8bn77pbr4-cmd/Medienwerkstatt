import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockBackend } from '../../src/backend/MockBackend';
import { isValidState } from '../../src/backend/schema';
import type { AppState } from '../../src/backend/types';
import { docsForProject, normalizeResearchDocs, DOC_TEMPLATES } from '../../src/domain/researchDocs';
import { projectOptions } from '../../src/features/recherche/links';
import { SAVE_DEBOUNCE_MS, resetAppForTests, useApp } from '../../src/state/appStore';

const t0 = Date.parse('2026-11-24T10:00:00+01:00');
const app = () => useApp.getState();
const docs = () => app().state!.researchDocs ?? [];
let now = t0;

beforeEach(() => {
  localStorage.clear();
  resetAppForTests();
  now = t0;
});
afterEach(() => {
  vi.useRealTimers();
  resetAppForTests();
});

describe('Recherche-Hub: Datenmodell', () => {
  it('ein alter Stand ohne researchDocs ist gültig und lädt mit leerer Liste', async () => {
    await app().init(new MockBackend(), { now: () => now });
    const old: Partial<AppState> = { ...app().state! };
    delete old.researchDocs;
    expect(isValidState(old)).toBe(true);
    resetAppForTests();
    localStorage.setItem('mw-state', JSON.stringify(old));
    await app().init(new MockBackend(), { now: () => now });
    expect(app().ready).toBe(true);
    expect(docs()).toEqual([]);
  });

  it('kaputte Einträge fallen weg, fehlende Felder werden aufgefüllt', () => {
    const out = normalizeResearchDocs([{ id: 'r-1', templateId: 'gibtsnicht' }, { nope: true }, null]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'r-1', templateId: 'notiz', fields: {}, sources: [], notes: '', linkedProjectIds: [] });
  });

  it('Vorlagenliste beginnt mit Exposé und endet mit der freien Notiz', () => {
    expect(DOC_TEMPLATES[0].label).toBe('Exposé');
    expect(DOC_TEMPLATES[DOC_TEMPLATES.length - 1]).toEqual({ id: 'notiz', label: 'Freie Notiz' });
  });
});

describe('Recherche-Hub: Aktionen', () => {
  beforeEach(async () => {
    await app().init(new MockBackend(), { now: () => now });
  });

  it('anlegen, ändern (gedrosselt gesichert), duplizieren, löschen', async () => {
    const d = app().createResearchDoc('expose')!;
    expect(d.id).toMatch(/^r-/);
    expect(docs()).toHaveLength(1);
    expect(d.title).toBe('Exposé');

    now += 5000;
    app().updateResearchDoc(d.id, { fields: { arbeitstitel: 'Kaffee' }, notes: 'Notiz', title: 'Mein Exposé' });
    expect(docs()[0]).toMatchObject({ title: 'Mein Exposé', notes: 'Notiz', fields: { arbeitstitel: 'Kaffee' }, updatedAt: t0 + 5000, createdAt: t0 });

    const copy = app().duplicateResearchDoc(d.id)!;
    expect(copy.id).not.toBe(d.id);
    expect(copy.title).toBe('Mein Exposé (Kopie)');
    expect(copy.fields).toEqual({ arbeitstitel: 'Kaffee' });
    expect(docs()).toHaveLength(2);

    app().deleteResearchDoc(d.id);
    expect(docs().map((x) => x.id)).toEqual([copy.id]);
    app().deleteResearchDoc('r-gibtsnicht');
    expect(docs()).toHaveLength(1);
  });

  it('Änderungen landen über den Debounce im Speicher', async () => {
    vi.useFakeTimers();
    const d = app().createResearchDoc('notiz')!;
    await vi.advanceTimersByTimeAsync(0);
    app().updateResearchDoc(d.id, { notes: 'abc' });
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS + 50);
    const saved = JSON.parse(localStorage.getItem('mw-state') ?? '{}') as AppState;
    expect(saved.researchDocs?.[0]?.notes).toBe('abc');
  });

  it('Verknüpfen und Lösen wirkt in beide Richtungen und ist idempotent', () => {
    const a = app().createResearchDoc('meinung')!;
    const b = app().createResearchDoc('notiz')!;
    const p = app().createProject('Mein Film', { width: 1920, height: 1080, fps: 25 })!;
    app().linkResearchDoc(a.id, p.id);
    app().linkResearchDoc(a.id, p.id);
    app().linkResearchDoc(b.id, p.id);
    expect(docs().find((x) => x.id === a.id)!.linkedProjectIds).toEqual([p.id]);
    // Projekt → Recherchen
    expect(docsForProject(docs(), p.id).map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    // Recherche → Projekte (dieselben Daten, als Auswahl für „Verknüpfte Projekte“)
    const names = projectOptions(app().state!).filter((o) => docs().find((x) => x.id === a.id)!.linkedProjectIds.includes(o.id)).map((o) => o.name);
    expect(names).toEqual(['Mein Film']);

    app().unlinkResearchDoc(a.id, p.id);
    expect(docsForProject(docs(), p.id).map((x) => x.id)).toEqual([b.id]);
    expect(docs().find((x) => x.id === a.id)!.linkedProjectIds).toEqual([]);
    app().unlinkResearchDoc(a.id, p.id);
    app().linkResearchDoc('r-gibtsnicht', p.id);
    expect(docs()).toHaveLength(2);
  });
});
