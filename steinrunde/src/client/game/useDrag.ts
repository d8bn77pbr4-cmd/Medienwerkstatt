import { useCallback, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { Target } from './workState.ts';
import { motionReduced } from '../store.ts';

export interface DragCallbacks {
  canDrag(id: number): boolean;
  accepts(id: number, target: Target): boolean;
  onStart(id: number): void;
  onDrop(id: number, target: Target | null, releasedAt: DOMRect): void;
  onTap(id: number): void;
}

/**
 * Pointer-based drag and drop for mouse, touch and pen. While dragging, nothing in React
 * re-renders: a floating copy of the tile follows the pointer via transform, and the drop caret
 * is positioned directly. Only the drop itself updates state (then FLIP animates the landing).
 */
export function useDrag(cb: DragCallbacks) {
  const cbRef = useRef(cb);
  cbRef.current = cb;

  return useCallback((e: React.PointerEvent<HTMLElement>, id: number) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = e.currentTarget;
    const pid = e.pointerId;
    const start = { x: e.clientX, y: e.clientY };
    const rect = el.getBoundingClientRect();
    const off = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const draggable = cbRef.current.canDrag(id);
    const calm = motionReduced();
    let x = start.x;
    let y = start.y;
    let lastX = x;
    let rot = 0;
    let dragging = false;
    let raf = 0;
    let overlay: HTMLElement | null = null;
    let caret: HTMLElement | null = null;
    let zoneEl: HTMLElement | null = null;
    let target: Target | null = null;

    const setZone = (z: HTMLElement | null) => {
      if (z === zoneEl) return;
      zoneEl?.classList.remove('drop-hover');
      zoneEl = z;
      zoneEl?.classList.add('drop-hover');
    };

    const frame = () => {
      if (!overlay) return;
      const vx = x - lastX;
      lastX = x;
      rot += ((calm ? 0 : Math.max(-10, Math.min(10, vx * 0.9))) - rot) * 0.22;
      overlay.style.transform = `translate3d(${x - off.x}px, ${y - off.y - 8}px, 0) rotate(${rot.toFixed(2)}deg) scale(1.12)`;
      const hit = hitTest(x, y, id);
      target = hit && cbRef.current.accepts(id, hit.target) ? hit.target : null;
      setZone(target ? hit!.zone : null);
      if (target && hit!.caret) {
        caret!.style.opacity = '1';
        caret!.style.transform = `translate3d(${hit!.caret.x}px, ${hit!.caret.y}px, 0)`;
        caret!.style.height = `${hit!.caret.h}px`;
      } else caret!.style.opacity = '0';
      raf = requestAnimationFrame(frame);
    };

    const begin = () => {
      dragging = true;
      overlay = el.cloneNode(true) as HTMLElement;
      overlay.removeAttribute('data-tid');
      overlay.removeAttribute('id');
      overlay.classList.add('tile-flying');
      overlay.classList.remove('selected', 'lifted');
      Object.assign(overlay.style, {
        position: 'fixed', left: '0', top: '0', margin: '0', width: `${rect.width}px`, height: `${rect.height}px`,
        zIndex: '1000', pointerEvents: 'none',
        transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
      });
      document.body.appendChild(overlay);
      caret = document.createElement('div');
      caret.className = 'drop-caret';
      document.body.appendChild(caret);
      document.body.classList.add('is-dragging');
      cbRef.current.onStart(id);
      navigator.vibrate?.(8);
      raf = requestAnimationFrame(frame);
    };

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      x = ev.clientX;
      y = ev.clientY;
      if (!dragging) {
        if (!draggable || Math.hypot(x - start.x, y - start.y) < 6) return;
        begin();
      }
      ev.preventDefault();
    };

    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      if (!dragging) {
        if (ev.type === 'pointerup') cbRef.current.onTap(id);
        return;
      }
      cancelAnimationFrame(raf);
      frame();
      cancelAnimationFrame(raf);
      const released = overlay!.getBoundingClientRect();
      const drop = ev.type === 'pointercancel' ? null : target;
      setZone(null);
      flushSync(() => cbRef.current.onDrop(id, drop, released));
      overlay!.remove();
      caret!.remove();
      document.body.classList.remove('is-dragging');
    };

    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }, []);
}

interface Hit {
  target: Target;
  zone: HTMLElement;
  caret: { x: number; y: number; h: number } | null;
}

/** Finds the drop zone under the pointer and the insertion index among its tiles. */
function hitTest(x: number, y: number, dragId: number): Hit | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const zone = el?.closest<HTMLElement>('[data-drop]');
  if (!zone) return null;
  const type = zone.dataset.drop;
  if (type === 'new') {
    return { target: { zone: 'new' }, zone, caret: null };
  }
  const tiles = [...zone.querySelectorAll<HTMLElement>('[data-tid]')].filter((t) => Number(t.dataset.tid) !== dragId);
  const rects = tiles.map((t) => t.getBoundingClientRect());
  let index = rects.length;
  let caret: Hit['caret'] = null;
  if (rects.length === 0) {
    const zr = zone.getBoundingClientRect();
    caret = { x: zr.left + 8, y: zr.top + 6, h: Math.max(24, zr.height - 12) };
    index = 0;
  } else {
    // rows: tiles whose vertical extent contains y; otherwise the nearest row
    let rowTop = rects[0].top;
    let best = Infinity;
    for (const r of rects) {
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < best) {
        best = d;
        rowTop = r.top;
      }
    }
    const inRow = rects.map((r, i) => ({ r, i })).filter(({ r }) => Math.abs(r.top - rowTop) < r.height / 2);
    const after = inRow.find(({ r }) => x < r.left + r.width / 2);
    if (after) {
      index = after.i;
      caret = { x: after.r.left - 3, y: after.r.top, h: after.r.height };
    } else {
      const last = inRow[inRow.length - 1];
      index = last.i + 1;
      caret = { x: last.r.right + 1, y: last.r.top, h: last.r.height };
    }
  }
  if (type === 'rack') return { target: { zone: 'rack', index }, zone, caret };
  if (type === 'set') return { target: { zone: 'set', key: zone.dataset.key!, index }, zone, caret };
  return null;
}
