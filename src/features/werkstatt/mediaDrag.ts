import { useEffect, useRef, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Ziehen eines Mediums aus der Medienbibliothek auf ein Ziel (Timeline, Quell-Monitor). Zwei Wege, ein Ziel-Protokoll:
 *
 * - `html5`: HTML5 Drag & Drop mit dem eigenen MIME-Typ `application/x-mw-media` (Medien-ID). So im Browser.
 * - `pointer`: Zeiger-Ereignisse mit eigenem Zieh-Etikett. So im Tauri-Fenster: Dort ist der native Datei-Drop des Fensters
 *   eingeschaltet (`dragDropEnabled`, nötig für Dateien aus dem Finder), und unter macOS nimmt er dem WKWebView alle
 *   Ziel-Ereignisse ab – `dragover` und `drop` kämen in der Seite nie an. Zeiger-Ereignisse kennen außerdem ⌘ zuverlässig.
 *
 * Ziele melden sich mit `useDropTarget` an und bekommen in beiden Fällen dasselbe: `over`, `leave`, `drop`.
 */
export const MEDIA_MIME = 'application/x-mw-media';
export type DragMode = 'html5' | 'pointer';
/** Ab dieser Zeigerbewegung (px) wird aus einem Klick ein Ziehen. */
const DRAG_START_PX = 4;

export type DropPoint = { mediaId: string; clientX: number; clientY: number; insert: boolean };
export type DropHandlers = {
  /** Zeiger über dem Ziel; `true`, wenn das Ziel das Medium hier annimmt. */
  over(p: DropPoint): boolean;
  leave(): void;
  drop(p: DropPoint): void;
};
type Target = { el: HTMLElement; h: { current: DropHandlers } };

const targets = new Set<Target>();
/** Medium, das gerade gezogen wird (beide Wege). Bei HTML5 ist `getData` erst im `drop` lesbar. */
let dragging: string | null = null;

const inside = (el: HTMLElement, x: number, y: number): boolean => {
  const r = el.getBoundingClientRect();
  return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
};
const targetAt = (x: number, y: number): Target | null => {
  for (const t of targets) if (inside(t.el, x, y)) return t;
  return null;
};

// ---------------------------------------------------------------- Ziele

const carriesMedia = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).indexOf(MEDIA_MIME) >= 0;

/** Meldet ein Ziel an (beide Wege); gibt den Abmelder zurück. */
export function registerDropTarget(el: HTMLElement, h: { current: DropHandlers }): () => void {
  const t: Target = { el, h };
  targets.add(t);
  const onOver = (e: DragEvent) => {
    if (!carriesMedia(e) || !dragging) return;
    const ok = h.current.over({ mediaId: dragging, clientX: e.clientX, clientY: e.clientY, insert: e.metaKey });
    if (!ok) {
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
      return;
    }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };
  const onLeave = (e: DragEvent) => {
    // `dragleave` kommt auch beim Wechsel auf ein Kind-Element: nur wirklich draußen zählt.
    if (carriesMedia(e) && !inside(el, e.clientX, e.clientY)) h.current.leave();
  };
  const onDrop = (e: DragEvent) => {
    if (!carriesMedia(e)) return;
    e.preventDefault();
    const id = e.dataTransfer?.getData(MEDIA_MIME) || dragging;
    dragging = null;
    if (id) h.current.drop({ mediaId: id, clientX: e.clientX, clientY: e.clientY, insert: e.metaKey });
    else h.current.leave();
  };
  el.addEventListener('dragenter', onOver);
  el.addEventListener('dragover', onOver);
  el.addEventListener('dragleave', onLeave);
  el.addEventListener('drop', onDrop);
  return () => {
    targets.delete(t);
    if (pd?.current === t) pd.current = null;
    el.removeEventListener('dragenter', onOver);
    el.removeEventListener('dragover', onOver);
    el.removeEventListener('dragleave', onLeave);
    el.removeEventListener('drop', onDrop);
  };
}

/** React: `el` als Ablageziel; `handlers` dürfen sich mit jedem Rendern ändern. */
export function useDropTarget(el: HTMLElement | null, handlers: DropHandlers): void {
  const h = useRef(handlers);
  useEffect(() => {
    h.current = handlers;
  });
  useEffect(() => (el ? registerDropTarget(el, h) : undefined), [el]);
}

// ---------------------------------------------------------------- Quelle

