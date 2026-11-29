import { loadRules, type Rules } from '../chef/rules';
import type { Assignment } from './types';

export { systemClock } from '../time';
export type { Clock } from '../time';

export const H = 3_600_000;
/** Alte Stände ohne `baseDeadline`: Grundfrist wie im 72-h-Takt der Phase 1 (nur noch zum Ableiten gebraucht). */
const LEGACY_INTERVAL_HOURS = 72;
/** Ältere Slots als so viele Tage werden beim Aufholen übergangen, ohne sie einzeln zu prüfen. */
const CATCH_UP_DAYS = 90;
/** So viele erledigte Slot-Kennungen bleiben im Stand (Schutz vor doppelter Ausgabe, kein Verlauf). */
const KEEP_SLOT_IDS = 120;

export interface Vacation { start: number; end: number }

/**
 * Takt des Glücksrads (Phase 2).
 * - `nextSlotAt`: Beginn des ältesten Slots, über den noch nicht entschieden ist (sonst des nächsten kommenden Slots);
 * - `spun`: Slots, aus denen ein Auftrag wurde (selbst gedreht oder automatisch), dazu `start` für den Startauftrag;
 * - `missed`: übergangene Slots („verpasst“, ohne Abzug);
 * - `starterAt`: nur frisch installiert: Zeitpunkt des Startauftrags, der noch auszugeben ist.
 */
export interface ScheduleState {
  nextSlotAt: number;
  spun: string[];
  missed: string[];
  vacations: Vacation[];
  nextNumber: number;
  starterAt?: number;
}

export type ScheduleEvent =
  | { kind: 'issued' | 'expired'; assignmentId: string; reason?: 'deadline' | 'limit' }
  | { kind: 'missed'; slotId: string };

/** Angaben, mit denen `tick` und `spin` die Ausgabe beim Erzeuger des Auftrags anfragen. */
export interface IssueMeta { slotId: string; auto: boolean; starter?: boolean }
export type IssueFn = (number: number, issuedAt: number, meta: IssueMeta) => Assignment;

/** 18:00 Ortszeit am selben Tag, wenn ts <= 18:00, sonst am Folgetag. */
export function roundUpTo18(ts: number, hour = 18): number {
  const d = new Date(ts);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0, 0, 0).getTime();
  if (ts <= today) return today;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, hour, 0, 0, 0).getTime();
}

/** ts + ms, aber Wanduhrzeit über Zeitumstellungen erhalten (18:00 bleibt 18:00). */
function addWallClock(ts: number, ms: number): number {
  const r = ts + ms;
  return r + (new Date(r).getTimezoneOffset() - new Date(ts).getTimezoneOffset()) * 60_000;
}

function overlapWithVacations(from: number, to: number, vs: Vacation[]): number {
  let sum = 0;
  for (const v of vs) sum += Math.max(0, Math.min(to, v.end) - Math.max(from, v.start));
  return sum;
}

/**
 * Während eines Urlaubs steht die Uhr (Spec §8.1): `raw` wird um die Urlaubszeit in [from, Ergebnis) verlängert und auf
 * 18:00 gerundet. Läuft die Verlängerung in einen weiteren Urlaub, wächst sie weiter, bis sich nichts mehr ändert.
 */
function extendByVacations(from: number, raw: number, vs: Vacation[], hour: number): number {
  let end = roundUpTo18(raw, hour);
  for (let i = 0; i <= vs.length + 1; i++) {
    const next = roundUpTo18(raw + overlapWithVacations(from, end, vs), hour);
    if (next === end) break;
    end = next;
  }
  return end;
}

/** Grundfrist alter Aufträge ohne `baseDeadline`: 18:00 nach 72 Stunden (wie vor dem Glücksrad). */
export function baseDeadlineFor(issuedAt: number, rules: Rules): number {
  return roundUpTo18(issuedAt + LEGACY_INTERVAL_HOURS * H, rules.schedule.deadlineHour);
}

