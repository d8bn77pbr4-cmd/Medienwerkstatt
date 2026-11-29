import { describe, expect, it } from 'vitest';
import {
  H,
  assignmentTimes,
  canAddVacation,
  migrateSchedule,
  nextSlotStart,
  roundUpTo18,
  slotDeadline,
  slotIdOf,
  slotsDue,
  spin,
  systemClock,
  tick,
  type IssueFn,
  type ScheduleState,
} from '../../src/domain/assignments/schedule';
import type { Assignment } from '../../src/domain/assignments/types';
import { loadRules, RulesSchema } from '../../src/domain/chef/rules';
import rulesJson from '../../rules.json';

const rules = loadRules();
const at = (iso: string) => Date.parse(iso);
/** Mo 23.11.2026, 10:00 Berlin: der Startauftrag der Tests. */
const t0 = at('2026-11-23T10:00:00+01:00');

const issueStub: IssueFn = (number, issuedAt, meta) => ({
  id: `A${number}`, number, issuedAt, deadline: 0, expiresAt: 0, level: 1, type: 'video',
  client: { name: 'x', branche: 'y' }, occasion: '', title: '', briefing: '',
  hook: { id: 'h', text: '', verify: 'self' }, deliverables: [], shootingNotes: [], status: 'open', submissions: [],
  slot: { id: meta.slotId, field: 'betrieb', auto: meta.auto, revealed: !meta.auto },
});
/** Zustand ohne Startauftrag; der nächste Slot beginnt bei `next`. */
const slots = (next: string, over: Partial<ScheduleState> = {}): ScheduleState => ({
  nextSlotAt: at(next), spun: [], missed: [], vacations: [], nextNumber: 1, ...over,
});
/** Ein offener Auftrag mit ferner Frist (belegt einen Platz) oder abgegeben. */
const open = (n: number, issuedAt: number, over: Partial<Assignment> = {}): Assignment => {
  const far = issuedAt + 365 * 24 * H;
  return { ...issueStub(n, issuedAt, { slotId: `x${n}`, auto: false }), baseDeadline: far, deadline: far, expiresAt: far, ...over };
};
const submitted = (a: Assignment, submittedAt: number): Assignment => ({ ...a, status: 'evaluated', submissions: [{ at: submittedAt, evaluationId: 'e', isCorrection: false }] });

describe('Zeitzone im Test', () => {
  it('lokale Zeit läuft in Berlin (Sommer +2, Winter +1)', () => {
    expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).toBe(-120);
    expect(new Date(2026, 0, 1, 12).getTimezoneOffset()).toBe(-60);
  });
});

describe('roundUpTo18', () => {
  it('Frist 18:00 Ortszeit', () => {
    expect(roundUpTo18(at('2026-11-23T10:00:00+01:00'))).toBe(at('2026-11-23T18:00:00+01:00'));
    expect(roundUpTo18(at('2026-11-23T19:30:00+01:00'))).toBe(at('2026-11-24T18:00:00+01:00'));
    expect(roundUpTo18(at('2026-11-23T18:00:00+01:00'))).toBe(at('2026-11-23T18:00:00+01:00'));
  });
  it('über Zeitumstellung bleibt 18:00', () => {
    expect(new Date(roundUpTo18(at('2027-03-26T20:00:00+01:00') + 72 * H)).getHours()).toBe(18);
  });
});

