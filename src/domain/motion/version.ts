import { sanitizeMotionDoc } from './doc';
import type { MotionDoc } from './types';

/**
 * Sicherungsversion eines Motion-Projekts: Dokument und die Bilder der Bildebenen (Base64, Schlüssel = `Bilder/<id>.png`), damit
 * eine Version für sich allein vollständig ist. Form: `{ "motionVersion": 1, "doc": { … }, "images": { "Bilder/a.png": "<Base64>" } }`.
 */
export type MotionVersion = { doc: MotionDoc; images: Record<string, string> };

export function parseMotionVersion(raw: unknown): MotionVersion | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { motionVersion?: unknown; doc?: unknown; images?: unknown };
  if (r.motionVersion !== 1) return null;
  const doc = sanitizeMotionDoc(r.doc);
  if (!doc) return null;
  const images: Record<string, string> = {};
  if (r.images && typeof r.images === 'object') {
    for (const [file, v] of Object.entries(r.images as Record<string, unknown>)) if (typeof v === 'string' && /^Bilder\/[A-Za-z0-9_-]+\.(png|jpe?g)$/i.test(file)) images[file] = v;
  }
  return { doc, images };
}