type SourceProps = {
  draggable?: boolean;
  onDragStart(e: ReactDragEvent<HTMLElement>): void;
  onDragEnd?(): void;
  onPointerDown?(e: ReactPointerEvent<HTMLElement>): void;
  onPointerMove?(e: ReactPointerEvent<HTMLElement>): void;
  onPointerUp?(e: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel?(): void;
};

/** Laufendes Ziehen per Zeiger (höchstens eins). */
type PointerDrag = {
  mediaId: string;
  name: string;
  el: HTMLElement;
  pointerId: number;
  x0: number;
  y0: number;
  started: boolean;
  ghost: HTMLElement | null;
  current: Target | null;
  last: { x: number; y: number; meta: boolean };
};
let pd: PointerDrag | null = null;

function moveTo(d: PointerDrag, x: number, y: number, meta: boolean): void {
  d.last = { x, y, meta };
  if (d.ghost) d.ghost.style.transform = `translate(${Math.round(x + 14)}px, ${Math.round(y + 12)}px)`;
  const t = targetAt(x, y);
  if (t !== d.current) {
    d.current?.h.current.leave();
    d.current = t;
  }
  const ok = t ? t.h.current.over({ mediaId: d.mediaId, clientX: x, clientY: y, insert: meta }) : false;
  d.ghost?.classList.toggle('is-refused', !ok);
  d.el.style.cursor = ok ? 'copy' : 'no-drop';
}

/** ⌘ während des Ziehens umschalten (Einfügen/Überschreiben sofort sichtbar), Esc bricht ab. */
function onKey(e: KeyboardEvent): void {
  const d = pd;
  if (!d?.started) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    endPointer(false);
  } else if (e.key === 'Meta') {
    moveTo(d, d.last.x, d.last.y, e.type === 'keydown');
  }
}

function begin(d: PointerDrag): void {
  d.started = true;
  dragging = d.mediaId;
  try {
    d.el.setPointerCapture?.(d.pointerId);
  } catch {
    /* Zeiger schon weg: Ziehen läuft trotzdem über die Ereignisse am Element */
  }
  const g = document.createElement('div');
  g.className = 'mw-drag-ghost';
  g.setAttribute('aria-hidden', 'true');
  g.textContent = d.name;
  (d.el.closest('.werkstatt') ?? document.body).appendChild(g);
  d.ghost = g;
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
}

function endPointer(commit: boolean): void {
  const d = pd;
  pd = null;
  if (!d) return;
  dragging = null;
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('keyup', onKey, true);
  d.ghost?.remove();
  d.el.style.cursor = '';
  const t = d.current;
  if (!t) return;
  if (commit) t.h.current.drop({ mediaId: d.mediaId, clientX: d.last.x, clientY: d.last.y, insert: d.last.meta });
  else t.h.current.leave();
}

/** Bedienelemente im gezogenen Bereich (Auswahlliste, Info-Knopf) starten kein Ziehen. */
const startsDrag = (e: ReactPointerEvent<HTMLElement>): boolean =>
  e.button === 0 && !(e.target as HTMLElement).closest?.('select, input, textarea, [data-no-drag]');

/** Ereignisse für das ziehbare Element eines Mediums, je nach Weg. */
export function mediaDragSource(media: { id: string; name: string }, mode: DragMode): SourceProps {
  if (mode === 'html5') {
    return {
      draggable: true,
      onDragStart: (e) => {
        e.dataTransfer.setData(MEDIA_MIME, media.id);
        e.dataTransfer.effectAllowed = 'copy';
        dragging = media.id;
      },
      onDragEnd: () => {
        dragging = null;
        for (const t of targets) t.h.current.leave();
      },
    };
  }
  return {
    // Kein natives Ziehen (Text, Bild) neben dem eigenen.
    onDragStart: (e) => e.preventDefault(),
    onPointerDown: (e) => {
      if (pd || !startsDrag(e)) return;
      pd = {
        mediaId: media.id, name: media.name, el: e.currentTarget, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY,
        started: false, ghost: null, current: null, last: { x: e.clientX, y: e.clientY, meta: e.metaKey },
      };
    },
    onPointerMove: (e) => {
      const d = pd;
      if (!d || e.pointerId !== d.pointerId) return;
      if (!d.started) {
        if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_START_PX) return;
        begin(d);
      }
      moveTo(d, e.clientX, e.clientY, e.metaKey);
    },
    onPointerUp: (e) => {
      const d = pd;
      if (!d || e.pointerId !== d.pointerId) return;
      if (!d.started) {
        pd = null;
        return;
      }
      moveTo(d, e.clientX, e.clientY, e.metaKey);
      endPointer(true);
    },
    onPointerCancel: () => endPointer(false),
  };
}

/** Nur für Tests: alles zurücksetzen. */
export function resetMediaDragForTests(): void {
  endPointer(false);
  dragging = null;
  targets.clear();
}
