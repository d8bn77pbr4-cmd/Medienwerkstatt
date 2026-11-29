import { useEffect, useRef } from 'react';
import { isTypingTarget, ownsKey } from '../werkstatt/keymap';

/**
 * Tastenkürzel des Ton-Programms nach Adobe Audition (macOS). Eigene Liste: Sie hängt nur, solange das Ton-Programm offen ist
 * (wie bei Bild und Motion); global bleibt nur ⌘S.
 */
export const TON_COMMANDS = ['play', 'toStart', 'toEnd', 'zoomIn', 'zoomOut', 'zoomFull', 'marker', 'cut', 'copy', 'paste', 'remove', 'selectAll', 'undo', 'redo', 'help'] as const;
export type TonCommand = (typeof TON_COMMANDS)[number];

export type TonBinding = {
  command: TonCommand;
  keys: string[];
  meta?: boolean;
  shift?: boolean;
  /** ⇧ nicht prüfen (`=` liegt auf deutschen Tastaturen auf ⇧0, `+` auf einer eigenen Taste). */
  loose?: boolean;
  repeat?: boolean;
  display: string;
  label: string;
  adobe: string;
  group: 'Wiedergabe' | 'Ansicht' | 'Bearbeiten';
};

const B = (command: TonCommand, display: string, label: string, adobe: string, group: TonBinding['group'], o: Partial<TonBinding>): TonBinding => ({
  command, display, label, adobe, group, keys: [], ...o,
});

export const TON_KEYMAP: readonly TonBinding[] = [
  B('play', 'Leertaste', 'Auswahl oder ab Schreibmarke abspielen, noch einmal anhalten', 'Wiedergabe / Stopp (Play / Stop)', 'Wiedergabe', { keys: [' '] }),
  B('toStart', 'Pos1', 'Zum Anfang', 'Zum Anfang (Go to Start)', 'Wiedergabe', { keys: ['home'] }),
  B('toEnd', 'Ende', 'Zum Ende', 'Zum Ende (Go to End)', 'Wiedergabe', { keys: ['end'] }),
  B('zoomIn', '=', 'Hineinzoomen', 'Hineinzoomen (Zoom In)', 'Ansicht', { keys: ['=', '+'], loose: true }),
  B('zoomOut', '−', 'Herauszoomen', 'Herauszoomen (Zoom Out)', 'Ansicht', { keys: ['-'] }),
  B('zoomFull', '⌘0', 'Ganz herauszoomen', 'Alles zeigen (Zoom Out Full)', 'Ansicht', { keys: ['0'], meta: true }),
  B('marker', 'M', 'Marke an der Schreibmarke setzen', 'Marker hinzufügen (Add Marker)', 'Bearbeiten', { keys: ['m'] }),
  B('cut', '⌘X', 'Auswahl ausschneiden', 'Ausschneiden (Cut)', 'Bearbeiten', { keys: ['x'], meta: true }),
  B('copy', '⌘C', 'Auswahl kopieren', 'Kopieren (Copy)', 'Bearbeiten', { keys: ['c'], meta: true }),
  B('paste', '⌘V', 'Einfügen (ersetzt eine Auswahl)', 'Einfügen (Paste)', 'Bearbeiten', { keys: ['v'], meta: true }),
  B('remove', 'Entf', 'Auswahl löschen', 'Löschen (Delete)', 'Bearbeiten', { keys: ['delete', 'backspace'] }),
  B('selectAll', '⌘A', 'Alles auswählen', 'Alles auswählen (Select All)', 'Bearbeiten', { keys: ['a'], meta: true }),
  B('undo', '⌘Z', 'Rückgängig', 'Rückgängig (Undo)', 'Bearbeiten', { keys: ['z'], meta: true, repeat: true }),
  B('redo', '⇧⌘Z', 'Wiederholen', 'Wiederholen (Redo)', 'Bearbeiten', { keys: ['z'], meta: true, shift: true, repeat: true }),
  B('help', '⌘/', 'Diese Übersicht', 'Tastaturkürzel (Keyboard Shortcuts)', 'Bearbeiten', { keys: ['/'], meta: true }),
];

type KeyEvt = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

/** Passende Belegung zum Tastendruck oder `null` (Strg und ⌥ zählen nie als ⌘). */
export function matchTonKey(e: KeyEvt): TonBinding | null {
  if (e.ctrlKey || e.altKey) return null;
  const key = e.key.toLowerCase();
  for (const b of TON_KEYMAP) {
    if (!b.keys.includes(key) || !!b.meta !== e.metaKey) continue;
    if (!b.loose && !!b.shift !== e.shiftKey) continue;
    return b;
  }
  return null;
}

export type TonHandlers = Partial<Record<TonCommand, (e: KeyboardEvent) => void>>;

/** Hängt die Ton-Kürzel ans Fenster (nicht in Texteingaben; Regler und Knöpfe behalten ihre eigenen Tasten). */
export function useTonKeys(handlers: TonHandlers, enabled = true): void {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || ownsKey(e.target, e.key)) return;
      const b = matchTonKey(e);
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
