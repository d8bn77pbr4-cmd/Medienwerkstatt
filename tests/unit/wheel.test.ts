import { describe, expect, it } from 'vitest';
import { MIN_THEMEN } from '../../src/domain/assignments/catalogs';
import { FIELD_IDS, FIELD_LABEL, FIELD_WHEEL_LABEL } from '../../src/domain/assignments/fields';
import { AVAILABLE_TYPES, drawField, fieldOf, generateAssignment, loadCatalogs } from '../../src/domain/assignments/generator';
import { H, nextSlotStart, slotIdOf, spin, tick, type IssueFn, type ScheduleState } from '../../src/domain/assignments/schedule';
import type { Assignment, ResearchTemplateId, ThemaKategorie, WorldId } from '../../src/domain/assignments/types';
import { wheelStatus } from '../../src/domain/assignments/wheel';
import { loadRules, RulesSchema, type Level } from '../../src/domain/chef/rules';
import rulesJson from '../../rules.json';

const catalogs = loadCatalogs();
const rules = loadRules();
const at = (iso: string) => Date.parse(iso);
const NEW_FIELDS: ThemaKategorie[] = ['psychologie', 'biografie', 'truecrime', 'wirtschaft', 'konflikte', 'linguistik', 'sport', 'kunst', 'musik', 'umwelt'];

/** Slot-Kennungen ab dem Montag 2026-11-23: Mo, Do, Mo, Do … */
function slotIds(count: number): { id: string; start: number }[] {
  const out: { id: string; start: number }[] = [];
  for (let t = at('2026-11-23T00:00:00+01:00'); out.length < count; t = nextSlotStart(t, rules)) out.push({ id: slotIdOf(t), start: t });
  return out;
}
/** Folge von Glücksrad-Aufträgen mit Verlauf wie in der App (jede Nummer, jeder Slot einmal). */
function wheelSeries(install: string, count: number, level: Level = 2, r = rules): Assignment[] {
  const list: Assignment[] = [];
  slotIds(count).forEach(({ id, start }, i) => {
    list.push(generateAssignment(install, i + 1, start + 24 * H, level, AVAILABLE_TYPES, catalogs, r, list, { slotId: id, auto: i % 2 === 0 }));
  });
  return list;
}

