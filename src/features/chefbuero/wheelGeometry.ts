import { rng } from '../../domain/rng';
import { FIELD_IDS } from '../../domain/assignments/fields';
import type { WorldId } from '../../domain/assignments/types';

/** Winkel eines Segments in Grad; Segment 0 beginnt oben und die Folge läuft im Uhrzeigersinn. */
export const SEGMENT_DEG = 360 / FIELD_IDS.length;

/** Dauer der Drehung in Millisekunden (3–5 s, bremsend). */
export const SPIN_MS = 4200;

/** Ganze Umdrehungen vor dem Auslaufen. */
const FULL_TURNS = 5;

/**
 * Drehwinkel des Rades (Grad, wächst nur), bei dem `field` unter dem Zeiger oben liegt. Die Lage im Segment
 * ist aus dem Slot abgeleitet (±30 % der Segmentbreite um die Mitte), also bei jedem Öffnen gleich, aber nicht
 * immer genau in der Mitte. Das Rad dreht von `current` aus mindestens fünf volle Runden weiter.
 */
export function targetRotation(current: number, field: WorldId, slotId: string): number {
  const index = FIELD_IDS.indexOf(field);
  if (index < 0) throw new Error(`unbekanntes Feld ${field}`);
  const jitter = (rng(`${slotId}#drehung`)() - 0.5) * SEGMENT_DEG * 0.6;
  const base = -((index + 0.5) * SEGMENT_DEG + jitter);
  const turns = Math.ceil((current + FULL_TURNS * 360 - base) / 360);
  return base + turns * 360;
}

/** Welches Feld liegt bei diesem Drehwinkel unter dem Zeiger? (Gegenprobe zu `targetRotation`.) */
export function fieldAtPointer(rotation: number): WorldId {
  const angle = (((-rotation % 360) + 360) % 360);
  return FIELD_IDS[Math.floor(angle / SEGMENT_DEG) % FIELD_IDS.length];
}

/** Punkt auf dem Kreis um (cx, cy); Winkel in Grad ab oben im Uhrzeigersinn. */
export function polar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

/** Pfad eines Kreisausschnitts von `from` bis `to` Grad (innerer Radius `r0`, äußerer `r1`). */
export function sectorPath(cx: number, cy: number, r0: number, r1: number, from: number, to: number): string {
  const a = polar(cx, cy, r1, from);
  const b = polar(cx, cy, r1, to);
  const c = polar(cx, cy, r0, to);
  const d = polar(cx, cy, r0, from);
  const f = (n: number) => n.toFixed(2);
  return `M ${f(a.x)} ${f(a.y)} A ${r1} ${r1} 0 0 1 ${f(b.x)} ${f(b.y)} L ${f(c.x)} ${f(c.y)} A ${r0} ${r0} 0 0 0 ${f(d.x)} ${f(d.y)} Z`;
}
