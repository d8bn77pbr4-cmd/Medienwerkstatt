import { useEffect, useRef, useState } from 'react';
import { peaksForView } from '../../domain/ton/pcm';
import { useTon } from '../../state/tonStore';
import * as act from './actions';
import { loaded, player } from './audio';
import { fmtTime } from './format';
import { useTonUi } from './tonUi';

const RULER_H = 24;
const COLORS = { bg: '#161618', grid: '#2c2c2e', text: '#98989d', wave: '#5aa0ff', waveSel: '#cfe2ff', selBg: 'rgba(122,162,255,0.22)', center: '#3a3a3c', cursor: '#ffd60a', marker: '#ff9f0a' };

/** Teilung der Zeitachse: kleinster „runder“ Schritt, der mindestens 70 px Platz lässt. */
function tickStep(spanSec: number, width: number): number {
  const target = (spanSec / Math.max(1, width)) * 70;
  for (const s of [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]) if (s >= target) return s;
  return 3600;
}

/**
 * Wellenform (Audition „Wellenform“): Min/Max-Spitzen je Pixel aus der zwischengespeicherten Pyramide, Zeitlineal oben,
 * Auswahl, Marken und Schreibmarke. Ziehen wählt aus, ein Klick setzt die Schreibmarke; Wheel scrollt, ⌘/Strg+Wheel zoomt.
 */
export function WaveView() {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 240 });
  const selection = useTonUi((s) => s.selection);
  const cursor = useTonUi((s) => s.cursor);
  const viewStart = useTonUi((s) => s.viewStart);
  const viewSpan = useTonUi((s) => s.viewSpan);
  const pcmRev = useTonUi((s) => s.pcmRev);
  const markers = useTon((s) => s.doc?.markers);
  const drag = useRef<{ anchor: number; moved: boolean; x0: number } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.max(100, Math.floor(el.clientWidth)), h: Math.max(120, Math.floor(el.clientHeight)) });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const timeAt = (clientX: number): number => {
    const r = canvas.current!.getBoundingClientRect();
    return viewStart + (Math.max(0, Math.min(r.width, clientX - r.left)) / r.width) * viewSpan;
  };

  useEffect(() => {
    const c = canvas.current;
    const l = loaded();
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { w, h } = size;
    const x = (t: number) => ((t - viewStart) / viewSpan) * w;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);
    // Lineal
    ctx.font = '11px -apple-system, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const step = tickStep(viewSpan, w);
    ctx.strokeStyle = COLORS.grid;
    ctx.fillStyle = COLORS.text;
    ctx.lineWidth = 1;
    for (let t = Math.ceil(viewStart / step) * step; t <= viewStart + viewSpan; t += step) {
      const px = Math.round(x(t)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(px, RULER_H - 6);
      ctx.lineTo(px, h);
      ctx.stroke();
      ctx.fillText(fmtTime(t, step < 1), px + 3, RULER_H / 2 - 2);
    }
    const mid = RULER_H + (h - RULER_H) / 2;
    ctx.strokeStyle = COLORS.center;
    ctx.beginPath();
    ctx.moveTo(0, mid + 0.5);
    ctx.lineTo(w, mid + 0.5);
    ctx.stroke();
    if (l) {
      const amp = (h - RULER_H) / 2 - 4;
      const { min, max } = peaksForView(l.peaks, l.pcm.sampleRate, viewStart, viewSpan, w);
      const selA = selection ? Math.floor(x(selection.start)) : 0;
      const selB = selection ? Math.ceil(x(selection.end)) : 0;
      if (selection) {
        ctx.fillStyle = COLORS.selBg;
        ctx.fillRect(selA, RULER_H, Math.max(1, selB - selA), h - RULER_H);
      }
      for (let px = 0; px < w; px++) {
        if (viewStart + (px / w) * viewSpan > l.duration) break;
        const top = mid - Math.max(min[px], max[px], 0.0008) * amp;
        const bot = mid - Math.min(min[px], max[px], -0.0008) * amp;
        ctx.fillStyle = selection && px >= selA && px < selB ? COLORS.waveSel : COLORS.wave;
        ctx.fillRect(px, top, 1, Math.max(1, bot - top));
      }
    }
    // Marken
    ctx.lineWidth = 1;
    for (const m of markers ?? []) {
      if (m.t < viewStart || m.t > viewStart + viewSpan) continue;
      const px = Math.round(x(m.t)) + 0.5;
      ctx.strokeStyle = COLORS.marker;
      ctx.beginPath();
      ctx.moveTo(px, RULER_H);
      ctx.lineTo(px, h);
      ctx.stroke();
      ctx.fillStyle = COLORS.marker;
      ctx.fillRect(px - 3, RULER_H - 5, 7, 5);
    }
    // Schreibmarke
    if (cursor >= viewStart && cursor <= viewStart + viewSpan) {
      const px = Math.round(x(cursor)) + 0.5;
      ctx.strokeStyle = COLORS.cursor;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }
  }, [size, selection, cursor, viewStart, viewSpan, pcmRev, markers]);

  // Beim Abspielen folgt die Schreibmarke der Wiedergabe; die Ansicht läuft mit.
  const playing = useTonUi((s) => s.playing);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const pos = player.position();
      const s = useTonUi.getState();
      const patch: Partial<typeof s> = { cursor: pos };
      if (pos > s.viewStart + s.viewSpan || pos < s.viewStart) patch.viewStart = Math.max(0, Math.min(Math.max(0, act.duration() - s.viewSpan), pos));
      s.set(patch);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  return (
    <div className="ton-wave" ref={box}>
      <canvas
        ref={canvas}
        data-testid="ton-canvas"
        role="img"
        aria-label="Wellenform. Ziehen wählt einen Bereich aus, ein Klick setzt die Schreibmarke."
        style={{ width: size.w, height: size.h }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !loaded()) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const t = timeAt(e.clientX);
          drag.current = { anchor: t, moved: false, x0: e.clientX };
          if (act.duration() > 0 && useTonUi.getState().playing) act.stop();
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!d.moved && Math.abs(e.clientX - d.x0) < 4) return;
          d.moved = true;
          const t = timeAt(e.clientX);
          const a = Math.max(0, Math.min(act.duration(), Math.min(d.anchor, t)));
          const b = Math.max(0, Math.min(act.duration(), Math.max(d.anchor, t)));
          useTonUi.getState().set({ selection: b - a > 0 ? { start: a, end: b } : null, cursor: a });
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d) return;
          e.currentTarget.releasePointerCapture?.(e.pointerId);
          if (d.moved) act.setSelection(useTonUi.getState().selection);
          else {
            act.setSelection(null);
            act.setCursor(timeAt(e.clientX));
          }
        }}
        onWheel={(e) => {
          if (e.metaKey || e.ctrlKey) {
            act.zoom(e.deltaY < 0 ? 0.8 : 1.25);
          } else {
            const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            act.scrollTo(useTonUi.getState().viewStart + (d / size.w) * viewSpan);
          }
        }}
      />
    </div>
  );
}