describe('Slots: Montag und Donnerstag 00:00', () => {
  it('nächster Slot-Beginn streng nach dem Zeitpunkt', () => {
    expect(nextSlotStart(at('2026-11-23T10:00:00+01:00'), rules)).toBe(at('2026-11-26T00:00:00+01:00')); // Mo → Do
    expect(nextSlotStart(at('2026-11-26T00:00:00+01:00'), rules)).toBe(at('2026-11-30T00:00:00+01:00')); // genau Do 00:00 → Mo
    expect(nextSlotStart(at('2026-11-26T00:00:00+01:00') - 1, rules)).toBe(at('2026-11-26T00:00:00+01:00'));
    expect(nextSlotStart(at('2026-11-29T23:00:00+01:00'), rules)).toBe(at('2026-11-30T00:00:00+01:00')); // So → Mo
  });
  it('Kennung ist das Datum des Beginns', () => {
    expect(slotIdOf(at('2026-11-23T00:00:00+01:00'))).toBe('2026-11-23');
    expect(slotIdOf(at('2026-11-26T00:00:00+01:00'))).toBe('2026-11-26');
  });
  it('Frist: Montags-Slot endet Do 18:00, Donnerstags-Slot Mo 18:00', () => {
    expect(slotDeadline(at('2026-11-23T00:00:00+01:00'), at('2026-11-24T00:00:00+01:00'), rules)).toBe(at('2026-11-26T18:00:00+01:00'));
    expect(slotDeadline(at('2026-11-26T00:00:00+01:00'), at('2026-11-27T00:00:00+01:00'), rules)).toBe(at('2026-11-30T18:00:00+01:00'));
  });
  it('Frist über die Zeitumstellung bleibt 18:00 (Do 25.3.2027 → Mo 29.3., Sommerzeit ab So)', () => {
    const d = slotDeadline(at('2027-03-25T00:00:00+01:00'), at('2027-03-26T00:00:00+01:00'), rules);
    expect(d).toBe(at('2027-03-29T18:00:00+02:00'));
    expect(new Date(d).getHours()).toBe(18);
  });
  it('Frist über die Zeitumstellung im Herbst bleibt 18:00 (Do 28.10.2027 → Mo 1.11., Winterzeit ab So)', () => {
    const d = slotDeadline(at('2027-10-28T00:00:00+02:00'), at('2027-10-29T00:00:00+02:00'), rules);
    expect(d).toBe(at('2027-11-01T18:00:00+01:00'));
  });
  it('spät ausgegebener Slot bekommt mindestens 48 Stunden Arbeitszeit (auf 18:00 gerundet)', () => {
    // Mo-Slot, erst Mi 09:00 ausgegeben: Do 18:00 wären nur 33 h → Fr 18:00
    expect(slotDeadline(at('2026-11-23T00:00:00+01:00'), at('2026-11-25T09:00:00+01:00'), rules)).toBe(at('2026-11-27T18:00:00+01:00'));
  });
  it('Slot-Beginn und Zeitumstellung: Slot-Tage sind Mo und Do, nie der Umstellungs-Sonntag', () => {
    expect(nextSlotStart(at('2027-03-25T12:00:00+01:00'), rules)).toBe(at('2027-03-29T00:00:00+02:00'));
    expect(nextSlotStart(at('2027-10-28T12:00:00+02:00'), rules)).toBe(at('2027-11-01T00:00:00+01:00'));
  });
});