/** Frist und Verfall aus Ausgabezeit, Grundfrist und allen Urlauben – immer frisch aus dem Ursprung, daher idempotent. */
export function assignmentTimes(
  issuedAt: number,
  baseDeadline: number,
  vacations: Vacation[],
  rules: Rules,
): { deadline: number; expiresAt: number } {
  const hour = rules.schedule.deadlineHour;
  const deadline = extendByVacations(issuedAt, baseDeadline, vacations, hour);
  const rawExpiry = addWallClock(deadline, rules.schedule.lateWindowHours * H);
  const expiresAt = extendByVacations(deadline, rawExpiry, vacations, hour);
  return { deadline, expiresAt };
}

// ---------------------------------------------------------------------------------------------------------------------
// Slots

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Kennung eines Slots: das Datum seines Beginns (Ortszeit), z. B. `2026-11-23`. */
export function slotIdOf(start: number): string {
  const d = new Date(start);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Beginn des ersten Slots, der streng nach `after` liegt (Ortszeit, `slotWeekdays` um `slotHour`). */
export function nextSlotStart(after: number, rules: Rules): number {
  const d0 = new Date(after);
  for (let i = 0; i <= 7; i++) {
    const day = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i);
    if (!rules.schedule.slotWeekdays.includes(day.getDay())) continue;
    const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), rules.schedule.slotHour).getTime();
    if (t > after) return t;
  }
  throw new Error('nextSlotStart: kein Slot-Wochentag');
}

/**
 * Grundfrist eines Slots: Beginn des nächsten Slot-Tages um `deadlineHour` (Mo-Slot → Do 18:00, Do-Slot → Mo 18:00),
 * mindestens aber `minWorkHours` nach der Ausgabe (gilt für Slots, die erst spät ausgegeben werden).
 */
export function slotDeadline(slotStart: number, issuedAt: number, rules: Rules): number {
  const next = new Date(nextSlotStart(slotStart, rules));
  const end = new Date(next.getFullYear(), next.getMonth(), next.getDate(), rules.schedule.deadlineHour).getTime();
  const minimum = roundUpTo18(addWallClock(issuedAt, rules.schedule.minWorkHours * H), rules.schedule.deadlineHour);
  return Math.max(end, minimum);
}

/** Zeiten, in denen ein Auftrag einen der offenen Plätze belegt: von der Ausgabe bis zur Abgabe oder zum Verfall. */
function occupancy(list: Assignment[], now: number): { from: number; to: number }[] {
  return list.map(a => {
    if (a.status === 'open') return { from: a.issuedAt, to: a.expiresAt };
    if (a.status === 'expired') return { from: a.issuedAt, to: Math.min(a.expiresAt, now) };
    const firsts = a.submissions.filter(x => !x.isCorrection).map(x => x.at);
    return { from: a.issuedAt, to: firsts.length > 0 ? Math.min(...firsts) : a.issuedAt };
  });
}

/** Frühester Zeitpunkt ab `from`, an dem weniger als `maxOpen` Plätze belegt sind (`Infinity`, wenn keiner frei wird). */
function firstFreeAt(from: number, occ: { from: number; to: number }[], maxOpen: number): number {
  const busy = (t: number) => occ.filter(o => o.from <= t && t < o.to).length;
  if (busy(from) < maxOpen) return from;
  for (const e of occ.map(o => o.to).filter(x => x > from).sort((a, b) => a - b)) if (busy(e) < maxOpen) return e;
  return Infinity;
}

const vacationAt = (t: number, vs: Vacation[]) => vs.find(v => t >= v.start && t < v.end);

export type SlotPhase = 'waiting' | 'spinnable' | 'auto';
export interface DueSlot {
  id: string;
  /** Beginn des Slots (Mo/Do 00:00). */
  start: number;
  /** Ab hier läuft die Dreh-Zeit: der Slot-Beginn, später bei vollen Plätzen oder Urlaub. */
  effectiveStart: number;
  /** Ab hier gibt die App den Auftrag von selbst aus (24 h nach `effectiveStart`, nicht im Urlaub). */
  autoAt: number;
  /** `waiting`: noch nicht drehbar; `spinnable`: du darfst drehen; `auto`: die Zeit ist um, die App gibt aus. */
  phase: SlotPhase;
  /** Warum `waiting`: zwei Aufträge offen („Erst abgeben“) oder Urlaub. */
  blockedBy?: 'full' | 'vacation';
}

