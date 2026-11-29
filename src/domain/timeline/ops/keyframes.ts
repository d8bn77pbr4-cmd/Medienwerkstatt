import { DEFAULT_MOTION, PARAM_RANGE, isAnimated, moveKeys, removeKeys, setEase, setKey, setSection, staticValue, valueAt } from '../keyframes';
import type { AnimParam, Clip, ColorParams, Ease, Keyframe, Motion, Sequence } from '../types';
import { edit, isLocked } from './common';

const NEUTRAL_COLOR: ColorParams = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, saturation: 0 };

/** Ein Keyframe eines Parameters (Auswahl in den Effekteinstellungen). */
export type KeyRef = { param: AnimParam; t: number };

const clamp = (p: AnimParam, v: number): number => Math.min(PARAM_RANGE[p].max, Math.max(PARAM_RANGE[p].min, v));

function editable(seq: Sequence, clipId: string): Clip | null {
  const c = seq.clips.find((x) => x.id === clipId);
  return c && !isLocked(seq, c.trackId) ? c : null;
}

/** Sortiert, eindeutig (spätere gewinnen), Zeiten ganzzahlig auf 0 … duration, Werte im Bereich des Parameters. */
export function normalizeKeys(kfs: readonly Keyframe[], p: AnimParam, duration: number): Keyframe[] {
  const byT = new Map<number, Keyframe>();
  for (const k of kfs) {
    if (!Number.isFinite(k.t) || !Number.isFinite(k.v)) continue;
    const t = Math.min(Math.max(0, duration), Math.max(0, Math.round(k.t)));
    byT.set(t, { t, v: clamp(p, k.v), ease: k.ease });
  }
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

const sameKeys = (a: readonly Keyframe[] | undefined, b: readonly Keyframe[]): boolean =>
  (a?.length ?? 0) === b.length && b.every((k, i) => a![i].t === k.t && a![i].v === k.v && a![i].ease === k.ease);

/** Schreibt Keyframes und/oder statische Werte eines Clips in einem Schritt. */
function writeClip(seq: Sequence, clipId: string, fn: (c: Clip) => Partial<Clip> | null): Sequence {
  const c = editable(seq, clipId);
  if (!c) return seq;
  const patch = fn(c);
  if (!patch) return seq;
  return edit(seq, (d) => {
    const t = d.clips.find((x) => x.id === clipId)!;
    Object.assign(t, patch);
    if (t.keyframes && Object.keys(t.keyframes).length === 0) delete t.keyframes;
    if (t.motion && (Object.keys(DEFAULT_MOTION) as (keyof Motion)[]).every((k) => t.motion![k] === DEFAULT_MOTION[k])) delete t.motion;
  });
}

function withKeys(c: Clip, p: AnimParam, kfs: readonly Keyframe[] | null): Partial<Clip> | null {
  const next = kfs && kfs.length ? normalizeKeys(kfs, p, c.duration) : [];
  if (sameKeys(c.keyframes?.[p], next)) return null;
  const all = { ...c.keyframes };
  if (next.length) all[p] = next;
  else delete all[p];
  return { keyframes: all };
}

function staticPatch(c: Clip, p: AnimParam, v: number): Partial<Clip> {
  const x = clamp(p, v);
  switch (p) {
    case 'scale':
    case 'posX':
    case 'posY':
    case 'rotation':
    case 'opacity':
      return { motion: { ...DEFAULT_MOTION, ...c.motion, [p]: x } };
    case 'volume':
      // Ohne Keyframes ist der Lautstärke-Zusatz 0 dB: der feste Pegel ist `gainDb`.
      return { gainDb: Math.min(12, Math.max(-60, c.gainDb + x)) };
    default:
      return { color: { ...(c.color ?? NEUTRAL_COLOR), [p]: x } };
  }
}

/** Keyframe-Liste eines Parameters ersetzen (`null`/leer = keine Keyframes). */
export function setParamKeys(seq: Sequence, clipId: string, p: AnimParam, kfs: readonly Keyframe[] | null): Sequence {
  return writeClip(seq, clipId, (c) => withKeys(c, p, kfs));
}

/** Statischen Wert setzen (ohne Keyframes): Bewegung → `motion`, Farbe → `color`, Lautstärke-Zusatz → `gainDb`. */
export function setStaticParam(seq: Sequence, clipId: string, p: AnimParam, v: number): Sequence {
  return writeClip(seq, clipId, (c) => {
    if (staticValue(c, p) === clamp(p, v)) return null;
    return staticPatch(c, p, v);
  });
}

/** Stoppuhr ein: erster Keyframe bei Clip-Zeit `t` (geklemmt) mit dem bisherigen Wert. */
export function startAnimation(seq: Sequence, clipId: string, p: AnimParam, t: number): Sequence {
  return writeClip(seq, clipId, (c) => (isAnimated(c, p) ? null : withKeys(c, p, [{ t, v: staticValue(c, p), ease: 'linear' }])));
}

/** Stoppuhr aus: alle Keyframes des Parameters weg; der Wert bei Clip-Zeit `t` bleibt als fester Wert (wie in Premiere). */
export function stopAnimation(seq: Sequence, clipId: string, p: AnimParam, t: number): Sequence {
  return writeClip(seq, clipId, (c) => {
    if (!isAnimated(c, p)) return null;
    const v = valueAt(c.keyframes![p], t, staticValue(c, p));
    const all = { ...c.keyframes };
    delete all[p];
    const base = p === 'volume' ? { gainDb: Math.min(12, Math.max(-60, c.gainDb + v)) } : staticPatch(c, p, v);
    return { ...base, keyframes: all };
  });
}

/** Wo eine Wertänderung landet: am Abspielkopf (Clip-Zeit) oder in einem Abschnitt (beide Rand-Keyframes). */
export type ValueTarget = { t: number } | { section: [number, number] };

/**
 * Wert setzen. Mit Keyframes: Abschnitt → beide Ränder; sonst Keyframe bei `t` setzen oder aktualisieren.
 * Ohne Keyframes: statischer Wert.
 */
export function setParamValue(seq: Sequence, clipId: string, p: AnimParam, v: number, at: ValueTarget): Sequence {
  const c = editable(seq, clipId);
  if (!c) return seq;
  if (!isAnimated(c, p)) return setStaticParam(seq, clipId, p, v);
  const kfs = c.keyframes![p]!;
  if ('section' in at) return setParamKeys(seq, clipId, p, setSection(kfs, at.section[0], at.section[1], clamp(p, v)));
  return setParamKeys(seq, clipId, p, setKey(kfs, Math.min(c.duration, Math.max(0, at.t)), clamp(p, v)));
}

/** Navigator ◆: Keyframe bei `t` entfernen, falls einer da ist, sonst mit dem aktuellen Wert hinzufügen. */
export function toggleKeyAt(seq: Sequence, clipId: string, p: AnimParam, t: number): Sequence {
  const c = editable(seq, clipId);
  if (!c) return seq;
  const kfs = c.keyframes?.[p] ?? [];
  const at = Math.min(c.duration, Math.max(0, Math.round(t)));
  if (kfs.some((k) => k.t === at)) return setParamKeys(seq, clipId, p, removeKeys(kfs, [at]));
  return setParamKeys(seq, clipId, p, setKey(kfs, at, valueAt(kfs, at, staticValue(c, p))));
}

/** Gewählte Keyframes löschen (ein Schritt). Fällt der letzte weg, bleibt der Parameter statisch auf dem alten Wert. */
export function deleteKeys(seq: Sequence, clipId: string, sel: readonly KeyRef[]): Sequence {
  return writeClip(seq, clipId, (c) => {
    if (!c.keyframes || !sel.length) return null;
    const all = { ...c.keyframes };
    let base: Partial<Clip> = {};
    let changed = false;
    for (const p of new Set(sel.map((s) => s.param))) {
      const list = all[p];
      if (!list) continue;
      const rest = removeKeys(list, sel.filter((s) => s.param === p).map((s) => s.t));
      if (rest.length === list.length) continue;
      changed = true;
      if (rest.length) all[p] = rest;
      else {
        // Wie die Stoppuhr aus: der zuletzt gültige Wert bleibt.
        delete all[p];
        const v = list[0].v;
        base = { ...base, ...(p === 'volume' ? { gainDb: Math.min(12, Math.max(-60, c.gainDb + v)) } : staticPatch({ ...c, ...base }, p, v)) };
      }
    }
    return changed ? { ...base, keyframes: all } : null;
  });
}

/** Keyframes `ts` eines Parameters um `delta` Bilder verschieben (als Block, geklemmt). */
export function moveParamKeys(seq: Sequence, clipId: string, p: AnimParam, ts: readonly number[], delta: number): { seq: Sequence; delta: number } {
  const c = editable(seq, clipId);
  const kfs = c?.keyframes?.[p];
  if (!c || !kfs) return { seq, delta: 0 };
  const r = moveKeys(kfs, ts, delta, c.duration);
  if (r.delta === 0) return { seq, delta: 0 };
  return { seq: setParamKeys(seq, clipId, p, r.kfs), delta: r.delta };
}

/** Interpolation der gewählten Keyframes setzen (F9 = Ease In/Out, „Easy Ease“). */
export function setKeysEase(seq: Sequence, clipId: string, sel: readonly KeyRef[], ease: Ease): Sequence {
  return writeClip(seq, clipId, (c) => {
    if (!c.keyframes) return null;
    const all = { ...c.keyframes };
    let changed = false;
    for (const p of new Set(sel.map((s) => s.param))) {
      const list = all[p];
      if (!list) continue;
      const next = setEase(list, sel.filter((s) => s.param === p).map((s) => s.t), ease);
      if (next.some((k, i) => k !== list[i])) {
        all[p] = next;
        changed = true;
      }
    }
    return changed ? { keyframes: all } : null;
  });
}
