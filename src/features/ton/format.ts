/** „1:05,3“ (Minuten:Sekunden,Zehntel) bzw. mit `fine` auf Hundertstel. */
export function fmtTime(t: number, fine = false): string {
  const v = Math.max(0, t);
  const m = Math.floor(v / 60);
  const s = v - m * 60;
  const str = s.toFixed(fine ? 2 : 1).replace('.', ',');
  return `${m}:${s < 10 ? '0' : ''}${str}`;
}

/** Dauer für die Analyse: „0:02,0 min“. */
export const fmtDuration = (t: number): string => `${fmtTime(t)} min`;
