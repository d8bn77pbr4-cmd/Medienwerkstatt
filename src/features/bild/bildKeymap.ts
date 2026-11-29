import { useEffect, useRef } from 'react';
import { isTypingTarget, ownsKey, type KeyLike } from '../werkstatt/keymap';

/**
 * Tastenkürzel des Bildprogramms nach Photoshop (macOS). Eigene Liste: Der Schnitt-Keymap ist im Bildprogramm nicht aktiv und
 * umgekehrt. Global bleiben nur ⌘1/⌘2/⌘3 (Bereiche) und ⌘S (Sichern). Darum heißt „100 %“ hier ⌥⌘0 (wie Photoshop bis CC 2018;
 * ⌘1 wechselt den Bereich).
 */
export const BILD_COMMANDS = [
  'tool.move', 'tool.marquee', 'tool.marqueeCycle', 'tool.lasso', 'tool.wand', 'tool.brush', 'tool.eraser', 'tool.stamp', 'tool.fill', 'tool.fillCycle',
  'tool.text', 'tool.shape', 'tool.shapeCycle', 'tool.crop', 'tool.eyedropper', 'tool.hand', 'tool.zoom',
  'brush.smaller', 'brush.bigger', 'brush.softer', 'brush.harder', 'color.reset', 'color.swap',
  'select.all', 'select.none', 'select.invert', 'select.feather', 'transform.free', 'adjust.levels', 'adjust.curves', 'adjust.hueSat', 'edit.clear', 'edit.fillFg', 'edit.fillBg', 'layer.new', 'layer.copy', 'layer.mergeDown', 'layer.up', 'layer.down',
  'nudge.left', 'nudge.right', 'nudge.up', 'nudge.down', 'nudge.left10', 'nudge.right10', 'nudge.up10', 'nudge.down10',
  'history.undo', 'history.redo', 'history.back',
  'zoom.in', 'zoom.out', 'zoom.fit', 'zoom.actual', 'export.as', 'help.shortcuts', 'crop.apply',
] as const;
export type BildCommand = (typeof BILD_COMMANDS)[number];

export type BildBinding = {
  command: BildCommand;
  /** `KeyboardEvent.key` (klein); alternativ `codes` (`KeyboardEvent.code`) für Kürzel mit ⌥, deren Zeichen die Tastatur ändert. */
  keys: string[];
  codes?: string[];
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** ⇧ und ⌥ nicht prüfen (Klammern liegen auf deutschen Tastaturen auf ⌥5/⌥6). */
  loose?: boolean;
  repeat?: boolean;
  display: string;
  label: string;
  adobe: string;
  /** Gruppe in der Übersicht. */
  group: 'Werkzeuge' | 'Pinsel und Farben' | 'Auswahl und Ebenen' | 'Ansicht' | 'Bearbeiten';
};

const B = (command: BildCommand, keys: string[], display: string, label: string, adobe: string, group: BildBinding['group'], o: Partial<BildBinding> = {}): BildBinding => ({
  command, keys, display, label, adobe, group, ...o,
});