describe('tick: Startauftrag und Slots', () => {
  it('Startauftrag beim ersten Start: sofort, Frist 72 h auf 18:00 gerundet, danach Slots', () => {
    const s: ScheduleState = { ...slots('2026-11-26T00:00:00+01:00'), starterAt: t0 };
    const r = tick(s, [], t0, issueStub, rules);
    expect(r.assignments).toHaveLength(1);
    expect(r.assignments[0]).toMatchObject({
      number: 1, issuedAt: t0, status: 'open',
      deadline: at('2026-11-26T18:00:00+01:00'),
      expiresAt: at('2026-11-29T18:00:00+01:00'),
    });
    expect(r.assignments[0].slot).toMatchObject({ id: 'start', auto: false });
    expect(r.schedule).toMatchObject({ nextSlotAt: at('2026-11-26T00:00:00+01:00'), nextNumber: 2, spun: ['start'] });
    expect(r.schedule.starterAt).toBeUndefined();
    expect(r.events).toEqual([{ kind: 'issued', assignmentId: 'A1' }]);
  });

  it('der Slot ist 24 Stunden drehbar; vorher gibt tick nichts aus', () => {
    const s = slots('2026-11-26T00:00:00+01:00');
    const now = at('2026-11-26T23:59:00+01:00');
    const r = tick(s, [], now, issueStub, rules);
    expect(r.assignments).toEqual([]);
    expect(r.schedule.nextSlotAt).toBe(at('2026-11-26T00:00:00+01:00'));
    const due = slotsDue(s, [], now, rules).slots;
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ id: '2026-11-26', phase: 'spinnable', effectiveStart: at('2026-11-26T00:00:00+01:00'), autoAt: at('2026-11-27T00:00:00+01:00') });
    // vor dem Beginn ist noch nichts fällig
    expect(slotsDue(s, [], at('2026-11-25T23:59:00+01:00'), rules).slots).toEqual([]);
  });

  it('nach 24 Stunden wird automatisch ausgegeben: Ausgabezeit = Ablauf, Frist = Slot-Ende', () => {
    const s = slots('2026-11-26T00:00:00+01:00');
    const r = tick(s, [], at('2026-11-27T00:00:00+01:00'), issueStub, rules);
    expect(r.assignments).toHaveLength(1);
    expect(r.assignments[0]).toMatchObject({
      issuedAt: at('2026-11-27T00:00:00+01:00'),
      deadline: at('2026-11-30T18:00:00+01:00'),
      expiresAt: at('2026-12-03T18:00:00+01:00'),
      slot: { id: '2026-11-26', auto: true, revealed: false },
    });
    expect(r.schedule).toMatchObject({ spun: ['2026-11-26'], nextNumber: 2, nextSlotAt: at('2026-11-30T00:00:00+01:00') });
    expect(r.events).toEqual([{ kind: 'issued', assignmentId: 'A1' }]);
    // ein zweiter tick ändert nichts mehr
    const again = tick(r.schedule, r.assignments, at('2026-11-27T05:00:00+01:00'), issueStub, rules);
    expect(again.changed).toBe(false);
    expect(again.schedule).toBe(r.schedule);
  });

  it('Montags-Slot: Frist Do 18:00 (3 Tage 18 Stunden nach Slot-Beginn)', () => {
    const r = tick(slots('2026-11-23T00:00:00+01:00'), [], at('2026-11-24T00:00:00+01:00'), issueStub, rules);
    expect(r.assignments[0].deadline).toBe(at('2026-11-26T18:00:00+01:00'));
  });

  it('automatisch ausgegeben über die Zeitumstellung: Do-Slot 25.3.2027 → Frist Mo 18:00 Sommerzeit', () => {
    const r = tick(slots('2027-03-25T00:00:00+01:00'), [], at('2027-03-26T00:00:00+01:00'), issueStub, rules);
    expect(r.assignments[0].deadline).toBe(at('2027-03-29T18:00:00+02:00'));
    expect(r.assignments[0].expiresAt).toBe(at('2027-04-01T18:00:00+02:00'));
  });

  it('Verfallszeit bleibt über die Zeitumstellung (Oktober 2027) 18:00', () => {
    const r = tick(slots('2027-10-28T00:00:00+02:00'), [], at('2027-10-29T00:00:00+02:00'), issueStub, rules);
    expect(r.assignments[0].deadline).toBe(at('2027-11-01T18:00:00+01:00'));
    expect(r.assignments[0].expiresAt).toBe(at('2027-11-04T18:00:00+01:00'));
  });

  it('abgegebene/bewertete Aufträge verfallen nie', () => {
    const a = { ...open(1, t0), deadline: t0 + H, expiresAt: t0 + 2 * H, status: 'submitted' as const };
    const b = { ...open(2, t0), deadline: t0 + H, expiresAt: t0 + 2 * H, status: 'evaluated' as const };
    const r = tick(slots('2026-12-31T00:00:00+01:00', { nextNumber: 3 }), [a, b], t0 + 100 * H, issueStub, rules);
    expect(r.assignments.map(x => x.status)).toEqual(['submitted', 'evaluated']);
    expect(r.events).toEqual([]);
  });

  it('offene Aufträge verfallen nach Frist plus Spätfrist (deadline)', () => {
    const a = { ...open(1, t0), baseDeadline: at('2026-11-26T18:00:00+01:00') };
    const r = tick(slots('2026-12-31T00:00:00+01:00', { nextNumber: 2 }), [a], at('2026-11-29T18:00:00+01:00'), issueStub, rules);
    expect(r.assignments[0]).toMatchObject({ status: 'expired', expiredReason: 'deadline' });
    expect(r.events).toEqual([{ kind: 'expired', assignmentId: 'A1', reason: 'deadline' }]);
  });

  it('mutiert die Eingaben nicht', () => {
    const s = slots('2026-11-23T00:00:00+01:00');
    const copy = JSON.parse(JSON.stringify(s)) as ScheduleState;
    tick(s, [], at('2026-12-20T10:00:00+01:00'), issueStub, rules);
    expect(s).toEqual(copy);
  });
});

