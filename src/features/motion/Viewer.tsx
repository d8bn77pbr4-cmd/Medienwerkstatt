import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { propAt, setPropAt } from '../../domain/motion/eval';
import { useMotion } from '../../state/motionStore';
import { editLayer, layerOf, setProp } from './actions';
import { useMotionUi } from './motionUi';
import { drawFrame, ensureImages, hitLayer, layerCorners } from './render';

type Drag =
  | { kind: 'move'; id: string; x0: number; y0: number; px: number; py: number }
  | { kind: 'scale'; id: string; d0: number; s0: number }
  | { kind: 'rotate'; id: string; a0: number; r0: number };

const MARGIN = 24;

/** Komposition: Canvas 2D in der Mitte, darüber Auswahlrahmen mit Griffen (Verschieben, Skalieren an den Ecken, Drehen am Kreis). */
export function Viewer() {
  const doc = useMotion((s) => s.doc);
  const dir = useMotion((s) => s.dir);
  const time = useMotionUi((s) => s.time);
  const selectedId = useMotionUi((s) => s.selectedId);
  const imagesRev = useMotionUi((s) => s.imagesRev);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const update = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fehlende Bilder nachladen, dann neu zeichnen.
  useEffect(() => {
    if (doc && dir) void ensureImages(dir, doc).then((loaded) => loaded && useMotionUi.getState().bumpImages());
  }, [doc, dir]);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx && doc) drawFrame(ctx, doc, time);
  }, [doc, time, imagesRev]);

  if (!doc) return null;
  const fit = Math.max(0.05, Math.min((box.w - MARGIN * 2) / doc.width, (box.h - MARGIN * 2) / doc.height));
  const shownW = Math.round(doc.width * fit);
  const shownH = Math.round(doc.height * fit);
  const layer = layerOf(selectedId);
  const active = layer && layer.visible && time >= layer.inFrame && time < layer.outFrame ? layer : null;
  const geo = active ? layerCorners(active, time) : null;

  /** Zeigerposition in Kompositionskoordinaten. */
  const toComp = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * doc.width, y: ((e.clientY - r.top) / r.height) * doc.height };
  };

  const begin = (e: ReactPointerEvent, d: Drag) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = d;
  };
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const p = toComp(e);
    const hit = hitLayer(doc, time, p.x, p.y);
    useMotionUi.getState().select(hit?.id ?? null);
    if (hit) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { kind: 'move', id: hit.id, x0: p.x, y0: p.y, px: propAt(hit, 'posX', time), py: propAt(hit, 'posY', time) };
    }
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const l = d ? layerOf(d.id) : null;
    if (!d || !l) return;
    const p = toComp(e);
    if (d.kind === 'move') {
      const nx = d.px + (p.x - d.x0);
      const ny = d.py + (p.y - d.y0);
      editLayer(d.id, (x) => setPropAt(setPropAt(x, 'posX', nx, time), 'posY', ny, time), `move:${d.id}`);
    } else if (d.kind === 'scale') {
      const pos = layerCorners(l, time).pos;
      const dist = Math.hypot(p.x - pos[0], p.y - pos[1]);
      setProp(d.id, 'scale', d.s0 * (dist / Math.max(1, d.d0)), `scale:${d.id}`);
    } else {
      const pos = layerCorners(l, time).pos;
      const a = (Math.atan2(p.y - pos[1], p.x - pos[0]) * 180) / Math.PI;
      let delta = a - d.a0;
      delta = ((((delta + 180) % 360) + 360) % 360) - 180;
      setProp(d.id, 'rotation', d.r0 + delta, `rot:${d.id}`);
    }
  };
  const onUp = () => {
    if (drag.current) useMotion.getState().endGesture();
    drag.current = null;
  };

  const handleSize = 9 / fit;
  return (
    <div className="motion-stage" ref={stage}>
      <div
        className={`motion-comp${doc.background === null ? ' is-transparent' : ''}`}
        style={{ width: shownW, height: shownH }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <canvas ref={canvas} className="motion-canvas" data-testid="motion-canvas" width={doc.width} height={doc.height} role="img" aria-label={`Komposition ${doc.width}×${doc.height}, Bild ${time}`} />
        {geo && active && (
          <svg className="motion-overlay" viewBox={`0 0 ${doc.width} ${doc.height}`} aria-hidden="true">
            <polygon points={geo.pts.map((q) => q.join(',')).join(' ')} className="motion-sel" strokeWidth={1.5 / fit} />
            {geo.pts.map((q, i) => (
              <rect
                key={i}
                className="motion-handle"
                x={q[0] - handleSize / 2}
                y={q[1] - handleSize / 2}
                width={handleSize}
                height={handleSize}
                onPointerDown={(e) => {
                  const p = toComp(e);
                  begin(e, { kind: 'scale', id: active.id, d0: Math.hypot(p.x - geo.pos[0], p.y - geo.pos[1]), s0: geo.scale });
                }}
              />
            ))}
            {(() => {
              // Drehgriff: über der Oberkante, in Richtung „oben“ der Ebene.
              const [a, b] = [geo.pts[0], geo.pts[1]];
              const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
              const ang = (geo.rot * Math.PI) / 180;
              const off = 28 / fit;
              const h = [mid[0] + Math.sin(ang) * off, mid[1] - Math.cos(ang) * off];
              return (
                <>
                  <line x1={mid[0]} y1={mid[1]} x2={h[0]} y2={h[1]} className="motion-sel" strokeWidth={1.5 / fit} />
                  <circle
                    className="motion-handle"
                    data-testid="motion-rotate"
                    cx={h[0]}
                    cy={h[1]}
                    r={handleSize * 0.65}
                    onPointerDown={(e) => {
                      const p = toComp(e);
                      begin(e, { kind: 'rotate', id: active.id, a0: (Math.atan2(p.y - geo.pos[1], p.x - geo.pos[0]) * 180) / Math.PI, r0: geo.rot });
                    }}
                  />
                </>
              );
            })()}
          </svg>
        )}
      </div>
    </div>
  );
}
