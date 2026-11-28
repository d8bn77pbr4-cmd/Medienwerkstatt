import type { AnimParam, Clip, ColorParams, Ease, Frames, Keyframe, Motion } from './types';

/**
 * Keyframes (Premiere „Effekteinstellungen“, After Effects): reine Funktionen ohne React.
 *
 * Zeit `t` in ganzen Bildern relativ zum Clip-Anfang (0 … duration), Listen nach `t` sortiert, `t` eindeutig.
 * Vor dem ersten Keyframe gilt sein Wert, nach dem letzten ebenso. Zwischen zwei Keyframes A → B:
 *  - `A.ease === 'hold'` (Halten): A.v bis kurz vor B, dann B.v;
 *  - sonst eine kubische Bézier-Zeitkurve mit den Griffen bei ⅓ und ⅔ der Zeit (AE „Easy Ease“, Einfluss 33⅓ %).
 *    Weil die Zeitgriffe bei ⅓ und ⅔ liegen, ist x(u) = u, und die Kurve wird zum Polynom
 *    y(u) = 3·y1·u + (3·y2 − 6·y1)·u² + (3·y1 − 3·y2 + 1)·u³ mit
 *    y1 = 0 (Geschwindigkeit 0 beim Verlassen von A: A.ease 'easeOut'/'easeInOut') sonst ⅓,
 *    y2 = 1 (Geschwindigkeit 0 beim Ankommen in B: B.ease 'easeIn'/'easeInOut') sonst ⅔.
 *    Ergebnis: linear u · nur Ease Out 2u² − u³ · nur Ease In u + u² − u³ · beides 3u² − 2u³ (smoothstep).
 * Dieselbe Formel steckt in `valueAt` (Vorschau) und `toFfmpegExpr` (Export).
 */