export const BILD_KEYMAP: readonly BildBinding[] = [
  B('tool.move', ['v'], 'V', 'Verschieben', 'Verschieben-Werkzeug (Move Tool)', 'Werkzeuge'),
  B('tool.marquee', ['m'], 'M', 'Auswahlrechteck bzw. Auswahlellipse', 'Auswahlrechteck-Werkzeug (Rectangular Marquee Tool)', 'Werkzeuge'),
  B('tool.marqueeCycle', ['m'], '⇧M', 'Zwischen Auswahlrechteck und Auswahlellipse wechseln', 'Auswahlellipse-Werkzeug (Elliptical Marquee Tool)', 'Werkzeuge', { shift: true }),
  B('tool.lasso', ['l'], 'L', 'Lasso (freie Auswahl)', 'Lasso-Werkzeug (Lasso Tool)', 'Werkzeuge'),
  B('tool.wand', ['w'], 'W', 'Zauberstab (⇧ hinzufügen, ⌥ abziehen)', 'Zauberstab-Werkzeug (Magic Wand Tool)', 'Werkzeuge'),
  B('tool.brush', ['b'], 'B', 'Pinsel', 'Pinsel-Werkzeug (Brush Tool)', 'Werkzeuge'),
  B('tool.eraser', ['e'], 'E', 'Radiergummi', 'Radiergummi-Werkzeug (Eraser Tool)', 'Werkzeuge'),
  B('tool.stamp', ['s'], 'S', 'Kopierstempel (⌥-Klick: Quelle wählen)', 'Kopierstempel-Werkzeug (Clone Stamp Tool)', 'Werkzeuge'),
  B('tool.fill', ['g'], 'G', 'Füllwerkzeug bzw. Verlaufswerkzeug', 'Füllwerkzeug (Paint Bucket Tool)', 'Werkzeuge'),
  B('tool.fillCycle', ['g'], '⇧G', 'Zwischen Füllwerkzeug und Verlaufswerkzeug wechseln', 'Verlaufswerkzeug (Gradient Tool)', 'Werkzeuge', { shift: true }),
  B('tool.text', ['t'], 'T', 'Text', 'Horizontales Textwerkzeug (Horizontal Type Tool)', 'Werkzeuge'),
  B('tool.shape', ['u'], 'U', 'Form: Rechteck bzw. Ellipse', 'Rechteck-Werkzeug (Rectangle Tool)', 'Werkzeuge'),
  B('tool.shapeCycle', ['u'], '⇧U', 'Zwischen Rechteck und Ellipse wechseln', 'Ellipse-Werkzeug (Ellipse Tool)', 'Werkzeuge', { shift: true }),
  B('tool.crop', ['c'], 'C', 'Freistellen', 'Freistellungswerkzeug (Crop Tool)', 'Werkzeuge'),
  B('tool.eyedropper', ['i'], 'I', 'Pipette (⌥-Klick: Hintergrundfarbe)', 'Pipette-Werkzeug (Eyedropper Tool)', 'Werkzeuge'),
  B('tool.hand', ['h'], 'H', 'Hand (oder Leertaste halten)', 'Hand-Werkzeug (Hand Tool)', 'Werkzeuge'),
  B('tool.zoom', ['z'], 'Z', 'Zoom (⌥-Klick: verkleinern)', 'Zoom-Werkzeug (Zoom Tool)', 'Werkzeuge'),
  B('brush.smaller', ['['], '[', 'Pinsel kleiner', 'Pinselgröße verringern', 'Pinsel und Farben', { loose: true, repeat: true }),
  B('brush.bigger', [']'], ']', 'Pinsel größer', 'Pinselgröße erhöhen', 'Pinsel und Farben', { loose: true, repeat: true }),
  B('brush.softer', ['{'], '⇧[', 'Pinsel weicher (Härte −25 %)', 'Pinselhärte verringern', 'Pinsel und Farben', { loose: true }),
  B('brush.harder', ['}'], '⇧]', 'Pinsel härter (Härte +25 %)', 'Pinselhärte erhöhen', 'Pinsel und Farben', { loose: true }),
  B('color.reset', ['d'], 'D', 'Standardfarben (Schwarz und Weiß)', 'Standardfarben für Vorder- und Hintergrund (Default Colors)', 'Pinsel und Farben'),
  B('color.swap', ['x'], 'X', 'Vorder- und Hintergrundfarbe tauschen', 'Farben vertauschen (Switch Colors)', 'Pinsel und Farben'),
  B('select.all', ['a'], '⌘A', 'Alles auswählen', 'Alles auswählen (Select All)', 'Auswahl und Ebenen', { meta: true }),
  B('select.none', ['d'], '⌘D', 'Auswahl aufheben', 'Auswahl aufheben (Deselect)', 'Auswahl und Ebenen', { meta: true }),
  B('select.invert', ['i'], '⇧⌘I', 'Auswahl umkehren', 'Auswahl umkehren (Inverse)', 'Auswahl und Ebenen', { meta: true, shift: true }),
  B('select.feather', ['f6'], '⇧F6', 'Auswahl: Weiche Kante …', 'Weiche Kante (Feather)', 'Auswahl und Ebenen', { shift: true }),
  B('transform.free', ['t'], '⌘T', 'Frei transformieren (↩ übernehmen, Esc abbrechen)', 'Frei transformieren (Free Transform)', 'Bearbeiten', { meta: true }),
  B('adjust.levels', ['l'], '⌘L', 'Tonwertkorrektur auf der Pixelebene (direkt)', 'Tonwertkorrektur (Levels)', 'Bearbeiten', { meta: true }),
  B('adjust.curves', ['m'], '⌘M', 'Gradationskurven auf der Pixelebene (direkt; überschreibt „Minimieren“ im Editor)', 'Gradationskurven (Curves)', 'Bearbeiten', { meta: true }),
  B('adjust.hueSat', ['u'], '⌘U', 'Farbton/Sättigung auf der Pixelebene (direkt)', 'Farbton/Sättigung (Hue/Saturation)', 'Bearbeiten', { meta: true }),
  B('edit.clear', ['backspace', 'delete'], '⌫', 'Auswahl auf der Pixelebene löschen', 'Löschen (Clear)', 'Auswahl und Ebenen'),
  B('edit.fillFg', ['backspace', 'delete'], '⌥⌫', 'Auswahl (oder Ebene) mit der Vordergrundfarbe füllen', 'Fläche füllen mit Vordergrundfarbe', 'Auswahl und Ebenen', { alt: true }),
  B('edit.fillBg', ['backspace', 'delete'], '⌘⌫', 'Auswahl (oder Ebene) mit der Hintergrundfarbe füllen', 'Fläche füllen mit Hintergrundfarbe', 'Auswahl und Ebenen', { meta: true }),
  B('layer.new', ['n'], '⇧⌘N', 'Neue Ebene', 'Neue Ebene (New Layer)', 'Auswahl und Ebenen', { meta: true, shift: true }),
  B('layer.copy', ['j'], '⌘J', 'Ebene durch Kopie (mit Auswahl: nur die Auswahl)', 'Ebene durch Kopie (Layer via Copy)', 'Auswahl und Ebenen', { meta: true }),
  B('layer.mergeDown', ['e'], '⌘E', 'Mit darunter liegender Ebene zusammenfügen', 'Auf eine Ebene reduzieren (Merge Down)', 'Auswahl und Ebenen', { meta: true }),
  B('layer.up', [']'], '⌘]', 'Ebene eine Stufe nach oben', 'Schrittweise vorwärts (Bring Forward)', 'Auswahl und Ebenen', { meta: true, loose: true }),
  B('layer.down', ['['], '⌘[', 'Ebene eine Stufe nach unten', 'Schrittweise rückwärts (Send Backward)', 'Auswahl und Ebenen', { meta: true, loose: true }),
  B('nudge.left', ['arrowleft'], '←', 'Ebene 1 px nach links (Verschieben)', 'Nudge', 'Auswahl und Ebenen', { repeat: true }),
  B('nudge.right', ['arrowright'], '→', 'Ebene 1 px nach rechts', 'Nudge', 'Auswahl und Ebenen', { repeat: true }),
  B('nudge.up', ['arrowup'], '↑', 'Ebene 1 px nach oben', 'Nudge', 'Auswahl und Ebenen', { repeat: true }),
  B('nudge.down', ['arrowdown'], '↓', 'Ebene 1 px nach unten', 'Nudge', 'Auswahl und Ebenen', { repeat: true }),
  B('nudge.left10', ['arrowleft'], '⇧←', 'Ebene 10 px nach links', 'Nudge ×10', 'Auswahl und Ebenen', { shift: true, repeat: true }),
  B('nudge.right10', ['arrowright'], '⇧→', 'Ebene 10 px nach rechts', 'Nudge ×10', 'Auswahl und Ebenen', { shift: true, repeat: true }),
  B('nudge.up10', ['arrowup'], '⇧↑', 'Ebene 10 px nach oben', 'Nudge ×10', 'Auswahl und Ebenen', { shift: true, repeat: true }),
  B('nudge.down10', ['arrowdown'], '⇧↓', 'Ebene 10 px nach unten', 'Nudge ×10', 'Auswahl und Ebenen', { shift: true, repeat: true }),
  B('history.undo', ['z'], '⌘Z', 'Rückgängig', 'Rückgängig (Undo)', 'Bearbeiten', { meta: true, repeat: true }),
  B('history.redo', ['z'], '⇧⌘Z', 'Wiederholen', 'Wiederholen (Redo)', 'Bearbeiten', { meta: true, shift: true, repeat: true }),
  B('history.back', ['z'], '⌥⌘Z', 'Schritt zurück', 'Schritt zurück (Step Backward)', 'Bearbeiten', { meta: true, alt: true, codes: ['KeyZ'], repeat: true }),
  B('crop.apply', ['enter'], '↩', 'Freistellen bzw. Transformieren übernehmen (Esc bricht ab)', 'Freistellen bestätigen (Commit Crop)', 'Bearbeiten'),
  B('export.as', ['w'], '⇧⌥⌘W', 'Exportieren als …', 'Exportieren als (Export As)', 'Bearbeiten', { meta: true, shift: true, alt: true, codes: ['KeyW'] }),
  B('help.shortcuts', ['/'], '⌘/', 'Tastenkürzel-Übersicht', 'Tastaturbefehle (Keyboard Shortcuts)', 'Bearbeiten', { meta: true, loose: true }),
  B('zoom.in', ['+', '='], '⌘+', 'Einzoomen', 'Einzoomen (Zoom In)', 'Ansicht', { meta: true, loose: true, repeat: true }),
  B('zoom.out', ['-', '−'], '⌘−', 'Auszoomen', 'Auszoomen (Zoom Out)', 'Ansicht', { meta: true, loose: true, repeat: true }),
  B('zoom.fit', ['0'], '⌘0', 'Ganzes Bild (an Bildschirm anpassen)', 'Ganzes Bild (Fit on Screen)', 'Ansicht', { meta: true }),
  B('zoom.actual', ['0'], '⌥⌘0', '100 % (tatsächliche Pixel)', 'Tatsächliche Pixel (Actual Pixels; ⌘1 wechselt hier den Bereich)', 'Ansicht', { meta: true, alt: true, codes: ['Digit0'] }),
];

