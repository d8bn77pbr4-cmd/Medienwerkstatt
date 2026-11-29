import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEDIA_MIME, mediaDragSource, registerDropTarget, resetMediaDragForTests, type DropHandlers, type DropPoint } from '../../src/features/werkstatt/mediaDrag';

/** Ziel-Element mit fester Lage (jsdom rechnet kein Layout). */
function target(rect: { left: number; top: number; width: number; height: number }) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) }) as DOMRect;
  const seen: { over: DropPoint[]; drop: DropPoint[]; leave: number } = { over: [], drop: [], leave: 0 };
  const h: { current: DropHandlers } = {
    current: {
      over: (p) => (seen.over.push(p), true),
      leave: () => void seen.leave++,
      drop: (p) => void seen.drop.push(p),
    },
  };
  const off = registerDropTarget(el, h);
  return { el, seen, off };
}

/** Ein Zeiger-Ereignis, wie React es an die Handler gibt (nur die gelesenen Felder). */
const pe = (el: HTMLElement, x: number, y: number, o: Partial<{ metaKey: boolean; button: number; target: HTMLElement }> = {}) =>
  ({ button: 0, pointerId: 1, clientX: x, clientY: y, metaKey: false, currentTarget: el, target: el, ...o }) as never;

beforeEach(() => {
  document.body.innerHTML = '';
});
afterEach(() => resetMediaDragForTests());

describe('Ziehen per Zeiger (Tauri-Fenster)', () => {
  it('erst ab 4 px ein Ziehen; über dem Ziel over, ⌘ schaltet live auf Einfügen, Loslassen legt ab; Etikett verschwindet', () => {
    const tl = target({ left: 200, top: 300, width: 800, height: 200 });
    const src = document.createElement('div');
    document.body.appendChild(src);
    const s = mediaDragSource({ id: 'm1', name: 'clip.mov' }, 'pointer');
    s.onPointerDown!(pe(src, 10, 10));
    s.onPointerMove!(pe(src, 12, 11));
    expect(document.querySelector('.mw-drag-ghost')).toBeNull();
    s.onPointerMove!(pe(src, 300, 350));
    expect(document.querySelector('.mw-drag-ghost')?.textContent).toBe('clip.mov');
    expect(tl.seen.over.at(-1)).toEqual({ mediaId: 'm1', clientX: 300, clientY: 350, insert: false });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta' }));
    expect(tl.seen.over.at(-1)?.insert).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta' }));
    expect(tl.seen.over.at(-1)?.insert).toBe(false);
    s.onPointerUp!(pe(src, 320, 360, { metaKey: true }));
    expect(tl.seen.drop).toEqual([{ mediaId: 'm1', clientX: 320, clientY: 360, insert: true }]);
    expect(document.querySelector('.mw-drag-ghost')).toBeNull();
  });

  it('Verlassen des Ziels meldet leave; Esc bricht ab, nichts wird abgelegt', () => {
    const tl = target({ left: 200, top: 300, width: 800, height: 200 });
    const src = document.createElement('div');
    document.body.appendChild(src);
    const s = mediaDragSource({ id: 'm1', name: 'clip.mov' }, 'pointer');
    s.onPointerDown!(pe(src, 10, 10));
    s.onPointerMove!(pe(src, 300, 350));
    s.onPointerMove!(pe(src, 50, 50));
    expect(tl.seen.leave).toBe(1);
    s.onPointerMove!(pe(src, 300, 350));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(tl.seen.leave).toBe(2);
    s.onPointerUp!(pe(src, 300, 350));
    expect(tl.seen.drop).toEqual([]);
  });

  it('ein Klick (ohne Bewegung) ist kein Ziehen; Bedienelemente starten keins', () => {
    const tl = target({ left: 0, top: 0, width: 100, height: 100 });
    const src = document.createElement('div');
    const sel = document.createElement('select');
    src.appendChild(sel);
    document.body.appendChild(src);
    const s = mediaDragSource({ id: 'm1', name: 'clip.mov' }, 'pointer');
    s.onPointerDown!(pe(src, 10, 10));
    s.onPointerUp!(pe(src, 10, 10));
    s.onPointerDown!(pe(src, 10, 10, { target: sel }));
    s.onPointerMove!(pe(src, 60, 60));
    s.onPointerUp!(pe(src, 60, 60));
    expect(tl.seen.over).toEqual([]);
    expect(tl.seen.drop).toEqual([]);
  });
});

describe('HTML5 Drag & Drop (Browser) mit application/x-mw-media', () => {
  /** jsdom kennt kein DragEvent/DataTransfer: ein Ereignis mit einer kleinen DataTransfer-Nachbildung. */
  function dragEvent(type: string, data: Map<string, string>, o: { x?: number; y?: number; meta?: boolean } = {}) {
    const e = new Event(type, { bubbles: true, cancelable: true }) as Event & Record<string, unknown>;
    const dt = { types: [...data.keys()], getData: (k: string) => data.get(k) ?? '', dropEffect: 'none' };
    Object.assign(e, { dataTransfer: dt, clientX: o.x ?? 0, clientY: o.y ?? 0, metaKey: o.meta ?? false });
    return e as unknown as DragEvent & { dataTransfer: typeof dt };
  }

  it('dragstart setzt die Medien-ID unter dem eigenen MIME-Typ; Ziel nimmt an und legt mit ⌘ als Einfügen ab', () => {
    const tl = target({ left: 0, top: 0, width: 500, height: 200 });
    const s = mediaDragSource({ id: 'm7', name: 'b.mov' }, 'html5');
    expect(s.draggable).toBe(true);
    const data = new Map<string, string>();
    s.onDragStart({ dataTransfer: { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' } } as never);
    expect(data.get(MEDIA_MIME)).toBe('m7');
    const over = dragEvent('dragover', data, { x: 40, y: 50 });
    tl.el.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(over.dataTransfer.dropEffect).toBe('copy');
    expect(tl.seen.over.at(-1)).toEqual({ mediaId: 'm7', clientX: 40, clientY: 50, insert: false });
    const drop = dragEvent('drop', data, { x: 41, y: 50, meta: true });
    tl.el.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(tl.seen.drop).toEqual([{ mediaId: 'm7', clientX: 41, clientY: 50, insert: true }]);
  });

  it('fremde Ziehvorgänge (z. B. Dateien, Text) bleiben unberührt; abgelehnte Stelle: kein preventDefault', () => {
    const tl = target({ left: 0, top: 0, width: 500, height: 200 });
    const files = dragEvent('dragover', new Map([['Files', '']]), { x: 10, y: 10 });
    tl.el.dispatchEvent(files);
    expect(files.defaultPrevented).toBe(false);
    expect(tl.seen.over).toEqual([]);
    const no = vi.fn(() => false);
    const el = document.createElement('div');
    const off = registerDropTarget(el, { current: { over: no, leave: () => undefined, drop: () => undefined } });
    const s = mediaDragSource({ id: 'm7', name: 'b.mov' }, 'html5');
    const data = new Map<string, string>();
    s.onDragStart({ dataTransfer: { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' } } as never);
    const refused = dragEvent('dragover', data);
    el.dispatchEvent(refused);
    expect(no).toHaveBeenCalled();
    expect(refused.defaultPrevented).toBe(false);
    off();
    tl.off();
  });
});
