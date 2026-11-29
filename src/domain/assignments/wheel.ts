import { loadRules, type Rules } from '../chef/rules';
import { drawField, loadCatalogs, type Catalogs } from './generator';
import { nextSlotStart, slotsDue, type ScheduleState } from './schedule';
import type { Assignment, WorldId } from './types';

/** Was das Glücksrad im Chefbüro gerade zeigt (reine Ableitung aus Stand und Uhrzeit). */
export type WheelStatus =
  /** Ein automatisch ausgegebener Auftrag, dessen Dreh-Animation noch nicht gezeigt wurde. */
  | { kind: 'reveal'; assignment: Assignment }
  /** Du darfst drehen; das Feld steht schon fest (das Rad landet darauf). */
  | { kind: 'ready'; slotId: string; field: WorldId; start: number; spinUntil: number }
  /** Ein Slot ist da, aber zwei Aufträge sind offen („Erst abgeben“), oder du bist im Urlaub. */
  | { kind: 'blocked'; slotId: string; reason: 'full' | 'vacation' }
  /** Die 24 Stunden sind um; die nächste Prüfung (`tickNow`) gibt den Auftrag aus. */
  | { kind: 'due-auto'; slotId: string }
  /** Nichts zu drehen: der nächste Slot beginnt `nextAt`; `last` ist der zuletzt gedrehte Auftrag. */
  | { kind: 'idle'; nextAt: number; last: Assignment | null };

type WheelInput = { installId: string; assignments: Assignment[]; schedule: ScheduleState };

export function wheelStatus(s: WheelInput, now: number, rules: Rules = loadRules(), catalogs: Catalogs = loadCatalogs()): WheelStatus {
  const unseen = s.assignments.filter(a => a.slot?.auto === true && a.slot.revealed === false).sort((a, b) => b.number - a.number)[0];
  if (unseen) return { kind: 'reveal', assignment: unseen };
  const due = slotsDue(s.schedule, s.assignments, now, rules).slots;
  const spinnable = due.find(d => d.phase === 'spinnable');
  if (spinnable) {
    // dieselbe Ziehung wie bei der Ausgabe (gleiche Nummer, gleicher Verlauf): das Rad kann nicht neu gewürfelt werden
    const field = drawField(s.installId, spinnable.id, s.schedule.nextNumber, rules, catalogs, s.assignments);
    return { kind: 'ready', slotId: spinnable.id, field, start: spinnable.effectiveStart, spinUntil: spinnable.autoAt };
  }
  const auto = due.find(d => d.phase === 'auto');
  if (auto) return { kind: 'due-auto', slotId: auto.id };
  const waiting = due.find(d => d.phase === 'waiting');
  if (waiting) return { kind: 'blocked', slotId: waiting.id, reason: waiting.blockedBy ?? 'full' };
  let nextAt = nextSlotStart(now, rules);
  // Slots, die im Urlaub beginnen, entfallen
  for (let i = 0; i < 50 && s.schedule.vacations.some(v => nextAt >= v.start && nextAt < v.end); i++) nextAt = nextSlotStart(nextAt, rules);
  const last = s.assignments.filter(a => a.slot && a.slot.id !== 'start').sort((a, b) => b.number - a.number)[0] ?? null;
  return { kind: 'idle', nextAt, last };
}
