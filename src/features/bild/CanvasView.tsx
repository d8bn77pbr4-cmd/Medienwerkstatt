import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { cssFontFamily } from '../../domain/render/titles';
import { commitText, cancelText } from './actions';
import { BildView } from './BildView';
import { useBildUi } from './bildUi';
import { compositor } from './runtime';
import { toScreen } from './view';

/** Eingabefeld für Text direkt auf der Arbeitsfläche (in Schrift, Größe, Farbe und Zoom der Ebene). */
function TextEditor() {
  const editing = useBildUi((s) => s.editing)!;
  const view = useBildUi((s) => s.view);
  const ref = useRef<HTMLTextAreaElement>(null);
  const d = editing.draft;
  const layout = compositor().layout(d);
  const z = view.zoom;
  const caret = Math.max(8, d.size * z * 0.6);
  const width = Math.max(caret * 2, layout.box.w * z + caret);
  const anchor = toScreen(view, { x: d.x, y: d.y });
  const left = d.align === 'center' ? anchor.x - width / 2 : d.align === 'right' ? anchor.x - width + caret : anchor.x;

  useLayoutEffect(() => {
    ref.current?.focus();
  }, [editing.layerId, editing.draft.id]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // ⌘↩ oder ↩ im Ziffernblock übernimmt, Esc verwirft (wie Photoshop).
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelText();
      return;
    }
    if (e.key === 'Enter' && (e.metaKey || e.nativeEvent.code === 'NumpadEnter')) {
      e.preventDefault();
      commitText();
    }
  };

  return (
    <textarea
      ref={ref}
      className="bild-text-edit"
      aria-label="Text eingeben (⌘↩ übernimmt, Esc bricht ab)"
      spellCheck={false}
      value={d.text}
      rows={Math.max(1, d.text.split('\n').length)}
      onChange={(e) => {
        const cur = useBildUi.getState().editing;
        if (cur) useBildUi.getState().setEditing({ ...cur, draft: { ...cur.draft, text: e.target.value } });
      }}
      onKeyDown={onKeyDown}
      style={{
        left,
        top: anchor.y,
        width,
        height: layout.box.h * z + 2,
        fontFamily: `${cssFontFamily(d.font)}, "Helvetica Neue", Helvetica, Arial, sans-serif`,
        fontSize: `${d.size * z}px`,
        fontWeight: d.bold ? 700 : 400,
        fontStyle: d.italic ? 'italic' : 'normal',
        lineHeight: d.lineHeight,
        textAlign: d.align,
        color: d.color,
      }}
    />
  );
}

/** Arbeitsfläche: zusammengesetztes Bild mit Zoom und Lage, Werkzeuge über Zeiger (siehe `BildView`). */
export function CanvasView() {
  const host = useRef<HTMLDivElement>(null);
  const editing = useBildUi((s) => s.editing !== null);
  useEffect(() => {
    if (!host.current) return;
    const v = new BildView(host.current);
    return () => v.dispose();
  }, []);
  return (
    <section className="bild-stage" aria-label="Arbeitsfläche" ref={host}>
      {editing && <TextEditor />}
    </section>
  );
}