export const ANIM_PARAMS: readonly AnimParam[] = ['scale', 'posX', 'posY', 'rotation', 'opacity', 'volume', 'exposure', 'contrast', 'saturation'];
export const MOTION_PARAMS = ['scale', 'posX', 'posY', 'rotation', 'opacity'] as const;
export const COLOR_ANIM_PARAMS = ['exposure', 'contrast', 'saturation'] as const;
export type MotionParam = (typeof MOTION_PARAMS)[number];
export type ColorAnimParam = (typeof COLOR_ANIM_PARAMS)[number];
export const EASES: readonly Ease[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold'];

export const DEFAULT_MOTION: Readonly<Motion> = { scale: 100, posX: 0, posY: 0, rotation: 0, opacity: 100 };

/** Wertebereich je Parameter (Bedienung und Bereinigung beim Laden). */
export const PARAM_RANGE: Readonly<Record<AnimParam, { min: number; max: number }>> = {
  scale: { min: 0, max: 400 },
  posX: { min: -8000, max: 8000 },
  posY: { min: -8000, max: 8000 },
  rotation: { min: -3600, max: 3600 },
  opacity: { min: 0, max: 100 },
  volume: { min: -96, max: 24 },
  exposure: { min: -2, max: 2 },
  contrast: { min: -100, max: 100 },
  saturation: { min: -100, max: 100 },
};

const easesOut = (e: Ease): boolean => e === 'easeOut' || e === 'easeInOut';
const easesIn = (e: Ease): boolean => e === 'easeIn' || e === 'easeInOut';

/** Koeffizienten [a, b, c] von y(u) = a·u + b·u² + c·u³ für den Abschnitt A → B (ganzzahlig, siehe oben). */
export function curveCoeffs(a: Ease, b: Ease): [number, number, number] {
  const out = easesOut(a);
  const inn = easesIn(b);
  if (out && inn) return [0, 3, -2];
  if (out) return [0, 2, -1];
  if (inn) return [1, 1, -1];
  return [1, 0, 0];
}

/** Interpolierter Wert bei `t` (Bilder, darf gebrochen sein); ohne Keyframes `fallback`. Ohne Speicheranforderung. */
export function valueAt(kfs: readonly Keyframe[] | undefined, t: number, fallback: number): number {
  if (!kfs || kfs.length === 0) return fallback;
  const n = kfs.length;
  if (t <= kfs[0].t) return kfs[0].v;
  if (t >= kfs[n - 1].t) return kfs[n - 1].v;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = kfs[lo];
  const b = kfs[hi];
  if (a.ease === 'hold' || a.v === b.v) return a.v;
  const u = (t - a.t) / (b.t - a.t);
  const out = easesOut(a.ease);
  const inn = easesIn(b.ease);
  const p = out ? 0 : 1;
  const q = out && inn ? 3 : out ? 2 : inn ? 1 : 0;
  const r = out && inn ? -2 : out || inn ? -1 : 0;
  return a.v + (b.v - a.v) * u * (p + u * (q + u * r));
}

const frame = (t: number): Frames => Math.max(0, Math.round(t));

/** Keyframe bei `t` setzen oder aktualisieren (Interpolation bleibt, neu: `ease`, Standard linear). Neue Liste. */
export function setKey(kfs: readonly Keyframe[] | undefined, t: number, v: number, ease?: Ease): Keyframe[] {
  const at = frame(t);
  const list = kfs ? [...kfs] : [];
  const i = list.findIndex((k) => k.t >= at);
  if (i >= 0 && list[i].t === at) list[i] = { t: at, v, ease: ease ?? list[i].ease };
  else list.splice(i < 0 ? list.length : i, 0, { t: at, v, ease: ease ?? 'linear' });
  return list;
}

/** Keyframe bei `t` entfernen (neue Liste; unverändert, wenn keiner dort liegt). */
export function removeKey(kfs: readonly Keyframe[], t: number): Keyframe[] {
  return kfs.filter((k) => k.t !== t);
}

/** Mehrere Keyframes entfernen. */
export function removeKeys(kfs: readonly Keyframe[], ts: readonly number[]): Keyframe[] {
  const gone = new Set(ts);
  return kfs.filter((k) => !gone.has(k.t));
}

/** Index des Keyframes genau bei `t` oder −1. */
export const keyIndexAt = (kfs: readonly Keyframe[] | undefined, t: number): number => (kfs ? kfs.findIndex((k) => k.t === t) : -1);

/**
 * Keyframe von `from` nach `to` verschieben: geklemmt auf 0 … `duration` und zwischen die Nachbarn (kein Überholen,
 * kein Aufeinanderliegen). Gibt die neue Liste und die tatsächliche Zeit zurück.
 */
export function moveKey(kfs: readonly Keyframe[], from: number, to: number, duration: Frames): { kfs: Keyframe[]; t: Frames } {
  const i = keyIndexAt(kfs, from);
  if (i < 0) return { kfs: [...kfs], t: from };
  const lo = i > 0 ? kfs[i - 1].t + 1 : 0;
  const hi = i < kfs.length - 1 ? kfs[i + 1].t - 1 : Math.max(0, duration);
  const t = Math.min(hi, Math.max(lo, Math.round(to)));
  const list = [...kfs];
  list[i] = { ...list[i], t };
  return { kfs: list, t };
}

/**
 * Gruppe `ts` um `delta` Bilder verschieben, als Block: begrenzt auf 0 … `duration` und so, dass kein gewählter
 * Keyframe einen nicht gewählten erreicht oder überholt. Gibt die neue Liste und die tatsächliche Verschiebung zurück.
 */
export function moveKeys(kfs: readonly Keyframe[], ts: readonly number[], delta: number, duration: Frames): { kfs: Keyframe[]; delta: number } {
  const sel = new Set(ts);
  const moving = kfs.filter((k) => sel.has(k.t));
  if (!moving.length) return { kfs: [...kfs], delta: 0 };
  let lo = -moving[0].t;
  let hi = Math.max(0, duration) - moving[moving.length - 1].t;
  for (const m of moving) {
    for (const k of kfs) {
      if (sel.has(k.t)) continue;
      if (k.t < m.t) lo = Math.max(lo, k.t + 1 - m.t);
      else hi = Math.min(hi, k.t - 1 - m.t);
    }
  }
  const d = lo > hi ? 0 : Math.min(hi, Math.max(lo, Math.round(delta)));
  if (d === 0) return { kfs: [...kfs], delta: 0 };
  const list = kfs.map((k) => (sel.has(k.t) ? { ...k, t: k.t + d } : k)).sort((a, b) => a.t - b.t);
  return { kfs: list, delta: d };
}

/** Abschnitt um `t`: die Keyframes A, B mit A.t ≤ t < B.t, sonst `null` (vor dem ersten, ab dem letzten). */
export function sectionAt(kfs: readonly Keyframe[] | undefined, t: number): [Keyframe, Keyframe] | null {
  if (!kfs || kfs.length < 2 || t < kfs[0].t || t >= kfs[kfs.length - 1].t) return null;
  for (let i = 0; i + 1 < kfs.length; i++) if (kfs[i].t <= t && t < kfs[i + 1].t) return [kfs[i], kfs[i + 1]];
  return null;
}

/** Wert eines Abschnitts setzen: beide Randkeyframes `from` und `to` bekommen `v` (der Abschnitt ist dann konstant). */
export function setSection(kfs: readonly Keyframe[], from: number, to: number, v: number): Keyframe[] {
  return kfs.map((k) => (k.t === from || k.t === to ? { ...k, v } : k));
}

/** Interpolation der Keyframes `ts` setzen. */
export function setEase(kfs: readonly Keyframe[], ts: readonly number[], ease: Ease): Keyframe[] {
  const sel = new Set(ts);
  return kfs.map((k) => (sel.has(k.t) && k.ease !== ease ? { ...k, ease } : k));
}

/**
 * Ausschnitt [from, to] (alte Clip-Zeit) als neue Liste mit `from` → 0. Liegen Keyframes außerhalb, kommt an den Rand
 * ein Keyframe mit dem dort interpolierten Wert (die sichtbare Animation bleibt so, wie sie war). `from` < 0 verlängert
 * den Kopf (alles rückt nach hinten). Leere Eingabe bleibt leer.
 */
export function cropKeys(kfs: readonly Keyframe[], from: number, to: number): Keyframe[] {
  if (!kfs.length) return [];
  const out: Keyframe[] = [];
  const before = kfs.some((k) => k.t < from);
  const after = kfs.some((k) => k.t > to);
  if (before && keyIndexAt(kfs, from) < 0) {
    let prev = kfs[0];
    for (const k of kfs) if (k.t < from) prev = k;
    out.push({ t: from, v: valueAt(kfs, from, prev.v), ease: prev.ease === 'hold' ? 'hold' : 'linear' });
  }
  for (const k of kfs) if (k.t >= from && k.t <= to) out.push(k);
  if (after && keyIndexAt(kfs, to) < 0 && to >= from) out.push({ t: to, v: valueAt(kfs, to, kfs[0].v), ease: 'linear' });
  return out.map((k) => (from === 0 ? k : { ...k, t: k.t - from }));
}

/** `cropKeys` für alle Parameter eines Clips (leere Listen fallen weg; ohne Keyframes `undefined`). */
export function cropKeyframes(kf: Clip['keyframes'], from: number, to: number): Clip['keyframes'] {
  if (!kf) return undefined;
  const out: NonNullable<Clip['keyframes']> = {};
  let any = false;
  for (const p of ANIM_PARAMS) {
    const list = kf[p];
    if (!list?.length) continue;
    const c = cropKeys(list, from, to);
    if (c.length) {
      out[p] = c;
      any = true;
    }
  }
  return any ? out : undefined;
}

/** Bildrate ändern: Zeiten mal `k`, gerundet; fallen zwei auf dasselbe Bild, gilt der spätere. */
export function rescaleKeyframes(kf: Clip['keyframes'], k: number, duration: Frames): Clip['keyframes'] {
  if (!kf) return undefined;
  const out: NonNullable<Clip['keyframes']> = {};
  for (const p of ANIM_PARAMS) {
    const list = kf[p];
    if (!list?.length) continue;
    const byT = new Map<number, Keyframe>();
    for (const x of list) {
      const t = Math.min(Math.max(0, duration), Math.max(0, Math.round(x.t * k)));
      byT.set(t, { ...x, t });
    }
    out[p] = [...byT.values()].sort((a, b) => a.t - b.t);
  }
  return out;
}

// ---------------------------------------------------------------- Clip-Werte

/** `true`, wenn der Parameter Keyframes hat (Stoppuhr an). */
export const isAnimated = (c: Pick<Clip, 'keyframes'>, p: AnimParam): boolean => (c.keyframes?.[p]?.length ?? 0) > 0;

/** Statischer Wert (ohne Keyframes): Bewegung aus `motion`, Farbe aus `color`, Lautstärke-Zusatz 0 dB. */
export function staticValue(c: Pick<Clip, 'motion' | 'color'>, p: AnimParam): number {
  switch (p) {
    case 'scale':
    case 'posX':
    case 'posY':
    case 'rotation':
    case 'opacity':
      return c.motion?.[p] ?? DEFAULT_MOTION[p];
    case 'volume':
      return 0;
    default:
      return c.color?.[p] ?? 0;
  }
}

/** Wert des Parameters bei Clip-Zeit `t` (Bilder). */
export const paramAt = (c: Pick<Clip, 'motion' | 'color' | 'keyframes'>, p: AnimParam, t: number): number => valueAt(c.keyframes?.[p], t, staticValue(c, p));

/** Hat der Clip Bewegung oder Deckkraft, die vom Standard abweicht (statisch oder animiert)? */
export function hasGeometry(c: Pick<Clip, 'motion' | 'keyframes'>): boolean {
  for (const p of MOTION_PARAMS) {
    if (isAnimated(c, p)) return true;
    if ((c.motion?.[p] ?? DEFAULT_MOTION[p]) !== DEFAULT_MOTION[p]) return true;
  }
  return false;
}

/** Ist Belichtung, Kontrast oder Sättigung animiert? */
export const hasColorAnimation = (c: Pick<Clip, 'keyframes'>): boolean => COLOR_ANIM_PARAMS.some((p) => isAnimated(c, p));

/**
 * Farbkorrektur für die statische LUT: animierte Parameter stehen dort neutral (0), ihr Wert kommt pro Bild dazu.
 * Ohne animierte Farbe ist es genau `c.color` (gleiches Objekt).
 */
export function lutColorOf(c: Pick<Clip, 'color' | 'keyframes'>): ColorParams | null {
  if (!c.color || !hasColorAnimation(c)) return c.color;
  const out = { ...c.color };
  for (const p of COLOR_ANIM_PARAMS) if (isAnimated(c, p)) out[p] = 0;
  return out;
}

/** Alle Keyframe-Zeiten eines Clips (aufsteigend, eindeutig), z. B. für die Rauten in der Timeline. */
export function keyTimes(c: Pick<Clip, 'keyframes'>): Frames[] {
  if (!c.keyframes) return [];
  const s = new Set<number>();
  for (const p of ANIM_PARAMS) for (const k of c.keyframes[p] ?? []) s.add(k.t);
  return [...s].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- ffmpeg-Ausdruck

/** Zahl für ffmpeg: höchstens 6 Nachkommastellen, ohne Exponent und ohne `-0`. */
export const ffNum = (x: number): string => {
  const r = Math.round(x * 1e6) / 1e6;
  return String(r === 0 ? 0 : r);
};
/** Negative Zahlen in Klammern (eindeutig hinter Operatoren). */
const lit = (x: number): string => (x < 0 ? `(${ffNum(x)})` : ffNum(x));

export type ExprTime = {
  /** Zeitvariable des Filters (Sekunden): `t` (scale, rotate, overlay, volume …) oder `T` (geq). */
  tVar?: string;
  /** Wo der Clip auf dieser Zeitachse beginnt, in Bildern (Clip-Zeit = tVar · fps − start). */
  start?: number;
  /** Auf ganze Bilder runden (Bild-Filter: gleiche Bilder wie die Vorschau). Ton: aus, dann stetig. */
  snap?: boolean;
};

/**
 * Stückweiser ffmpeg-Ausdruck für `valueAt(kfs, Clip-Zeit, fallback) · unit`, als `if(lt(…),…)`-Kette.
 * Clip-Zeit in Bildern: `floor(tVar·fps + 0,5) − start` (snap) bzw. `tVar·fps − start`.
 * Enthält nur Zahlen, `tVar`, + − * /, `if`, `lt`, `floor` – keine Doppelpunkte und Anführungszeichen, wohl aber Kommas
 * (in einer Filteroption also in '…' setzen).
 */
export function toFfmpegExpr(kfs: readonly Keyframe[] | undefined, fps: number, fallback: number, unit = 1, time: ExprTime = {}): string {
  if (!kfs || kfs.length === 0) return lit(fallback * unit);
  const tv = time.tVar ?? 't';
  const start = time.start ?? 0;
  const x = time.snap ? `floor(${tv}*${ffNum(fps)}+0.5)` : `${tv}*${ffNum(fps)}`;
  const L = start === 0 ? `(${x})` : `(${x}-${lit(start)})`;
  const n = kfs.length;
  let e = lit(kfs[n - 1].v * unit);
  for (let i = n - 2; i >= 0; i--) {
    const a = kfs[i];
    const b = kfs[i + 1];
    let seg: string;
    if (a.ease === 'hold' || a.v === b.v) seg = lit(a.v * unit);
    else {
      const [p, q, r] = curveCoeffs(a.ease, b.ease);
      const U = `((${L}-${a.t})/${b.t - a.t})`;
      const dv = lit((b.v - a.v) * unit);
      const poly = q === 0 && r === 0 ? U : `${U}*(${p}+${U}*(${q}+${U}*${lit(r)}))`;
      seg = `(${lit(a.v * unit)}+${dv}*${poly})`;
    }
    e = `if(lt(${L},${b.t}),${seg},${e})`;
  }
  return `if(lt(${L},${kfs[0].t}),${lit(kfs[0].v * unit)},${e})`;
}
