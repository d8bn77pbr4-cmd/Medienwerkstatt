import { removeKeys, setEase, setKey, valueAt } from '../timeline/keyframes';
import type { Ease, Keyframe } from '../timeline/types';
import { MOTION_PROPS, PROP_RANGE, type MotionLayer, type MotionProp } from './types';

/** Wert einer Eigenschaft zur Zeit `t` (Bilder, darf gebrochen sein): Keyframe-Kurve oder statischer Wert. */
export const propAt = (l: MotionLayer, p: MotionProp, t: number): number => valueAt(l.keyframes[p], t, l.props[p]);

export type LayerState = Record<MotionProp, number>;
export function stateAt(l: MotionLayer, t: number): LayerState {
  const out = {} as LayerState;
  for (const p of MOTION_PROPS) out[p] = propAt(l, p, t);
  return out;
}

/** Ebene sichtbar und im Zeitbereich? */
export const activeAt = (l: MotionLayer, t: number): boolean => l.visible && t >= l.inFrame && t < l.outFrame;

/** Eigenschaften, die für die Ebene gelten (`chars` nur bei Text). */
export const propsOf = (l: MotionLayer): MotionProp[] => MOTION_PROPS.filter((p) => p !== 'chars' || l.kind === 'text');
export const isAnimated = (l: MotionLayer, p: MotionProp): boolean => (l.keyframes[p]?.length ?? 0) > 0;
export const animatedProps = (l: MotionLayer): MotionProp[] => propsOf(l).filter((p) => isAnimated(l, p));

const clamp = (p: MotionProp, v: number) => Math.min(PROP_RANGE[p].max, Math.max(PROP_RANGE[p].min, v));

/** Wert setzen: mit Keyframes entsteht oder ändert sich der Keyframe bei `t`, sonst der statische Wert. */
export function setPropAt(l: MotionLayer, p: MotionProp, v: number, t: number): MotionLayer {
  const value = clamp(p, v);
  if (isAnimated(l, p)) return { ...l, keyframes: { ...l.keyframes, [p]: setKey(l.keyframes[p], t, value) } };
  return { ...l, props: { ...l.props, [p]: value } };
}

/** Stoppuhr: aus → ein setzt einen Keyframe mit dem aktuellen Wert; ein → aus löscht alle und behält den aktuellen Wert. */
export function toggleStopwatch(l: MotionLayer, p: MotionProp, t: number): MotionLayer {
  const now = propAt(l, p, t);
  if (isAnimated(l, p)) {
    const keyframes = { ...l.keyframes };
    delete keyframes[p];
    return { ...l, props: { ...l.props, [p]: now }, keyframes };
  }
  return { ...l, keyframes: { ...l.keyframes, [p]: setKey(undefined, t, now) } };
}

/** Keyframe bei `t` setzen/entfernen (Raute anklicken). */
export function toggleKey(l: MotionLayer, p: MotionProp, t: number): MotionLayer {
  const ks = l.keyframes[p];
  if (ks?.some((k) => k.t === t)) {
    const rest = removeKeys(ks, [t]);
    const keyframes = { ...l.keyframes };
    if (rest.length) keyframes[p] = rest;
    else delete keyframes[p];
    return { ...l, props: rest.length ? l.props : { ...l.props, [p]: ks.find((k) => k.t === t)!.v }, keyframes };
  }
  return { ...l, keyframes: { ...l.keyframes, [p]: setKey(ks, t, propAt(l, p, t)) } };
}

/** Alle Keyframe-Zeiten der angegebenen Eigenschaften (Standard: alle), sortiert und ohne Doppelte. */
export function keyTimesOf(l: MotionLayer, props: readonly MotionProp[] = MOTION_PROPS): number[] {
  const set = new Set<number>();
  for (const p of props) for (const k of l.keyframes[p] ?? []) set.add(k.t);
  return [...set].sort((a, b) => a - b);
}
export const prevKeyTime = (l: MotionLayer, t: number, props?: readonly MotionProp[]): number | null => {
  const ts = keyTimesOf(l, props).filter((x) => x < t);
  return ts.length ? ts[ts.length - 1] : null;
};
export const nextKeyTime = (l: MotionLayer, t: number, props?: readonly MotionProp[]): number | null => keyTimesOf(l, props).find((x) => x > t) ?? null;

/** Easy Ease (F9) auf die Keyframes zu den Zeiten `ts` (oder allen bei `t`, wenn `ts` fehlt). */
export function easeKeys(l: MotionLayer, ts: readonly number[], ease: Ease = 'easeInOut'): MotionLayer {
  const keyframes = { ...l.keyframes };
  for (const p of MOTION_PROPS) if (keyframes[p]) keyframes[p] = setEase(keyframes[p] as Keyframe[], ts, ease);
  return { ...l, keyframes };
}

/** Ebene um `delta` Bilder verschieben (Ein/Aus und alle Keyframes bewegen sich mit), begrenzt auf 0 … `duration`. */
export function shiftLayer(l: MotionLayer, delta: number, duration: number): MotionLayer {
  const d = Math.max(-l.inFrame, Math.min(duration - l.outFrame, Math.round(delta)));
  if (d === 0) return l;
  const keyframes: MotionLayer['keyframes'] = {};
  for (const p of MOTION_PROPS) if (l.keyframes[p]) keyframes[p] = (l.keyframes[p] as Keyframe[]).map((k) => ({ ...k, t: k.t + d }));
  return { ...l, inFrame: l.inFrame + d, outFrame: l.outFrame + d, keyframes };
}
