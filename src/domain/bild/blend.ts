import type { BlendMode } from './types';

/**
 * Füllmethoden im Bedienfeld „Ebenen“ (Photoshop-Namen, Reihenfolge wie dort). `op` = `globalCompositeOperation` des Canvas.
 * Alle 14 Werte kennt Safari 15 (WebKit unterstützt die Mischmodi im Canvas seit Safari 10).
 * Abweichungen von Photoshop: Weiches Licht rechnet W3C (Compositing-Spezifikation), Photoshop eine eigene Kurve; die übrigen
 * Formeln stimmen bei undurchsichtigen Ebenen überein, bei halbtransparentem Untergrund gilt die W3C-Mischung.
 */
export const BLEND_MODES: readonly { id: BlendMode; label: string; op: GlobalCompositeOperation }[] = [
  { id: 'normal', label: 'Normal', op: 'source-over' },
  { id: 'multiply', label: 'Multiplizieren', op: 'multiply' },
  { id: 'screen', label: 'Negativ multiplizieren', op: 'screen' },
  { id: 'overlay', label: 'Ineinanderkopieren', op: 'overlay' },
  { id: 'softLight', label: 'Weiches Licht', op: 'soft-light' },
  { id: 'hardLight', label: 'Hartes Licht', op: 'hard-light' },
  { id: 'colorDodge', label: 'Farbig abwedeln', op: 'color-dodge' },
  { id: 'colorBurn', label: 'Farbig nachbelichten', op: 'color-burn' },
  { id: 'darken', label: 'Abdunkeln', op: 'darken' },
  { id: 'lighten', label: 'Aufhellen', op: 'lighten' },
  { id: 'difference', label: 'Differenz', op: 'difference' },
  { id: 'hue', label: 'Farbton', op: 'hue' },
  { id: 'saturation', label: 'Sättigung', op: 'saturation' },
  { id: 'color', label: 'Farbe', op: 'color' },
  { id: 'luminosity', label: 'Luminanz', op: 'luminosity' },
];

export const BLEND_IDS: readonly BlendMode[] = BLEND_MODES.map((b) => b.id);
export const isBlendMode = (v: unknown): v is BlendMode => typeof v === 'string' && (BLEND_IDS as readonly string[]).includes(v);
export const blendOp = (m: BlendMode): GlobalCompositeOperation => BLEND_MODES.find((b) => b.id === m)?.op ?? 'source-over';
export const blendLabel = (m: BlendMode): string => BLEND_MODES.find((b) => b.id === m)?.label ?? 'Normal';