describe('spin: Glücksrad selbst drehen', () => {
  const s = slots('2026-11-26T00:00:00+01:00');
  it('gibt jetzt aus, Frist vom Slot, Slot gilt als gedreht', () => {
    const now = at('2026-11-26T14:30:00+01:00');
    const r = spin(s, [], now, '2026-11-26', issueStub, rules);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.assignment).toMatchObject({
      number: 1, issuedAt: now, status: 'open',
      deadline: at('2026-11-30T18:00:00+01:00'),
      slot: { id: '2026-11-26', auto: false, revealed: true },
    });
    expect(r.schedule).toMatchObject({ spun: ['2026-11-26'], nextNumber: 2, nextSlotAt: at('2026-11-30T00:00:00+01:00') });
    // zweimal drehen geht nicht
    expect(spin(r.schedule, r.assignments, now + H, '2026-11-26', issueStub, rules)).toEqual({ ok: false, reason: 'not-spinnable' });
  });
  it('nach den 24 Stunden und für unbekannte Slots ist Drehen abgelehnt', () => {
    expect(spin(s, [], at('2026-11-27T00:00:00+01:00'), '2026-11-26', issueStub, rules)).toEqual({ ok: false, reason: 'not-spinnable' });
    expect(spin(s, [], at('2026-11-26T10:00:00+01:00'), '2026-11-30', issueStub, rules)).toEqual({ ok: false, reason: 'not-spinnable' });
    expect(spin(s, [], at('2026-11-25T10:00:00+01:00'), '2026-11-26', issueStub, rules)).toEqual({ ok: false, reason: 'not-spinnable' });
  });
  it('später Dreh: die Frist hält mindestens 48 Stunden Arbeitszeit', () => {
    const r = spin(slots('2026-11-23T00:00:00+01:00'), [], at('2026-11-23T23:30:00+01:00'), '2026-11-23', issueStub, rules);
    expect(r.ok && r.assignment.deadline).toBe(at('2026-11-26T18:00:00+01:00')); // Do 18:00 liegt schon > 48 h später? 66 h → bleibt
  });
});

describe('höchstens zwei offene Aufträge', () => {
  const two = [open(1, at('2026-11-20T10:00:00+01:00')), open(2, at('2026-11-21T10:00:00+01:00'))];
  it('bei zwei offenen wartet der Slot: nicht drehbar, nicht ausgegeben (blockedBy full)', () => {
    const s = slots('2026-11-23T00:00:00+01:00', { nextNumber: 3 });
    const now = at('2026-11-25T12:00:00+01:00');
    const r = tick(s, two, now, issueStub, rules);
    expect(r.assignments).toHaveLength(2);
    const due = slotsDue(r.schedule, r.assignments, now, rules).slots;
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ phase: 'waiting', blockedBy: 'full' });
    expect(spin(r.schedule, r.assignments, now, '2026-11-23', issueStub, rules)).toEqual({ ok: false, reason: 'not-spinnable' });
  });
  it('die 24 Stunden laufen erst, wenn ein Platz frei ist (Abgabe)', () => {
    const s = slots('2026-11-23T00:00:00+01:00', { nextNumber: 3 });
    const list = [submitted(two[0], at('2026-11-25T09:00:00+01:00')), two[1]];
    const early = slotsDue(s, list, at('2026-11-25T08:00:00+01:00'), rules).slots[0];
    expect(early.phase).toBe('waiting');
    const free = slotsDue(s, list, at('2026-11-25T10:00:00+01:00'), rules).slots[0];
    expect(free).toMatchObject({ phase: 'spinnable', effectiveStart: at('2026-11-25T09:00:00+01:00'), autoAt: at('2026-11-26T09:00:00+01:00') });
    // nach 24 h ab Abgabe: automatisch; Frist mindestens 48 h später (Fr 18:00) statt Do 18:00
    const r = tick(s, list, at('2026-11-26T09:00:00+01:00'), issueStub, rules);
    expect(r.assignments).toHaveLength(3);
    expect(r.assignments[2]).toMatchObject({ issuedAt: at('2026-11-26T09:00:00+01:00'), slot: { auto: true } });
    expect(r.assignments[2].deadline).toBe(at('2026-11-28T18:00:00+01:00'));
  });
  it('Wartezeit über die Zeitumstellung: 24 h Wanduhrzeit (Sa 20:00 → So 20:00)', () => {
    const s = slots('2027-03-25T00:00:00+01:00', { nextNumber: 3 });
    const a = open(1, at('2027-03-22T10:00:00+01:00'));
    const b = submitted(open(2, at('2027-03-23T10:00:00+01:00')), at('2027-03-27T20:00:00+01:00'));
    const due = slotsDue(s, [a, b], at('2027-03-27T21:00:00+01:00'), rules).slots[0];
    expect(due.autoAt).toBe(at('2027-03-28T20:00:00+02:00'));
  });
  it('korrigierende Abgaben geben keinen Platz frei, die erste Abgabe schon', () => {
    const s = slots('2026-11-23T00:00:00+01:00', { nextNumber: 3 });
    const a: Assignment = { ...two[0], status: 'evaluated', submissions: [{ at: at('2026-11-24T10:00:00+01:00'), evaluationId: 'e', isCorrection: false }, { at: at('2026-11-30T10:00:00+01:00'), evaluationId: 'f', isCorrection: true }] };
    expect(slotsDue(s, [a, two[1]], at('2026-11-24T11:00:00+01:00'), rules).slots[0].effectiveStart).toBe(at('2026-11-24T10:00:00+01:00'));
  });
  it('alte Stände mit drei offenen Aufträgen laden: nichts verfällt, nur neue Slots warten', () => {
    const three = [...two, open(3, at('2026-11-22T10:00:00+01:00'))];
    const r = tick(slots('2026-11-23T00:00:00+01:00', { nextNumber: 4 }), three, at('2026-11-25T12:00:00+01:00'), issueStub, rules);
    expect(r.assignments.map(x => x.status)).toEqual(['open', 'open', 'open']);
    expect(r.events).toEqual([]);
  });
});