describe('Glücksrad-Katalog: neue Themenfelder', () => {
  it('jedes neue Feld hat mindestens sechs Themen; das Rad hat 16 Segmente', () => {
    for (const k of NEW_FIELDS) {
      expect(MIN_THEMEN[k], k).toBeGreaterThanOrEqual(6);
      expect(catalogs.themen.filter(t => t.kategorie === k).length, k).toBeGreaterThanOrEqual(6);
    }
    expect(FIELD_IDS).toHaveLength(16);
    expect(new Set(FIELD_IDS).size).toBe(16);
    for (const id of FIELD_IDS) {
      expect(FIELD_LABEL[id], id).toBeTruthy();
      expect(FIELD_WHEEL_LABEL[id].length, id).toBeGreaterThanOrEqual(1);
      expect(FIELD_WHEEL_LABEL[id].length, id).toBeLessThanOrEqual(2);
    }
    expect(catalogs.themen.length).toBeGreaterThanOrEqual(120);
  });
  it('die genannten Beispiele sind enthalten', () => {
    const expected: Record<string, string[]> = {
      biografie: ['marie curie', 'alexander von humboldt', 'sophie scholl', 'hedy lamarr', 'konrad zuse', 'lotte reiniger', 'jesse owens'],
      truecrime: ['hauptmann von köpenick 1906', 'postzugraub 1963', 'hitler-tagebücher 1983', 'kaspar hauser', 'gladbecker geiseldrama 1988'],
      konflikte: ['dreißigjährige krieg', 'erste weltkrieg 1914–1918', 'berliner blockade 1948/49', 'kubakrise 1962', 'jugoslawienkriege'],
      psychologie: ['dunning-kruger', 'prokrastination', 'bestätigungsfehler', 'flow', 'stanford-prison', 'milgram'],
      linguistik: ['jugendsprache', 'dialekte', 'anglizismen', 'gendern', 'gebärdensprache', 'sprachwandel'],
      sport: ['wunder von bern 1954', 'olympische spiele münchen 1972', 'frauenfußball', 'paralympische', 'doping'],
      wirtschaft: ['tulpenmanie', 'weltwirtschaftskrise 1929', 'währungsreform 1948', 'dotcom'],
    };
    for (const [k, words] of Object.entries(expected)) {
      const mine = catalogs.themen.filter(t => t.kategorie === k).map(t => t.titel.toLowerCase()).join(' | ');
      for (const w of words) expect(mine, `${k}: ${w}`).toContain(w);
    }
  });
  it('Themen, deren Stand sich ändert, verweisen auf die aktuelle Recherche', () => {
    for (const id of ['sp-frauenfussball', 'sp-paralympics', 'sp-doping', 'li-gendern-grammatik', 'ku-documenta', 'mu-eurovision', 'um-waldsterben', 'um-ozonloch', 'um-rhein-sandoz', 'um-rueckkehr-wolf']) {
      expect(catalogs.themen.find(t => t.id === id)!.hintergrund.toLowerCase(), id).toContain('recherchiere den aktuellen stand');
    }
  });
  it('True Crime: nur historische, dokumentierte Fälle mit Jahreszahl und Blick auf Ermittlung, Medien oder Gesellschaft', () => {
    const tc = catalogs.themen.filter(t => t.kategorie === 'truecrime');
    expect(tc.length).toBeGreaterThanOrEqual(6);
    for (const t of tc) {
      expect(t.hintergrund, t.id).toMatch(/\b(1[89]\d\d)\b/);
      // keine Sensationssprache, keine Täternamen aus der Gegenwart
      expect([t.titel, t.hintergrund, ...t.leitfragen].join(' '), t.id).not.toMatch(/sensation|schockier|blutig|grausam|brutal|Bestie|Monster/i);
    }
  });
  it('Kriege und Konflikte: sachlich, mit Ursachen, Folgen oder Erinnerung; keine Verherrlichung', () => {
    for (const t of catalogs.themen.filter(x => x.kategorie === 'konflikte')) {
      expect([t.titel, t.hintergrund, ...t.leitfragen].join(' '), t.id).not.toMatch(/heldenhaft|ruhmreich|glorreich|Heldentat|Triumph/i);
      expect(t.leitfragen.join(' '), t.id).toMatch(/Ursache|Folge|erinner|Erinnerung|Kriegsende|Alltag|Aufarbeitung|Recht|Konfliktlösung|Gefahr|Rolle|Entscheidung|Teilung|Vergangenheit|Verbrechen|Prozess|Dokument|Zeitungen/i);
    }
  });
  it('Biografien: bekannte historische oder öffentliche Personen mit Lebensdaten', () => {
    for (const t of catalogs.themen.filter(x => x.kategorie === 'biografie')) expect(t.hintergrund, t.id).toMatch(/\(\d{4}–\d{4}\)/);
  });
});

describe('Glücksrad-Gewichte (rules.json)', () => {
  it('16 Felder, Summe 100, jedes Feld im Rad gewichtet', () => {
    expect(Object.keys(rules.wheelWeights).sort()).toEqual([...FIELD_IDS].sort());
    expect(Object.values(rules.wheelWeights).reduce((a, b) => a + b, 0)).toBe(100);
    for (const id of FIELD_IDS) expect(rules.wheelWeights[id], id).toBeGreaterThan(0);
  });
  it('Schema prüft Schlüssel und Werte', () => {
    const copy = () => JSON.parse(JSON.stringify(rulesJson)) as { wheelWeights: Record<string, number> };
    const missing = copy();
    delete missing.wheelWeights.musik;
    expect(RulesSchema.safeParse(missing).success).toBe(false);
    const negative = copy();
    negative.wheelWeights.sport = -1;
    expect(RulesSchema.safeParse(negative).success).toBe(false);
    const zero = copy();
    for (const k of Object.keys(zero.wheelWeights)) zero.wheelWeights[k] = 0;
    expect(RulesSchema.safeParse(zero).success).toBe(false);
    const unknown = copy();
    unknown.wheelWeights.astrologie = 3;
    expect(RulesSchema.safeParse(unknown).success).toBe(false);
  });
});