function placeSlot(start: number, list: Assignment[], vacations: Vacation[], now: number, rules: Rules): DueSlot {
  const occ = occupancy(list, now);
  const span = rules.schedule.autoAfterHours * H;
  let t = start;
  let why: 'full' | 'vacation' | undefined;
  for (let i = 0; i < 200; i++) {
    // Im Urlaub läuft nichts: der Slot beginnt erst nach dem Urlaub.
    const inside = vacationAt(t, vacations);
    if (inside) {
      t = inside.end;
      why = 'vacation';
      continue;
    }
    // Zwei Aufträge offen: der Slot wartet, bis ein Platz frei ist.
    const f = firstFreeAt(t, occ, rules.schedule.maxOpen);
    if (f !== t && f !== Infinity) {
      t = f;
      why = 'full';
      continue;
    }
    // Ein Urlaub, der schon begonnen hat und in die Dreh-Zeit fällt, startet die 24 Stunden danach neu.
    const during = vacations.find(v => v.start <= now && v.start >= t && v.start < addWallClock(t, span));
    if (during) {
      t = during.end;
      why = 'vacation';
      continue;
    }
    break;
  }
  const autoAt = addWallClock(t, span);
  const phase: SlotPhase = now < t ? 'waiting' : now < autoAt ? 'spinnable' : 'auto';
  return { id: slotIdOf(start), start, effectiveStart: t, autoAt, phase, ...(phase === 'waiting' && why ? { blockedBy: why } : {}) };
}

/**
 * Slots, über die noch zu entscheiden ist (Beginn <= now, noch kein Auftrag, nicht im Urlaub gestartet).
 * - `slots`: die gültigen, mit Phase; ältere Slots erscheinen nur, wenn ihre Zeit um ist und kein jüngerer Slot ebenfalls
 *   abgelaufen ist (dann gibt die App höchstens den jüngsten aus);
 * - `missed`: die übrigen älteren Slots – sie werden übersprungen und als „verpasst“ vermerkt (kein Abzug).
 */
export function slotsDue(s: ScheduleState, assignments: Assignment[], now: number, rules: Rules): { slots: DueSlot[]; missed: DueSlot[] } {
  const horizon = now - CATCH_UP_DAYS * 24 * H;
  const done = new Set([...s.spun, ...s.missed]);
  const pending: number[] = [];
  for (let t = nextSlotStart(Math.max(s.nextSlotAt, horizon) - 1, rules); t <= now; t = nextSlotStart(t, rules)) {
    if (done.has(slotIdOf(t)) || vacationAt(t, s.vacations)) continue;
    pending.push(t);
  }
  const placed = pending.map(t => placeSlot(t, assignments, s.vacations, now, rules));
  const slots: DueSlot[] = [];
  const missed: DueSlot[] = [];
  placed.forEach((p, i) => {
    const newerAuto = placed.slice(i + 1).some(q => q.phase === 'auto');
    const newer = i < placed.length - 1;
    // Ein älterer Slot bleibt nur, wenn er ausgegeben wird (Zeit um, kein jüngerer ist ebenfalls um); sonst „verpasst“.
    if (newer && !(p.phase === 'auto' && !newerAuto)) missed.push(p);
    else slots.push(p);
  });
  return { slots, missed };
}

/** Offene Aufträge neu terminieren: ein später eingetragener (oder entfernter) Urlaub verschiebt laufende Fristen. */
function reschedule(assignments: Assignment[], vacations: Vacation[], rules: Rules): { list: Assignment[]; changed: boolean } {
  let changed = false;
  const list = assignments.map(a => {
    if (a.status !== 'open') return { ...a };
    const baseDeadline = a.baseDeadline ?? baseDeadlineFor(a.issuedAt, rules);
    const t = assignmentTimes(a.issuedAt, baseDeadline, vacations, rules);
    if (t.deadline !== a.deadline || t.expiresAt !== a.expiresAt || baseDeadline !== a.baseDeadline) changed = true;
    return { ...a, baseDeadline, ...t };
  });
  return { list, changed };
}