describe('Aufholen nach langer Abwesenheit', () => {
  it('gibt höchstens den jüngsten verpassten Slot aus; ältere gelten als „verpasst“ (kein Abzug)', () => {
    // seit Do 5.11. nicht geöffnet; jetzt Mi 25.11. 12:00: Slots 5.11., 9.11., 12.11., 16.11., 19.11., 23.11. (Mo, Ablauf Di 00:00)
    const s = slots('2026-11-05T00:00:00+01:00');
    const now = at('2026-11-25T12:00:00+01:00');
    const r = tick(s, [], now, issueStub, rules);
    expect(r.assignments).toHaveLength(1);
    expect(r.assignments[0]).toMatchObject({ slot: { id: '2026-11-23', auto: true }, issuedAt: at('2026-11-24T00:00:00+01:00') });
    // Frist: Slot-Ende Do 18:00 bzw. mindestens 48 h nach „jetzt“ (Fr 18:00) – ein Auftrag soll nie schon verspätet ankommen
    expect(r.assignments[0].deadline).toBe(at('2026-11-27T18:00:00+01:00'));
    expect(r.schedule.missed).toEqual(['2026-11-05', '2026-11-09', '2026-11-12', '2026-11-16', '2026-11-19']);
    expect(r.events.filter(e => e.kind === 'missed')).toHaveLength(5);
    expect(r.events.filter(e => e.kind === 'issued')).toHaveLength(1);
    expect(r.schedule.nextSlotAt).toBe(at('2026-11-26T00:00:00+01:00'));
    expect(r.schedule.nextNumber).toBe(2);
  });
  it('abgelaufener älterer Slot wird ausgegeben, der jüngste ist noch drehbar (Do 02:00 nach Mo-Slot)', () => {
    const r = tick(slots('2026-11-23T00:00:00+01:00'), [], at('2026-11-26T02:00:00+01:00'), issueStub, rules);
    expect(r.assignments).toHaveLength(1);
    expect(r.assignments[0].slot).toMatchObject({ id: '2026-11-23', auto: true });
    expect(r.schedule.nextSlotAt).toBe(at('2026-11-26T00:00:00+01:00'));
    expect(slotsDue(r.schedule, r.assignments, at('2026-11-26T02:00:00+01:00'), rules).slots[0]).toMatchObject({ id: '2026-11-26', phase: 'spinnable' });
  });
  it('mehrere abgelaufene Slots: nur der jüngste wird ausgegeben (Fr nach Mo- und Do-Slot)', () => {
    const r = tick(slots('2026-11-23T00:00:00+01:00'), [], at('2026-11-27T10:00:00+01:00'), issueStub, rules);
    expect(r.assignments.map(a => a.slot?.id)).toEqual(['2026-11-26']);
    expect(r.schedule.missed).toEqual(['2026-11-23']);
  });
  it('über ein Jahr Abwesenheit: ein Auftrag, kein Rückstau, bleibt schnell', () => {
    const r = tick(slots('2025-01-02T00:00:00+01:00'), [], at('2026-11-25T12:00:00+01:00'), issueStub, rules);
    expect(r.assignments).toHaveLength(1);
    expect(r.schedule.nextNumber).toBe(2);
  });
});

