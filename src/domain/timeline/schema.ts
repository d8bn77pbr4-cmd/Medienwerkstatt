import { z } from 'zod';
import { ANIM_PARAMS, DEFAULT_MOTION, MOTION_PARAMS, PARAM_RANGE } from './keyframes';
import { isProjectLutPath } from '../render/cube';
import { normalizeKeys } from './ops/keyframes';
import type { AnimParam, Clip, CustomLut, Keyframe, Motion, Project } from './types';

/**
 * Prüfung der Phase-2-Felder beim Laden (`motion`, `keyframes`). Ältere Projekte haben sie nicht und bleiben unverändert
 * (gleiches Objekt). Eine kaputte Angabe macht das Projekt nicht unlesbar: Ungültiges fällt weg, Zahlen werden auf den
 * Bereich des Parameters begrenzt, Keyframes sortiert und eindeutig gemacht.
 */
const EaseSchema = z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']);
export const KeyframeSchema = z.object({ t: z.number(), v: z.number(), ease: EaseSchema.catch('linear') });
const finite = z.number().refine(Number.isFinite);

function sanitizeMotion(raw: unknown): Motion | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out = { ...DEFAULT_MOTION };
  for (const p of MOTION_PARAMS) {
    const v = finite.safeParse(r[p]);
    if (v.success) out[p] = Math.min(PARAM_RANGE[p].max, Math.max(PARAM_RANGE[p].min, v.data));
  }
  return out;
}

function sanitizeKeyframes(raw: unknown, duration: number): Clip['keyframes'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: Partial<Record<AnimParam, Keyframe[]>> = {};
  for (const p of ANIM_PARAMS) {
    const list = r[p];
    if (!Array.isArray(list)) continue;
    const ok = list.flatMap((k) => {
      const x = KeyframeSchema.safeParse(k);
      return x.success && Number.isFinite(x.data.t) && Number.isFinite(x.data.v) ? [x.data] : [];
    });
    const norm = normalizeKeys(ok, p, Math.max(0, duration));
    if (norm.length) out[p] = norm;
  }
  return Object.keys(out).length ? out : undefined;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Eigene LUT: nur `{ name, path }` mit einem Pfad `LUTs/<Name>.cube`; alles andere fällt weg (der Clip bleibt ohne LUT). */
function sanitizeLut(raw: unknown): CustomLut | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  return typeof r.name === 'string' && typeof r.path === 'string' && isProjectLutPath(r.path) ? { name: r.name.slice(0, 120), path: r.path } : undefined;
}

/** Ein Clip mit gültigen Phase-2-Feldern (gleiches Objekt, wenn nichts zu tun war). */
export function sanitizeClip(c: Clip): Clip {
  if ('customLut' in c) {
    const lut = sanitizeLut(c.customLut);
    if (!same(lut, c.customLut)) {
      const { customLut: _drop, ...rest } = c;
      void _drop;
      return sanitizeClip(lut ? { ...rest, customLut: lut } : rest);
    }
  }
  if (!('motion' in c) && !('keyframes' in c)) return c;
  const motion = 'motion' in c ? sanitizeMotion(c.motion) : undefined;
  const keyframes = 'keyframes' in c ? sanitizeKeyframes(c.keyframes, c.duration) : undefined;
  if (same(motion, c.motion) && same(keyframes, c.keyframes)) return c;
  const out: Clip = { ...c };
  if (motion) out.motion = motion;
  else delete out.motion;
  if (keyframes) out.keyframes = keyframes;
  else delete out.keyframes;
  return out;
}

/** Alle Sequenzen eines geladenen Projekts bereinigen (gleiches Objekt, wenn nichts zu tun war). */
export function sanitizeProject(p: Project): Project {
  let changed = false;
  const sequences = p.sequences.map((s) => {
    if (!Array.isArray(s.clips)) return s;
    let mine = false;
    const clips = s.clips.map((c) => {
      const n = sanitizeClip(c);
      if (n !== c) mine = true;
      return n;
    });
    if (!mine) return s;
    changed = true;
    return { ...s, clips };
  });
  return changed ? { ...p, sequences } : p;
}