const keepLast = (ids: string[]) => (ids.length > KEEP_SLOT_IDS ? ids.slice(ids.length - KEEP_SLOT_IDS) : ids);

export function tick(
  s: ScheduleState,
  assignments: Assignment[],
  now: number,
  issue: IssueFn,
  rules: Rules,
): { schedule: ScheduleState; assignments: Assignment[]; events: ScheduleEvent[]; changed: boolean } {
  const re = reschedule(assignments, s.vacations, rules);
  const list = re.list;
  let changed = re.changed;
  const events: ScheduleEvent[] = [];
  let nextNumber = s.nextNumber;
  let starterAt = s.starterAt;
  const spun = [...s.spun];
  const missed = [...s.missed];

  const sweep = (at: number) => {
    for (const a of list) {
      if (a.status === 'open' && at >= a.expiresAt) {
        a.status = 'expired';
        a.expiredReason = 'deadline';
        events.push({ kind: 'expired', assignmentId: a.id, reason: 'deadline' });
      }
    }
  };
  const add = (a: Assignment, issuedAt: number, baseDeadline: number) => {
    list.push({ ...a, baseDeadline, ...assignmentTimes(issuedAt, baseDeadline, s.vacations, rules), status: 'open' });
    events.push({ kind: 'issued', assignmentId: a.id });
    nextNumber += 1;
  };

  // Startauftrag beim ersten Start: sofort, mit 72 h Frist (Probetag), außerhalb der Slots.
  if (starterAt !== undefined && starterAt <= now) {
    sweep(starterAt);
    const a = issue(nextNumber, starterAt, { slotId: 'start', auto: false, starter: true });
    add(a, starterAt, roundUpTo18(addWallClock(starterAt, rules.schedule.starterHours * H), rules.schedule.deadlineHour));
    spun.push('start');
    starterAt = undefined;
  }

  // Slots: überholte als „verpasst“ vermerken, den jüngsten abgelaufenen Slot ausgeben, solange sich etwas ändert.
  const view = (): ScheduleState => ({ ...s, spun, missed, nextNumber });
  for (let guard = 0; guard < 1000; guard++) {
    const due = slotsDue(view(), list, now, rules);
    if (due.missed.length > 0) {
      for (const m of due.missed) {
        missed.push(m.id);
        events.push({ kind: 'missed', slotId: m.id });
      }
      continue;
    }
    const auto = due.slots.find(x => x.phase === 'auto');
    if (!auto) break;
    sweep(auto.autoAt);
    const a = issue(nextNumber, auto.autoAt, { slotId: auto.id, auto: true });
    add(a, auto.autoAt, slotDeadline(auto.start, Math.max(auto.autoAt, now), rules));
    spun.push(auto.id);
  }
  sweep(now);

  const rest = slotsDue(view(), list, now, rules).slots;
  const nextSlotAt = rest.length > 0 ? rest[0].start : nextSlotStart(now, rules);
  const out: ScheduleState = {
    nextSlotAt,
    spun: keepLast(spun),
    missed: keepLast(missed),
    vacations: s.vacations,
    nextNumber,
    ...(starterAt !== undefined ? { starterAt } : {}),
  };
  if (events.length > 0 || nextSlotAt !== s.nextSlotAt || nextNumber !== s.nextNumber || starterAt !== s.starterAt) changed = true;
  return { schedule: changed ? out : s, assignments: list, events, changed };
}

/**
 * Der Nutzer dreht das Rad für `slotId`: nur solange der Slot „drehbar“ ist (Phase `spinnable`). Das Ergebnis gibt
 * `issue` vor (deterministisch aus dem Slot); Ausgabe ist jetzt, die Frist kommt vom Slot.
 */