describe('Urlaub', () => {
  it('Slots, die im Urlaub beginnen, werden übersprungen (nicht ausgegeben, nicht „verpasst“)', () => {
    const vac = { start: at('2026-11-22T00:00:00+01:00'), end: at('2026-11-26T00:00:00+01:00') }; // So–Mi: Mo-Slot 23.11. im Urlaub
    const s = slots('2026-11-23T00:00:00+01:00', { vacations: [vac] });
    const r = tick(s, [], at('2026-11-25T12:00:00+01:00'), issueStub, rules);
    expect(r.assignments).toEqual([]);
    expect(r.schedule.missed).toEqual([]);
    expect(r.schedule.nextSlotAt).toBe(at('2026-11-26T00:00:00+01:00'));
    // der Do-Slot beginnt nach dem Urlaub und läuft normal
    const later = tick(r.schedule, r.assignments, at('2026-11-27T00:00:00+01:00'), issueStub, rules);
    expect(later.assignments.map(a => a.slot?.id)).toEqual(['2026-11-26']);
  });
  it('im Urlaub gibt es keinen Dreh: ein Slot, der vor dem Urlaub begann, wartet bis zum Urlaubsende', () => {
    const vac = { start: at('2026-11-23T12:00:00+01:00'), end: at('2026-11-25T12:00:00+01:00') };
    const s = slots('2026-11-23T00:00:00+01:00', { vacations: [vac] });
    const during = slotsDue(s, [], at('2026-11-24T10:00:00+01:00'), rules).slots[0];
    expect(during).toMatchObject({ phase: 'waiting', blockedBy: 'vacation', effectiveStart: at('2026-11-25T12:00:00+01:00') });
    const after = slotsDue(s, [], at('2026-11-25T13:00:00+01:00'), rules).slots[0];
    expect(after).toMatchObject({ phase: 'spinnable', autoAt: at('2026-11-26T12:00:00+01:00') });
  });
  it('Urlaub verlängert die Frist eines laufenden Auftrags um die Urlaubszeit (wie bisher)', () => {
    // gedreht Mo 10:00, Frist Do 18:00; Urlaub Di 00:00 – Mi 00:00 (24 h) → Fr 18:00
    const vac = { start: at('2026-11-24T00:00:00+01:00'), end: at('2026-11-25T00:00:00+01:00') };
    const issuedAt = at('2026-11-23T10:00:00+01:00');
    const base = slotDeadline(at('2026-11-23T00:00:00+01:00'), issuedAt, rules);
    expect(base).toBe(at('2026-11-26T18:00:00+01:00'));
    const t = assignmentTimes(issuedAt, base, [vac], rules);
    expect(t.deadline).toBe(at('2026-11-27T18:00:00+01:00'));
    expect(t.expiresAt).toBe(at('2026-11-30T18:00:00+01:00'));
  });
  it('verlängerte Frist über die Zeitumstellung (März 2027) endet 18:00', () => {
    const issuedAt = at('2027-03-24T10:00:00+01:00');
    const base = at('2027-03-25T18:00:00+01:00');
    const vac = { start: at('2027-03-26T12:00:00+01:00'), end: at('2027-03-29T12:00:00+02:00') };
    const t = assignmentTimes(issuedAt, base, [vac], rules);
    expect(new Date(t.deadline).getHours()).toBe(18);
    expect(t.deadline).toBe(at('2027-03-25T18:00:00+01:00')); // Urlaub beginnt nach der Frist: unverändert
    const late = assignmentTimes(issuedAt, at('2027-03-27T18:00:00+01:00'), [vac], rules);
    expect(late.deadline).toBe(at('2027-03-30T18:00:00+02:00'));
    expect(new Date(late.deadline).getHours()).toBe(18);
  });
  it('Urlaub, der nach der Ausgabe eingetragen wird, verschiebt Frist und Verfall; neu rechnen ist idempotent', () => {
    const first = tick(slots('2026-11-23T00:00:00+01:00'), [], at('2026-11-24T00:00:00+01:00'), issueStub, rules);
    expect(first.assignments[0].deadline).toBe(at('2026-11-26T18:00:00+01:00'));
    const vac = { start: at('2026-11-24T01:00:00+01:00'), end: at('2026-12-01T01:00:00+01:00') };
    const s: ScheduleState = { ...first.schedule, vacations: [vac] };
    const now = at('2026-11-24T01:00:00+01:00');
    const r = tick(s, first.assignments, now, issueStub, rules);
    expect(r.changed).toBe(true);
    expect(r.assignments[0].deadline).toBe(at('2026-12-03T18:00:00+01:00'));
    expect(r.assignments[0].expiresAt).toBe(at('2026-12-06T18:00:00+01:00'));
    const again = tick(r.schedule, r.assignments, now + H, issueStub, rules);
    expect(again.changed).toBe(false);
    expect(again.assignments[0].deadline).toBe(r.assignments[0].deadline);
  });
  it('verlängerte Frist, die in einen zweiten Urlaub läuft, verlängert sich weiter (Kaskade)', () => {
    const issuedAt = at('2026-11-23T10:00:00+01:00');
    const base = at('2026-11-26T18:00:00+01:00');
    const v1 = { start: at('2026-11-24T10:00:00+01:00'), end: at('2026-11-26T10:00:00+01:00') };
    const v2 = { start: at('2026-11-27T00:00:00+01:00'), end: at('2026-11-29T00:00:00+01:00') };
    expect(assignmentTimes(issuedAt, base, [v1, v2], rules).deadline).toBe(at('2026-11-30T18:00:00+01:00'));
  });
  it('alter Stand ohne baseDeadline: Grundfrist wird aus der Ausgabezeit abgeleitet (72 h auf 18:00)', () => {
    const old: Assignment = { ...open(1, t0), deadline: at('2026-11-26T18:00:00+01:00'), expiresAt: at('2026-11-29T18:00:00+01:00') };
    delete (old as Partial<Assignment>).baseDeadline;
    const v = { start: t0 + H, end: t0 + H + 7 * 24 * H };
    const r = tick(slots('2026-12-31T00:00:00+01:00', { nextNumber: 2, vacations: [v] }), [old], t0 + H, issueStub, rules);
    expect(r.assignments[0].baseDeadline).toBe(at('2026-11-26T18:00:00+01:00'));
    expect(r.assignments[0].deadline).toBe(at('2026-12-03T18:00:00+01:00'));
  });
});

