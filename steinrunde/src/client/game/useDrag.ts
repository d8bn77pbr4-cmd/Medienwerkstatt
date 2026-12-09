import { useCallback, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { motionReduced } from '../store.ts';
import { cellAt, cellX, cellY, type Geo, type ZoneGeo } from './geometry.ts';
import { EASE, buzz, dropHint, hasHint, setHint } from './motion.ts';
import type { Side } from './layout.ts';
import type { Zone } from './PosTile.tsx';

export type DragSrc =
  | { kind: 'tile'; id: number; from: Zone }
  /** A whole set on the table (keeps its identity). */
  | { kind: 'set'; k: string; ids: number[]; grab: number }
  /** Several tiles (a selection or the tail of a set), dropped as one contiguous block. */
  | { kind: 'tiles'; ids: number[]; grab: number };

export type DropAt =
  | { zone: 'board'; r: number; c: number; side: Side }
  | { zone: 'rack'; slot: number; side: Side };

/** Where the drop marker goes: a box over `len` cells, or a caret before/after cell c. */
export interface Mark {
  zone: Zone;
  r: number;
  c: number;
  len: number;
  caret: Side | null;
  /** Would the set be valid after the drop (green) or not (red); null = no judgement. */
  ok?: boolean | null;
  /** The drop replaces a joker. */
  swap?: boolean;
}

export interface DragApi {
  canDrag(id: number, from: Zone): boolean;
  /** Several tiles that move together when this one is dragged (the selection), or null. */
  group(id: number): number[] | null;
  /** What a long press on this table tile lifts: the set from this tile on (from the first tile: the whole set). */
  liftSet(id: number): DragSrc | null;
  /** Marker for a drop at `at`, or null when the drop is not allowed there. */
  preview(src: DragSrc, at: DropAt): Mark | null;
  drop(src: DragSrc, at: DropAt): void;
  tap(id: number, from: Zone): void;
}

const LONG_PRESS = 380;
const grabIdxOf = (s: DragSrc): number => (s.kind === 'tile' ? 0 : Math.max(0, s.grab));
let active = false;

/**
 * Pointer drag and drop for mouse, touch and pen (ADR-005). While dragging, React does not render:
 * a floating copy follows the pointer via transform in requestAnimationFrame, the drop marker is
 * moved directly, and all geometry is read once at drag start. Only the drop updates state; the
 * tile then glides from the release point to its cell (enter hint).
 */
export function useDrag(api: DragApi, geo: Geo, rootRef: RefObject<HTMLElement | null>) {
  const apiRef = useRef(api);
  apiRef.current = api;

  return useCallback((e: React.PointerEvent<HTMLElement>, id: number, from: Zone) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || active) return;
    const srcEl = e.currentTarget;
    const touch = e.pointerType !== 'mouse';
    const pid = e.pointerId;
    const sx = e.clientX;
    const sy = e.clientY;
    let x = sx;
    let y = sy;
    const a = apiRef.current;
    const canTile = a.canDrag(id, from);
    const lift = from === 'board' ? a.liftSet(id) : null;
    const group = canTile ? a.group(id) : null;
    active = true;

    let src: DragSrc | null = null;
    let longTimer = 0;
    let raf = 0;
    let overlay: HTMLElement | null = null;
    let elems: HTMLElement[] = [];
    let items: { id: number; clone: HTMLElement; ox: number; oy: number }[] = [];
    let grabIdx = 0;
    let off = { x: 0, y: 0 };
    let srcTw = 1;
    let srcTh = 1;
    let scale = 1;
    let goal = 1;
    let board: ZoneGeo | null = null;
    let rack: ZoneGeo | null = null;
    let boardRect: DOMRect | null = null;
    let rackRect: DOMRect | null = null;
    let scrollTop = 0;
    let edgeSince = 0;
    let at: DropAt | null = null;
    let mark: Mark | null = null;
    let atKey = '';
    const calm = motionReduced();

    const hideMarks = () => {
      for (const g of [geo.board, geo.rack]) if (g?.mark) g.mark.style.opacity = '0';
    };

    const showMark = (m: Mark | null) => {
      hideMarks();
      if (!m) return;
      const g = m.zone === 'board' ? board : rack;
      if (!g?.mark) return;
      const s = g.mark.style;
      if (m.caret) {
        const cw = 4 / g.s;
        s.transform = `translate3d(${g.pad + (m.c + (m.caret === 'after' ? 1 : 0)) * g.cw - cw / 2}px, ${cellY(g, m.r)}px, 0)`;
        s.width = `${cw}px`;
      } else {
        s.transform = `translate3d(${cellX(g, m.c)}px, ${cellY(g, m.r)}px, 0)`;
        s.width = `${(m.len - 1) * g.cw + g.tw}px`;
      }
      s.height = `${g.th}px`;
      g.mark.classList.toggle('caret', !!m.caret);
      g.mark.classList.toggle('good', m.ok === true);
      g.mark.classList.toggle('bad', m.ok === false);
      g.mark.classList.toggle('swap', !!m.swap);
      s.opacity = '1';
    };

    const frame = () => {
      if (!overlay || !src) return;
      scale += (goal - scale) * (calm ? 1 : 0.28);
      const liftY = touch ? Math.min(30, srcTh * 0.45) : 0;
      const left = x - off.x * scale;
      const top = y - off.y * scale - liftY;
      overlay.style.transform = `translate3d(${left}px, ${top}px, 0) scale(${scale.toFixed(3)})`;

      // hit point: centre of the grabbed tile as it is drawn
      const gi = items[grabIdx];
      const hx = left + (gi.ox + srcTw / 2) * scale;
      const hy = top + (gi.oy + srcTh / 2) * scale;

      let next: DropAt | null = null;
      const bh = board && boardRect ? cellAt(board, boardRect, scrollTop, hx, hy) : null;
      if (bh) {
        next = src.kind === 'tile'
          ? { zone: 'board', r: bh.r, c: bh.c, side: bh.frac < 0.5 ? 'before' : 'after' }
          : { zone: 'board', r: bh.r, c: bh.c - src.grab, side: bh.frac < 0.5 ? 'before' : 'after' };
      } else {
        const rh = rack && rackRect ? cellAt(rack, rackRect, 0, hx, hy) : null;
        if (rh && rack) {
          const c = src.kind === 'tile' ? rh.c : Math.max(0, rh.c - src.grab);
          next = { zone: 'rack', slot: rh.r * rack.cols + c, side: rh.frac < 0.5 ? 'before' : 'after' };
        }
      }
      const key = next ? JSON.stringify(next) : '';
      if (key !== atKey) {
        atKey = key;
        at = next;
        mark = next ? apiRef.current.preview(src, next) : null;
        showMark(mark);
        if (next) goal = (next.zone === 'board' ? board!.tw * board!.s : rack!.tw) / srcTw;
      }

      // auto-scroll the table when the tile rests near its upper or lower edge
      if (board && boardRect && hx > boardRect.left && hx < boardRect.right) {
        const dir = hy < boardRect.top + 34 && hy > boardRect.top - 10 ? -1 : hy > boardRect.bottom - 34 && hy < boardRect.bottom ? 1 : 0;
        if (dir === 0) edgeSince = 0;
        else if (!edgeSince) edgeSince = performance.now();
        else if (performance.now() - edgeSince > 250) {
          board.el.scrollTop += dir * 9;
          const st = board.el.scrollTop;
          if (st !== scrollTop) {
            scrollTop = st;
            atKey = '';
          }
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const begin = (s: DragSrc) => {
      src = s;
      const root = rootRef.current;
      const ids = s.kind === 'tile' ? [s.id] : s.ids;
      elems = s.kind === 'tile'
        ? [srcEl]
        : ids.map((tid) => root?.querySelector<HTMLElement>(`[data-tid="${tid}"]`)).filter((el): el is HTMLElement => !!el);
      if (elems.length !== ids.length) {
        src = null;
        return end(false);
      }
      let rects = elems.map((el) => el.getBoundingClientRect());
      if (s.kind === 'tiles') {
        // a selection may come from everywhere: line the copies up as the block they will form
        const g = rects[Math.max(0, s.grab)];
        const step = g.width * 1.07;
        rects = rects.map((_, i) => new DOMRect(g.left + (i - s.grab) * step, g.top, g.width, g.height));
      }
      const box = {
        left: Math.min(...rects.map((r) => r.left)),
        top: Math.min(...rects.map((r) => r.top)),
        right: Math.max(...rects.map((r) => r.right)),
        bottom: Math.max(...rects.map((r) => r.bottom)),
      };
      srcTw = rects[grabIdxOf(s)].width;
      srcTh = rects[grabIdxOf(s)].height;
      overlay = document.createElement('div');
      overlay.className = `drag-overlay${s.kind === 'tile' ? '' : ' is-set'}`;
      Object.assign(overlay.style, {
        width: `${box.right - box.left}px`,
        height: `${box.bottom - box.top}px`,
        transform: `translate3d(${box.left}px, ${box.top}px, 0)`,
      });
      overlay.style.setProperty('--tw', `${srcTw}px`);
      overlay.style.setProperty('--th', `${srcTh}px`);
      items = elems.map((el, i) => {
        const clone = el.cloneNode(true) as HTMLElement;
        for (const attr of ['data-tid', 'data-zone', 'tabindex', 'role', 'aria-pressed', 'aria-label']) clone.removeAttribute(attr);
        clone.classList.remove('selected', 'can-drag', 'drawn');
        const ox = rects[i].left - box.left;
        const oy = rects[i].top - box.top;
        clone.style.transform = `translate3d(${ox}px, ${oy}px, 0)`;
        overlay!.appendChild(clone);
        return { id: ids[i], clone, ox, oy };
      });
      grabIdx = s.kind === 'tile' ? 0 : Math.max(0, s.grab);
      off = { x: sx - box.left, y: sy - box.top };
      document.body.appendChild(overlay);
      for (const el of elems) el.classList.add('ghost');
      board = geo.board;
      rack = geo.rack;
      boardRect = board?.el.getBoundingClientRect() ?? null;
      rackRect = rack?.el.getBoundingClientRect() ?? null;
      scrollTop = board?.el.scrollTop ?? 0;
      root?.classList.add('is-dragging', s.kind === 'tile' ? 'drag-tile' : 'drag-set');
      document.body.classList.add('is-dragging');
      if (s.kind !== 'tile') buzz(10);
      raf = requestAnimationFrame(frame);
    };

    const restore = () => {
      for (const el of elems) el.classList.remove('ghost');
      overlay?.remove();
      overlay = null;
    };

    function end(commit: boolean) {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      clearTimeout(longTimer);
      cancelAnimationFrame(raf);
      active = false;
      if (!src) return;
      hideMarks();
      geo.dragEndedAt = performance.now();
      rootRef.current?.classList.remove('is-dragging', 'drag-set', 'drag-tile');
      document.body.classList.remove('is-dragging');
      const s = src;
      const target = commit && at && mark ? at : null;
      const ids = items.map((it) => it.id);
      if (target) {
        items.forEach((it) => setHint(it.id, it.clone.getBoundingClientRect()));
        flushSync(() => apiRef.current.drop(s, target));
      }
      const moved = target !== null && ids.some((tid) => !hasHint(tid));
      ids.forEach(dropHint);
      if (moved || calm || !overlay || !elems[0]?.isConnected) return restore();
      // nothing changed: the copy flies back to where the tile still is
      const r0 = elems[0].getBoundingClientRect();
      const s1 = r0.width / srcTw;
      const back = `translate3d(${r0.left - items[0].ox * s1}px, ${r0.top - items[0].oy * s1}px, 0) scale(${s1.toFixed(3)})`;
      const anim = overlay.animate([{ transform: overlay.style.transform }, { transform: back }], { duration: 170, easing: EASE, fill: 'forwards' });
      anim.onfinish = restore;
      anim.oncancel = restore;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pid) return;
      x = ev.clientX;
      y = ev.clientY;
      if (!src && Math.hypot(x - sx, y - sy) > (touch ? 8 : 5)) {
        clearTimeout(longTimer);
        if (group && group.length > 1) begin({ kind: 'tiles', ids: group, grab: group.indexOf(id) });
        else if (canTile) begin({ kind: 'tile', id, from });
        else end(false);
      }
      if (src && ev.cancelable) ev.preventDefault();
    }
    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pid) return;
      if (!src) {
        end(false);
        apiRef.current.tap(id, from);
        return;
      }
      end(true);
    }
    function onCancel(ev: PointerEvent) {
      if (ev.pointerId === pid) end(false);
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') end(false);
    }

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    if (lift) {
      longTimer = window.setTimeout(() => {
        if (!src) begin(lift);
      }, LONG_PRESS);
    }
  }, [geo, rootRef]);
}