export function spin(
  s: ScheduleState,
  assignments: Assignment[],
  now: number,
  slotId: string,
  issue: IssueFn,
  rules: Rules,
): { ok: true; schedule: ScheduleState; assignments: Assignment[]; assignment: Assignment } | { ok: false; reason: 'not-spinnable' } {
  const due = slotsDue(s, assignments, now, rules).slots.find(x => x.id === slotId);
  if (!due || due.phase !== 'spinnable') return { ok: false, reason: 'not-spinnable' };
  const a = issue(s.nextNumber, now, { slotId, auto: false });
  const baseDeadline = slotDeadline(due.start, now, rules);
  const placed: Assignment = { ...a, baseDeadline, ...assignmentTimes(now, baseDeadline, s.vacations, rules), status: 'open' };
  const base: ScheduleState = { ...s, spun: [...s.spun, slotId], nextNumber: s.nextNumber + 1 };
  const r = tick(base, [...assignments, placed], now, issue, rules);
  return { ok: true, schedule: r.schedule, assignments: r.assignments, assignment: r.assignments.find(x => x.id === placed.id) ?? placed };
}

/**
 * Älteren Stand (Phase 1: `nextIssueAt`, 72-h-Takt) in den Slot-Takt übernehmen. Bestehende Aufträge bleiben mit ihren
 * Fristen unberührt; `nextIssueAt` entfällt, der nächste Slot ist der nächste Mo/Do 00:00 nach `now`.
 */
export function migrateSchedule(raw: unknown, now: number, rules: Rules): ScheduleState {
  const r = (raw ?? {}) as Record<string, unknown>;
  const vacations = Array.isArray(r.vacations)
    ? (r.vacations as unknown[]).flatMap(v => {
        const o = v as { start?: unknown; end?: unknown } | null;
        return o && typeof o.start === 'number' && typeof o.end === 'number' ? [{ start: o.start, end: o.end }] : [];
      })
    : [];
  const nextNumber = typeof r.nextNumber === 'number' && r.nextNumber >= 1 ? r.nextNumber : 1;
  const ids = (x: unknown) => (Array.isArray(x) ? (x as unknown[]).filter((y): y is string => typeof y === 'string') : []);
  if (typeof r.nextSlotAt === 'number') {
    return {
      nextSlotAt: r.nextSlotAt,
      spun: ids(r.spun),
      missed: ids(r.missed),
      vacations,
      nextNumber,
      ...(typeof r.starterAt === 'number' ? { starterAt: r.starterAt } : {}),
    };
  }
  return { nextSlotAt: nextSlotStart(now, rules), spun: [], missed: [], vacations, nextNumber };
}

/** Lokale Kalendertage, die [start, end) berührt, je Jahr (jedes Datum einmal). */
function daysInYears(v: Vacation): Map<number, number> {
  const out = new Map<number, number>();
  const first = new Date(v.start);
  for (let d = new Date(first.getFullYear(), first.getMonth(), first.getDate()); d.getTime() < v.end; ) {
    out.set(d.getFullYear(), (out.get(d.getFullYear()) ?? 0) + 1);
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return out;
}

export function canAddVacation(
  vs: Vacation[],
  v: Vacation,
  now: number,
  rules: Rules = loadRules(),
): { ok: true } | { ok: false; reason: 'past' | 'over14days' | 'overlap' | 'invalid' } {
  if (v.end <= v.start) return { ok: false, reason: 'invalid' };
  if (v.start < now) return { ok: false, reason: 'past' };
  if (vs.some(o => v.start < o.end && o.start < v.end)) return { ok: false, reason: 'overlap' };
  const totals = new Map<number, number>();
  for (const x of [...vs, v]) for (const [y, d] of daysInYears(x)) totals.set(y, (totals.get(y) ?? 0) + d);
  for (const d of totals.values()) if (d > rules.schedule.vacationDaysPerYear) return { ok: false, reason: 'over14days' };
  return { ok: true };
}