describe('Migration: Stand vor dem Glücksrad', () => {
  /** Form eines gespeicherten Standes der Phase 1 (72-h-Takt) */
  const phase1 = { nextIssueAt: at('2026-11-26T10:00:00+01:00'), nextNumber: 3, vacations: [{ start: at('2026-12-20T00:00:00+01:00'), end: at('2026-12-28T00:00:00+01:00') }] };

  it('nextIssueAt entfällt, der nächste Slot ist der nächste Mo/Do 00:00 nach „jetzt“', () => {
    const m = migrateSchedule(phase1, at('2026-11-25T09:00:00+01:00'), rules);
    expect(m).toEqual({ nextSlotAt: at('2026-11-26T00:00:00+01:00'), spun: [], missed: [], vacations: phase1.vacations, nextNumber: 3 });
    expect('nextIssueAt' in m).toBe(false);
    // von Donnerstag 00:00 selbst: der nächste ist Montag
    expect(migrateSchedule(phase1, at('2026-11-26T00:00:00+01:00'), rules).nextSlotAt).toBe(at('2026-11-30T00:00:00+01:00'));
  });
  it('bestehende Aufträge behalten ihre Fristen; es wird nichts nachträglich ausgegeben', () => {
    const issued = at('2026-11-23T10:00:00+01:00');
    const old: Assignment = {
      ...open(1, issued), deadline: at('2026-11-26T18:00:00+01:00'), expiresAt: at('2026-11-29T18:00:00+01:00'),
      baseDeadline: at('2026-11-26T18:00:00+01:00'),
    };
    delete (old as Partial<Assignment>).slot;
    const now = at('2026-11-25T09:00:00+01:00');
    const s = migrateSchedule({ ...phase1, nextIssueAt: at('2026-11-20T10:00:00+01:00') }, now, rules);
    const r = tick(s, [old], now, issueStub, rules);
    expect(r.assignments).toHaveLength(1);
    expect(r.assignments[0]).toMatchObject({ deadline: old.deadline, expiresAt: old.expiresAt, issuedAt: issued, status: 'open' });
    expect(r.schedule.nextNumber).toBe(3);
  });
  it('ein Stand im neuen Format bleibt unverändert; Unbrauchbares wird zu einem leeren Takt', () => {
    const s = slots('2026-11-30T00:00:00+01:00', { spun: ['a'], missed: ['b'], nextNumber: 7 });
    expect(migrateSchedule(s, t0, rules)).toEqual(s);
    expect(migrateSchedule(undefined, t0, rules)).toMatchObject({ nextSlotAt: at('2026-11-26T00:00:00+01:00'), nextNumber: 1, vacations: [] });
  });
});