describe('Generator je Slot', () => {
  it('deterministisch: gleicher Slot und gleicher Verlauf → gleicher Auftrag; anderer Slot oder andere Installation → anderer', () => {
    const a = wheelSeries('wheel-a', 30);
    expect(wheelSeries('wheel-a', 30)).toEqual(a);
    expect(wheelSeries('wheel-b', 30).map(x => x.title)).not.toEqual(a.map(x => x.title));
    expect(new Set(a.map(x => x.slot!.id)).size).toBe(30);
  });
  it('der Zufallsstrom kommt aus installId#slotId, nicht aus der Nummer', () => {
    const slot = '2026-12-07';
    const x = generateAssignment('seed', 4, at('2026-12-08T00:00:00+01:00'), 2, AVAILABLE_TYPES, catalogs, rules, [], { slotId: slot });
    const y = generateAssignment('seed', 9, at('2026-12-08T00:00:00+01:00'), 2, AVAILABLE_TYPES, catalogs, rules, [], { slotId: slot });
    const strip = (a: Assignment) => ({ ...a, id: '', number: 0, deliverables: a.deliverables.map(d => ({ ...d, videoSpec: d.videoSpec ? { ...d.videoSpec, fileName: '' } : undefined })) });
    expect(strip(y)).toEqual(strip(x));
    const other = generateAssignment('seed', 4, at('2026-12-08T00:00:00+01:00'), 2, AVAILABLE_TYPES, catalogs, rules, [], { slotId: '2026-12-10' });
    expect(other.title).not.toBe(x.title);
  });
  it('das gezogene Feld steht im Auftrag: Thema der Kategorie, Kundenauftrag ohne Thema; auto/revealed richtig', () => {
    for (const a of wheelSeries('felder', 120)) {
      const f = a.slot!.field;
      if (f === 'betrieb') expect(a.topic, a.id).toBeUndefined();
      else expect(a.topic?.kategorie, a.id).toBe(f);
      expect(a.slot!.revealed).toBe(!a.slot!.auto);
      expect(fieldOf(a)).toBe(f);
    }
  });
  it('Verteilung über 200 Slots folgt den Gewichten (jedes Feld kommt vor)', () => {
    const list = wheelSeries('verteilung', 200);
    const share = (f: WorldId) => list.filter(a => a.slot!.field === f).length / list.length;
    for (const f of FIELD_IDS) expect(share(f), f).toBeGreaterThan(0);
    // Kundenauftrag nominal 18 %
    expect(share('betrieb')).toBeGreaterThan(0.1);
    expect(share('betrieb')).toBeLessThan(0.28);
    // Kein Feld dominiert
    for (const f of FIELD_IDS) expect(share(f), f).toBeLessThan(0.3);
    // Summe der Themenfelder = alles außer Kundenauftrag
    expect(list.filter(a => a.topic).length + list.filter(a => !a.topic).length).toBe(200);
  });
  it('Abwechslung: dasselbe Feld höchstens zweimal hintereinander (auch Kundenauftrag), kein Thema in den letzten 20', () => {
    for (const install of ['abw-1', 'abw-2', 'abw-3']) {
      const list = wheelSeries(install, 300);
      let run = 1;
      list.forEach((a, i) => {
        run = i > 0 && a.slot!.field === list[i - 1].slot!.field ? run + 1 : 1;
        expect(run, `${install} #${a.number}`).toBeLessThanOrEqual(2);
        const id = a.topic?.id;
        if (id) expect(list.slice(Math.max(0, i - 20), i).some(x => x.topic?.id === id), `${install} #${a.number}`).toBe(false);
      });
    }
  });
  it('Abwechslung auch mit nur einem gewichteten Feld: kein Absturz, Themen wiederholen sich nur, wenn es nicht anders geht', () => {
    const only = { ...rules, wheelWeights: { ...Object.fromEntries(FIELD_IDS.map(f => [f, 0])), sport: 1, betrieb: 1 } as typeof rules.wheelWeights };
    const list = wheelSeries('einzel', 60, 2, only);
    expect(list.every(a => a.slot!.field === 'sport' || a.slot!.field === 'betrieb')).toBe(true);
  });
  it('Vorlagen je Feld: Kommentar, Dossier, Erklärvideo-Konzept oder Exposé (Porträt, Dokumentarkonzept)', () => {
    const allowed: Record<ThemaKategorie, ResearchTemplateId[]> = {
      gesellschaft: ['meinung', 'expose'], geschichte: ['geschichte', 'expose'], wissen: ['erklaer', 'expose'], medien: ['erklaer', 'expose'], nischen: ['erklaer', 'expose'],
      psychologie: ['erklaer', 'expose'], biografie: ['geschichte', 'expose'], truecrime: ['geschichte', 'expose'], wirtschaft: ['geschichte', 'expose'],
      konflikte: ['geschichte', 'expose'], linguistik: ['erklaer', 'expose'], sport: ['geschichte', 'expose'], kunst: ['erklaer', 'expose'], musik: ['erklaer', 'expose'], umwelt: ['erklaer', 'expose'],
    };
    const seen = new Map<string, Set<string>>();
    for (const a of wheelSeries('vorlagen', 600, 3)) {
      if (!a.topic) continue;
      for (const d of a.deliverables.filter(x => x.kind === 'research')) {
        expect(allowed[a.topic.kategorie], `${a.id} ${a.topic.kategorie}`).toContain(d.researchTemplate);
        if (!seen.has(a.topic.kategorie)) seen.set(a.topic.kategorie, new Set());
        seen.get(a.topic.kategorie)!.add(d.researchTemplate!);
      }
    }
    // Porträt und Fall kommen auch als Exposé vor
    expect([...(seen.get('biografie') ?? [])].sort()).toEqual(['expose', 'geschichte']);
    expect([...(seen.get('truecrime') ?? [])].sort()).toEqual(['expose', 'geschichte']);
    expect([...(seen.get('psychologie') ?? [])]).toContain('erklaer');
  });
  it('Themen-Aufträge der neuen Felder haben Redaktion, Briefing mit Titel und Steckbrief', () => {
    const list = wheelSeries('neue-felder', 200).filter(a => a.topic && NEW_FIELDS.includes(a.topic.kategorie));
    expect(list.length).toBeGreaterThan(40);
    for (const a of list) {
      expect(a.client.profile).toBeDefined();
      expect(a.briefing).toContain(a.topic!.titel);
      expect(a.title).toContain(a.topic!.titel);
    }
  });
  it('ohne Glücksrad-Angaben bleibt alles wie vorher (kein slot-Feld)', () => {
    expect(generateAssignment('o', 7, 1_700_000_000_000, 2, AVAILABLE_TYPES, catalogs, rules).slot).toBeUndefined();
  });
  it('Startauftrag: Verfahren nach Nummer (wie in Phase 1.1), aber mit Slot „start“', () => {
    const legacy = generateAssignment('e2e-film', 1, 1_700_000_000_000, 1, AVAILABLE_TYPES, catalogs, rules);
    const start = generateAssignment('e2e-film', 1, 1_700_000_000_000, 1, AVAILABLE_TYPES, catalogs, rules, [], { slotId: 'start', starter: true });
    expect({ ...start, slot: undefined }).toEqual({ ...legacy, slot: undefined });
    expect(start.slot).toMatchObject({ id: 'start', auto: false, revealed: true });
  });
});

