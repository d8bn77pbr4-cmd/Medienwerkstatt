import { cssFontFamily } from '../render/titles';
import type { Rect, TextLayer } from './types';

/** CSS-Schriftangabe einer Textebene (auch für das Eingabefeld beim Bearbeiten), Größe × `scale`. */
export function cssFont(l: Pick<TextLayer, 'font' | 'size' | 'bold' | 'italic'>, scale = 1): string {
  const px = Math.round(l.size * scale * 100) / 100;
  return `${l.italic ? 'italic ' : ''}${l.bold ? '700' : '400'} ${px}px ${cssFontFamily(l.font)}, "Helvetica Neue", Helvetica, Arial, sans-serif`;
}

export type TextLine = { text: string; x: number; y: number; width: number };
/** Zeilen relativ zur linken oberen Ecke von `box` (Dokument-Koordinaten). */
export type TextLayout = { lines: TextLine[]; box: Rect; lineHeight: number };

/**
 * Textsatz: Zeilen an „\n“, Zeilenhöhe = Größe × Zeilenabstand, die Schrift sitzt mittig in der Zeile (wie CSS). Waagerecht je nach
 * Ausrichtung ab, um oder bis zum Ankerpunkt `x`. `measure` liefert die Breite einer Zeile in Dokument-Pixeln.
 */
export function layoutText(l: TextLayer, measure: (s: string) => number): TextLayout {
  const raw = l.text.split('\n');
  const lh = l.size * l.lineHeight;
  const widths = raw.map((t) => Math.max(0, measure(t)));
  const width = Math.max(0, ...widths);
  const left = l.align === 'center' ? l.x - width / 2 : l.align === 'right' ? l.x - width : l.x;
  const lines = raw.map((text, i) => {
    const w = widths[i];
    const x = l.align === 'center' ? (width - w) / 2 : l.align === 'right' ? width - w : 0;
    return { text, x, y: i * lh + (lh - l.size) / 2, width: w };
  });
  return { lines, box: { x: left, y: l.y, w: width, h: lh * raw.length }, lineHeight: lh };
}

/** Ankerpunkt `x` aus der linken Kante eines Kastens (z. B. Klickpunkt) für die gewählte Ausrichtung. */
export function anchorFor(align: TextLayer['align'], left: number, width: number): number {
  return align === 'center' ? left + width / 2 : align === 'right' ? left + width : left;
}
