import { sanitizeBildDoc } from './doc';
import type { BildDoc } from './types';

/**
 * Sicherungsversion eines Bild-Projekts: eine Datei `Auto-Save/<Name>.json` mit dem Dokument und den PNGs aller Pixelebenen
 * (Base64), damit eine Version für sich allein vollständig ist. Das Backend baut sie aus `bild.json` und `Ebenen/*.png`.
 * Form: `{ "bildVersion": 1, "doc": { … }, "layers": { "<Ebenen-ID>": "<Base64-PNG>" } }`.
 */
export type BildVersion = { doc: BildDoc; layers: Record<string, string> };

export function parseBildVersion(raw: unknown): BildVersion | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { bildVersion?: unknown; doc?: unknown; layers?: unknown };
  if (r.bildVersion !== 1) return null;
  const doc = sanitizeBildDoc(r.doc);
  if (!doc) return null;
  const layers: Record<string, string> = {};
  if (r.layers && typeof r.layers === 'object') {
    for (const [id, v] of Object.entries(r.layers as Record<string, unknown>)) if (typeof v === 'string') layers[id] = v;
  }
  return { doc, layers };
}

export function base64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
