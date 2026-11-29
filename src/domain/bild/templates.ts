import { BILD_MAX_PIXELS, BILD_MAX_SIDE, type BildBackground, type BildSetup } from './types';

export type BildTemplate = { id: string; label: string; width: number; height: number; ppi: number };

/** A4 hat 210 × 297 mm; bei 150 ppi: 210 / 25,4 × 150 ≈ 1240 px, 297 / 25,4 × 150 ≈ 1754 px. */
const mmToPx = (mm: number, ppi: number) => Math.round((mm / 25.4) * ppi);

/** Vorlagen für „Neues Projekt“ (Spec 2c Detail, Teil D); die erste ist die Voreinstellung. */
export const BILD_TEMPLATES: readonly BildTemplate[] = [
  { id: 'youtube', label: 'YouTube-Thumbnail', width: 1280, height: 720, ppi: 72 },
  { id: 'insta-quadrat', label: 'Instagram Quadrat', width: 1080, height: 1080, ppi: 72 },
  { id: 'insta-hoch', label: 'Instagram Hochformat', width: 1080, height: 1350, ppi: 72 },
  { id: 'story', label: 'Story', width: 1080, height: 1920, ppi: 72 },
  { id: 'a4', label: 'Plakat A4', width: mmToPx(210, 150), height: mmToPx(297, 150), ppi: 150 },
];

export const BACKGROUND_LABELS: Record<BildBackground, string> = { white: 'Weiß', black: 'Schwarz', transparent: 'Transparent' };

/** „YouTube-Thumbnail · 1280×720“, A4 mit ppi. */
export function templateLabel(t: BildTemplate): string {
  return `${t.label} · ${t.width}×${t.height}${t.ppi !== 72 ? ` · ${t.ppi} ppi` : ''}`;
}

/** „Bild · 1280×720 · 72 ppi“ für die Projektübersicht. */
export function bildSizeLabel(s: { width: number; height: number; ppi: number }): string {
  return `${s.width}×${s.height} px · ${s.ppi} ppi`;
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/**
 * Eigene Größe prüfen: ganze Pixel 1–8000 je Seite, höchstens 40 Mio. Pixel, Auflösung 1–1200 ppi.
 * Gibt die Einstellungen oder einen Fehlertext zurück.
 */
export function checkBildSize(width: number, height: number, ppi: number): { ok: true } | { ok: false; error: string } {
  if (!isInt(width) || !isInt(height) || width < 1 || height < 1) return { ok: false, error: 'Breite und Höhe sind ganze Pixel ab 1.' };
  if (width > BILD_MAX_SIDE || height > BILD_MAX_SIDE) return { ok: false, error: `Höchstens ${BILD_MAX_SIDE.toLocaleString('de-DE')} Pixel je Seite.` };
  if (width * height > BILD_MAX_PIXELS) return { ok: false, error: 'Das Bild ist zu groß (höchstens 40 Millionen Pixel).' };
  if (!Number.isFinite(ppi) || ppi < 1 || ppi > 1200) return { ok: false, error: 'Die Auflösung liegt zwischen 1 und 1200 ppi.' };
  return { ok: true };
}

/** Gespeicherte Einstellungen eines Bild-Projekts bereinigen (`null`, wenn unbrauchbar). */
export function bildSetupOf(raw: unknown): BildSetup | null {
  const s = raw as Partial<BildSetup> | null;
  if (!s || typeof s !== 'object') return null;
  const { width, height, ppi, background } = s;
  if (typeof width !== 'number' || typeof height !== 'number' || typeof ppi !== 'number') return null;
  if (!checkBildSize(width, height, ppi).ok) return null;
  const bg: BildBackground = background === 'black' || background === 'transparent' ? background : 'white';
  return { width, height, ppi, background: bg };
}