describe('rules.json: Takt prüfen', () => {
  const copy = () => JSON.parse(JSON.stringify(rulesJson)) as { schedule: Record<string, unknown> };
  it('gültige Datei', () => expect(RulesSchema.safeParse(copy()).success).toBe(true));
  it('Wochentage, Stunden und Plätze werden geprüft', () => {
    const bad = (k: string, v: unknown) => {
      const r = copy();
      r.schedule[k] = v;
      return RulesSchema.safeParse(r).success;
    };
    expect(bad('slotWeekdays', [])).toBe(false);
    expect(bad('slotWeekdays', [1, 1])).toBe(false);
    expect(bad('slotWeekdays', [1, 7])).toBe(false);
    expect(bad('slotWeekdays', [0, 3, 5])).toBe(true);
    expect(bad('slotHour', 24)).toBe(false);
    expect(bad('autoAfterHours', 0)).toBe(false);
    expect(bad('maxOpen', 0)).toBe(false);
    expect(bad('minWorkHours', -1)).toBe(false);
  });
});

describe('canAddVacation', () => {
  const now = t0;
  it('Urlaub > 14 Tage im Jahr oder rückwirkend wird abgelehnt', () => {
    expect(canAddVacation([], { start: now - H, end: now + 24 * H }, now, rules)).toEqual({ ok: false, reason: 'past' });
    const d = (iso: string) => Date.parse(iso);
    expect(canAddVacation([], { start: d('2026-12-01T00:00:00+01:00'), end: d('2026-12-16T00:00:00+01:00') }, now, rules))
      .toEqual({ ok: false, reason: 'over14days' });
    expect(canAddVacation([], { start: d('2026-12-01T00:00:00+01:00'), end: d('2026-12-15T00:00:00+01:00') }, now, rules))
      .toEqual({ ok: true });
  });
  it('summiert mit bestehendem Urlaub und lehnt Überlappung ab', () => {
    const d = (iso: string) => Date.parse(iso);
    const existing = [{ start: d('2026-12-01T00:00:00+01:00'), end: d('2026-12-08T00:00:00+01:00') }];
    expect(canAddVacation(existing, { start: d('2026-12-10T00:00:00+01:00'), end: d('2026-12-18T00:00:00+01:00') }, now, rules))
      .toEqual({ ok: false, reason: 'over14days' });
    expect(canAddVacation(existing, { start: d('2026-12-07T00:00:00+01:00'), end: d('2026-12-09T00:00:00+01:00') }, now, rules))
      .toEqual({ ok: false, reason: 'overlap' });
  });
  it('zählt lokale Kalendertage über die Zeitumstellung (14 ok, 15 zu viel)', () => {
    const before = Date.parse('2026-10-01T00:00:00+02:00');
    const d = (iso: string) => Date.parse(iso);
    expect(canAddVacation([], { start: d('2026-10-20T00:00:00+02:00'), end: d('2026-11-03T00:00:00+01:00') }, before, rules))
      .toEqual({ ok: true });
    expect(canAddVacation([], { start: d('2026-10-20T00:00:00+02:00'), end: d('2026-11-04T00:00:00+01:00') }, before, rules))
      .toEqual({ ok: false, reason: 'over14days' });
  });
  it('end <= start ist ungültig', () => {
    expect(canAddVacation([], { start: now + 24 * H, end: now + 24 * H }, now, rules)).toEqual({ ok: false, reason: 'invalid' });
    expect(canAddVacation([], { start: now + 48 * H, end: now + 24 * H }, now, rules)).toEqual({ ok: false, reason: 'invalid' });
  });
  it('zählt Tage je Kalenderjahr getrennt (Jahreswechsel)', () => {
    const d = (iso: string) => Date.parse(iso);
    const v = { start: d('2026-12-20T00:00:00+01:00'), end: d('2027-01-10T00:00:00+01:00') }; // 12 + 9 Tage
    expect(canAddVacation([], v, now, rules)).toEqual({ ok: true });
  });
});

describe('systemClock', () => {
  it('addiert den Versatz', () => {
    const c = systemClock(() => 5000);
    const before = Date.now();
    const n = c.now();
    expect(n - before).toBeGreaterThanOrEqual(5000);
    expect(n - before).toBeLessThan(6000);
  });
});