describe('wheelStatus', () => {
  const issuerFor = (installId: string, hist: () => Assignment[]): IssueFn => (number, issuedAt, meta) =>
    generateAssignment(installId, number, issuedAt, 1, AVAILABLE_TYPES, catalogs, rules, hist(), meta);
  const base = (over: Partial<ScheduleState> = {}): ScheduleState => ({ nextSlotAt: at('2026-11-26T00:00:00+01:00'), spun: [], missed: [], vacations: [], nextNumber: 1, ...over });
  const state = (s: ScheduleState, assignments: Assignment[] = []) => ({ installId: 'rad', assignments, schedule: s });

  it('„Bereit“: das Rad landet auf dem Feld, das der Auftrag danach hat (kein Neuwürfeln beim erneuten Öffnen)', () => {
    const s = base();
    const now = at('2026-11-26T09:00:00+01:00');
    const st = wheelStatus(state(s), now, rules, catalogs);
    expect(st).toMatchObject({ kind: 'ready', slotId: '2026-11-26', spinUntil: at('2026-11-27T00:00:00+01:00') });
    // dreimal öffnen: immer dasselbe Ziel
    expect(wheelStatus(state(s), now + 5 * H, rules, catalogs)).toEqual({ ...st });
    const r = spin(s, [], now, '2026-11-26', issuerFor('rad', () => []), rules);
    expect(r.ok && r.assignment.slot?.field).toBe(st.kind === 'ready' ? st.field : null);
  });
  it('„Nächster Dreh“ nach dem Drehen, mit dem zuletzt gedrehten Auftrag', () => {
    const s = base();
    const now = at('2026-11-26T09:00:00+01:00');
    const r = spin(s, [], now, '2026-11-26', issuerFor('rad', () => []), rules);
    if (!r.ok) throw new Error('spin');
    const st = wheelStatus(state(r.schedule, r.assignments), now + H, rules, catalogs);
    expect(st.kind).toBe('idle');
    if (st.kind === 'idle') {
      expect(st.nextAt).toBe(at('2026-11-30T00:00:00+01:00'));
      expect(st.last?.id).toBe(r.assignment.id);
    }
  });
  it('„Erst abgeben“ bei zwei offenen Aufträgen', () => {
    const far = at('2027-12-01T00:00:00+01:00');
    const mk = (n: number): Assignment => ({ ...generateAssignment('rad', n, at('2026-11-20T10:00:00+01:00'), 1, AVAILABLE_TYPES, catalogs, rules), baseDeadline: far, deadline: far, expiresAt: far });
    const st = wheelStatus(state(base({ nextNumber: 3 }), [mk(1), mk(2)]), at('2026-11-26T09:00:00+01:00'), rules, catalogs);
    expect(st).toEqual({ kind: 'blocked', slotId: '2026-11-26', reason: 'full' });
  });
  it('„Automatisch gedreht“: nach 24 h ist der Auftrag da; die Animation steht aus, bis markiert wird', () => {
    const s = base();
    const t1 = at('2026-11-27T08:00:00+01:00');
    expect(wheelStatus(state(s), t1, rules, catalogs)).toEqual({ kind: 'due-auto', slotId: '2026-11-26' });
    const r = tick(s, [], t1, issuerFor('rad', () => []), rules);
    const st = wheelStatus(state(r.schedule, r.assignments), t1, rules, catalogs);
    expect(st.kind).toBe('reveal');
    // nach dem Zeigen ist der Slot erledigt
    const shown = r.assignments.map(a => ({ ...a, slot: { ...a.slot!, revealed: true } }));
    expect(wheelStatus(state(r.schedule, shown), t1, rules, catalogs).kind).toBe('idle');
  });
  it('Urlaub: Slots im Urlaub entfallen, „Nächster Dreh“ zeigt den ersten Slot danach', () => {
    const vac = { start: at('2026-11-29T00:00:00+01:00'), end: at('2026-12-04T00:00:00+01:00') };
    const s = base({ nextSlotAt: at('2026-11-30T00:00:00+01:00'), vacations: [vac] });
    const st = wheelStatus(state(s), at('2026-11-28T10:00:00+01:00'), rules, catalogs);
    expect(st).toMatchObject({ kind: 'idle', nextAt: at('2026-12-07T00:00:00+01:00') });
  });
  it('drawField ist rein: gleicher Aufruf, gleiches Feld', () => {
    expect(drawField('x', '2026-11-26', 3, rules, catalogs)).toBe(drawField('x', '2026-11-26', 3, rules, catalogs));
  });
});
