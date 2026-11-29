import { useEffect, useRef } from 'react';
import { isTypingTarget, ownsKey } from '../werkstatt/keymap';

/**
 * Tastenkürzel des Motion-Programms nach After Effects (macOS). Eigene Liste: Die Keymaps von Schnitt und Bild sind hier nicht
 * aktiv und umgekehrt (jedes Programm hängt seine Kürzel nur ein, solange es offen ist). Global bleibt nur ⌘S.
 */
export const MOTION_COMMANDS = [
  'play', 'toStart', 'toEnd', 'showPos', 'showScale', 'showRot', 'showOpacity', 'showAnchor', 'showAnimated', 'prevKey', 'nextKey', 'easyEase',
  'inPoint', 'outPoint', 'trimIn', 'trimOut', 'duplicate', 'remove', 'undo', 'redo', 'help',
] as const;
export type MotionCommand = (typeof MOTION_COMMANDS)[number];

export type MotionBinding = {
  command: MotionCommand;
  /** `KeyboardEvent.key` (klein) … */
  keys?: string[];
  /** … oder `KeyboardEvent.code` (Klammern liegen auf deutschen Tastaturen auf ⌥5/⌥6). */
  codes?: string[];
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** ⇧ und ⌥ nicht prüfen. */
  loose?: boolean;
  repeat?: boolean;
  display: string;
  label: string;
  adobe: string;
  group: 'Zeit' | 'Eigenschaften' | 'Keyframes' | 'Ebenen' | 'Bearbeiten';
};

const B = (command: MotionCommand, display: string, label: string, adobe: string, group: MotionBinding['group'], o: Partial<MotionBinding>): MotionBinding => ({
  command, display, label, adobe, group, ...o,
});

export const MOTION_KEYMAP: readonly MotionBinding[] = [
  B('play', 'Leertaste', 'Wiedergabe starten oder anhalten', 'Vorschau (Preview)', 'Zeit', { keys: [' '] }),
  B('toStart', 'Pos1', 'Zum Anfang springen', 'Zum Anfang (Go to Start)', 'Zeit', { keys: ['home'] }),
  B('toEnd', 'Ende', 'Zum Ende springen', 'Zum Ende (Go to End)', 'Zeit', { keys: ['end'] }),
  B('showPos', 'P', 'Position zeigen (⇧ fügt hinzu)', 'Position (Position)', 'Eigenschaften', { keys: ['p'], loose: true }),
  B('showScale', 'S', 'Skalierung zeigen (⇧ fügt hinzu)', 'Skalierung (Scale)', 'Eigenschaften', { keys: ['s'], loose: true }),
  B('showRot', 'R', 'Drehung zeigen (⇧ fügt hinzu)', 'Drehung (Rotation)', 'Eigenschaften', { keys: ['r'], loose: true }),
  B('showOpacity', 'T', 'Deckkraft zeigen (⇧ fügt hinzu)', 'Deckkraft (Opacity)', 'Eigenschaften', { keys: ['t'], loose: true }),
  B('showAnchor', 'A', 'Ankerpunkt zeigen (⇧ fügt hinzu)', 'Ankerpunkt (Anchor Point)', 'Eigenschaften', { keys: ['a'], loose: true }),
  B('showAnimated', 'U', 'Animierte Eigenschaften zeigen', 'Animierte Eigenschaften (Reveal Animated Properties)', 'Eigenschaften', { keys: ['u'] }),
  B('prevKey', 'J', 'Zum vorigen Keyframe', 'Voriger Keyframe (Previous Keyframe)', 'Keyframes', { keys: ['j'] }),
  B('nextKey', 'K', 'Zum nächsten Keyframe', 'Nächster Keyframe (Next Keyframe)', 'Keyframes', { keys: ['k'] }),
  B('easyEase', 'F9', 'Easy Ease auf gewählte Keyframes', 'Easy Ease (Easy Ease)', 'Keyframes', { keys: ['f9'] }),
  // Trimmen zuerst: ⌥[ erkennt `code`; auf deutschen Tastaturen ist „[“ selbst ⌥5 (Code Digit5) und bleibt Ein-Punkt.
  B('trimIn', '⌥[', 'Einstieg der Ebene auf die Zeit kürzen', 'Eingangspunkt kürzen (Trim In Point)', 'Ebenen', { codes: ['BracketLeft'], alt: true }),
  B('trimOut', '⌥]', 'Ausstieg der Ebene auf die Zeit kürzen', 'Ausgangspunkt kürzen (Trim Out Point)', 'Ebenen', { codes: ['BracketRight'], alt: true }),
  B('inPoint', '[', 'Ebene so verschieben, dass sie hier beginnt', 'Eingangspunkt verschieben (Set In Point)', 'Ebenen', { keys: ['['], loose: true }),
  B('outPoint', ']', 'Ebene so verschieben, dass sie hier endet', 'Ausgangspunkt verschieben (Set Out Point)', 'Ebenen', { keys: [']'], loose: true }),
  B('duplicate', '⌘D', 'Ebene duplizieren', 'Duplizieren (Duplicate)', 'Ebenen', { keys: ['d'], meta: true }),
  B('remove', 'Entf', 'Keyframes oder Ebene löschen', 'Löschen (Delete)', 'Ebenen', { keys: ['delete', 'backspace'] }),
  B('undo', '⌘Z', 'Rückgängig', 'Rückgängig (Undo)', 'Bearbeiten', { keys: ['z'], meta: true, repeat: true }),
  B('redo', '⇧⌘Z', 'Wiederholen', 'Wiederholen (Redo)', 'Bearbeiten', { keys: ['z'], meta: true, shift: true, repeat: true }),
  B('help', '⌘/', 'Diese Übersicht', 'Tastaturkürzel (Keyboard Shortcuts)', 'Bearbeiten', { keys: ['/'], meta: true }),
];

type KeyEvt = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

/** Passende Belegung zum Tastendruck oder `null` (Strg zählt nie als ⌘). */
export function matchMotionKey(e: KeyEvt): MotionBinding | null {
  if (e.ctrlKey) return null;
  const key = e.key.toLowerCase();
  for (const b of MOTION_KEYMAP) {
    const hit = b.codes ? b.codes.includes(e.code) : !!b.keys?.includes(key);
    if (!hit || !!b.meta !== e.metaKey) continue;
    if (!b.loose && (!!b.shift !== e.shiftKey || !!b.alt !== e.altKey)) continue;
    return b;
  }
  return null;
}

export type MotionHandlers = Partial<Record<MotionCommand, (e: KeyboardEvent) => void>>;

/** Hängt die Motion-Kürzel ans Fenster (nicht in Texteingaben; Regler und Knöpfe behalten ihre eigenen Tasten). */
export function useMotionKeys(handlers: MotionHandlers, enabled = true): void {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || ownsKey(e.target, e.key)) return;
      const b = matchMotionKey(e);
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