/** Passende Belegung zum Tastendruck oder `null` (Strg zählt nie als ⌘). */
export function matchBildKey(e: KeyLike & { code?: string }): BildBinding | null {
  if (e.ctrlKey) return null;
  const key = e.key.toLowerCase();
  for (const b of BILD_KEYMAP) {
    const byKey = b.keys.includes(key);
    const byCode = !!b.codes && !!e.code && b.codes.includes(e.code);
    if ((!byKey && !byCode) || !!b.meta !== e.metaKey) continue;
    if (!b.loose && (!!b.shift !== e.shiftKey || !!b.alt !== e.altKey)) continue;
    return b;
  }
  return null;
}

export const bildBinding = (c: BildCommand): BildBinding | undefined => BILD_KEYMAP.find((b) => b.command === c);

/** Tooltip „Pinsel – B · So heißt das bei Adobe: Pinsel-Werkzeug (Brush Tool)“. */
export function bildTooltip(c: BildCommand): string {
  const b = bildBinding(c);
  return b ? `${b.label} – ${b.display} · So heißt das bei Adobe: ${b.adobe}` : '';
}

export type BildHandlers = Partial<Record<BildCommand, (e: KeyboardEvent) => void>>;

/** Hängt die Bild-Kürzel ans Fenster (nicht in Texteingaben; Regler und Knöpfe behalten ihre eigenen Tasten). */
export function useBildKeys(handlers: BildHandlers, enabled = true): void {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || ownsKey(e.target, e.key)) return;
      const b = matchBildKey(e);
      const run = b ? ref.current[b.command] : undefined;
      if (!b || !run) return;
      e.preventDefault();
      if (e.repeat && !b.repeat) return;
      run(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
