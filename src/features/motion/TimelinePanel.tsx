import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, Unlock, Diamond, Timer } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { isAnimated, propAt, shiftLayer } from '../../domain/motion/eval';
import { KIND_LABEL, PROP_LABEL, PROP_UNIT, type MotionLayer, type MotionProp } from '../../domain/motion/types';
import { useMotion } from '../../state/motionStore';
import { editLayer, keyHere, moveKeyTo, setTime, shownProps, stopwatch } from './actions';
import { useMotionUi } from './motionUi';

const LABEL_W = 300;
const EDGE = 6;
const fmt = (v: number) => `${Math.round(v * 10) / 10}`.replace('.', ',');
/** „0:02“ für die Zeitleiste. */
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

type BarDrag = { id: string; mode: 'move' | 'in' | 'out'; x0: number; start: MotionLayer };

/** Zeitleiste unten: Lineal mit Zeitindikator, je Ebene eine Zeile mit Balken (verschieben, an den Rändern kürzen) und aufklappbaren Eigenschaftszeilen. */
export function TimelinePanel() {
  const doc = useMotion((s) => s.doc);
  const time = useMotionUi((s) => s.time);
  const selectedId = useMotionUi((s) => s.selectedId);
  const shown = useMotionUi((s) => s.shown);
  const selKeys = useMotionUi((s) => s.selKeys);
  const ruler = useRef<HTMLDivElement>(null);
  const [trackW, setTrackW] = useState(600);
  const barDrag = useRef<BarDrag | null>(null);
  const keyDrag = useRef<{ layerId: string; prop: MotionProp; t: number; x0: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = ruler.current;
    if (!el) return;
    const update = () => setTrackW(Math.max(120, el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!doc) return null;
  const ppf = trackW / doc.durationFrames;
  const frameAt = (clientX: number) => {
    const r = ruler.current!.getBoundingClientRect();
    return Math.floor((clientX - r.left) / ppf);
  };

  // Lineal: Teilstriche je Sekunde (bei engem Platz seltener).
  const stepSec = Math.max(1, Math.ceil(44 / (ppf * doc.fps)));
  const ticks: number[] = [];
  for (let s = 0; s * doc.fps < doc.durationFrames; s += stepSec) ticks.push(s);

  const scrub = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setTime(frameAt(e.clientX));
    useMotionUi.getState().setPlaying(false);
  };
  const scrubMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.buttons === 1) setTime(frameAt(e.clientX));
  };

  const barDown = (e: ReactPointerEvent<HTMLDivElement>, l: MotionLayer) => {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const mode = e.clientX - r.left <= EDGE ? 'in' : r.right - e.clientX <= EDGE ? 'out' : 'move';
    e.currentTarget.setPointerCapture?.(e.pointerId);
    useMotionUi.getState().select(l.id);
    barDrag.current = { id: l.id, mode, x0: e.clientX, start: l };
  };
  const barMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = barDrag.current;
    if (!d) return;
    const delta = Math.round((e.clientX - d.x0) / ppf);
    const s = d.start;
    editLayer(
      d.id,
      () => {
        if (d.mode === 'move') return shiftLayer(s, delta, doc.durationFrames);
        if (d.mode === 'in') return { ...s, inFrame: Math.min(s.outFrame - 1, Math.max(0, s.inFrame + delta)) };
        return { ...s, outFrame: Math.max(s.inFrame + 1, Math.min(doc.durationFrames, s.outFrame + delta)) };
      },
      `bar:${d.id}`,
    );
  };
  const barUp = () => {
    if (barDrag.current) useMotion.getState().endGesture();
    barDrag.current = null;
  };

  const keyDown = (e: ReactPointerEvent<HTMLButtonElement>, layerId: string, prop: MotionProp, t: number) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    keyDrag.current = { layerId, prop, t, x0: e.clientX, moved: false };
  };
  const keyMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = keyDrag.current;
    if (!d) return;
    const to = d.t + Math.round((e.clientX - d.x0) / ppf);
    if (to === d.t) return;
    d.moved = true;
    const landed = moveKeyTo(d.layerId, d.prop, d.t, to);
    if (landed !== d.t) {
      d.x0 += (landed - d.t) * ppf;
      d.t = landed;
      useMotionUi.getState().setSelKeys([{ layerId: d.layerId, prop: d.prop, t: landed }]);
    }
  };
  const keyUp = () => {
    if (keyDrag.current?.moved) useMotion.getState().endGesture();
    window.setTimeout(() => (keyDrag.current = null), 0);
  };
  const keyClick = (e: React.MouseEvent, layerId: string, prop: MotionProp, t: number) => {
    if (keyDrag.current?.moved) return;
    const ui = useMotionUi.getState();
    ui.select(layerId);
    const ref = { layerId, prop, t };
    const has = ui.selKeys.some((k) => k.layerId === layerId && k.prop === prop && k.t === t);
    ui.setSelKeys(e.shiftKey ? (has ? ui.selKeys.filter((k) => !(k.layerId === layerId && k.prop === prop && k.t === t)) : [...ui.selKeys, ref]) : [ref]);
  };

  const playX = (time + 0.5) * ppf;
  return (
    <section className="motion-tl" aria-label="Zeitleiste">
      <div className="motion-tl-inner">
      <div className="motion-tl-grid" style={{ gridTemplateColumns: `${LABEL_W}px minmax(0, 1fr)` }}>
        <div className="motion-tl-corner">
          <span className="tc" data-testid="motion-time" aria-live="off">
            {`${Math.floor(time / doc.fps)}:${String(time % doc.fps).padStart(2, '0')}`}
          </span>
          <span className="muted">
            Bild {time} von {doc.durationFrames - 1}
          </span>
        </div>
        <div
          ref={ruler}
          className="motion-ruler"
          role="slider"
          tabIndex={0}
          aria-label="Zeitindikator"
          aria-valuemin={0}
          aria-valuemax={doc.durationFrames - 1}
          aria-valuenow={time}
          aria-valuetext={`Bild ${time}`}
          data-testid="motion-ruler"
          onPointerDown={scrub}
          onPointerMove={scrubMove}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 10 : 1;
            if (e.key === 'ArrowLeft') setTime(time - step);
            else if (e.key === 'ArrowRight') setTime(time + step);
            else return;
            e.preventDefault();
          }}
        >
          {ticks.map((s) => (
            <span key={s} className="motion-tick" style={{ left: s * doc.fps * ppf }}>
              {clock(s)}
            </span>
          ))}
        </div>
      </div>
      <ul className="motion-rows" aria-label="Ebenen">
        {doc.layers.length === 0 && <li className="motion-empty muted">Noch keine Ebene. Lege oben einen Text, eine Form, eine Fläche oder ein Bild an.</li>}
        {doc.layers.map((l) => {
          const rows = shownProps(l, shown[l.id]);
          const open = shown[l.id] === 'all';
          const selected = selectedId === l.id;
          return (
            <li key={l.id} className={`motion-layer${selected ? ' is-selected' : ''}`}>
              <div className="motion-lrow" style={{ gridTemplateColumns: `${LABEL_W}px minmax(0, 1fr)` }}>
                <div className="motion-lhead">
                  <button type="button" className="motion-ibtn" aria-expanded={open || rows.length > 0} aria-label={`Eigenschaften von ${l.name}`} onClick={() => useMotionUi.getState().setShown(l.id, open ? null : 'all')}>
                    {open || rows.length > 0 ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                  </button>
                  <button type="button" className="motion-ibtn" aria-pressed={l.visible} aria-label={`Sichtbar: ${l.name}`} onClick={() => editLayer(l.id, (x) => ({ ...x, visible: !x.visible }), undefined, true)}>
                    {l.visible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                  </button>
                  <button type="button" className="motion-ibtn" aria-pressed={l.locked} aria-label={`Gesperrt: ${l.name}`} onClick={() => editLayer(l.id, (x) => ({ ...x, locked: !x.locked }), undefined, true)}>
                    {l.locked ? <Lock aria-hidden="true" /> : <Unlock aria-hidden="true" />}
                  </button>
                  <button type="button" className="motion-lname" aria-pressed={selected} onClick={() => useMotionUi.getState().select(l.id)}>
                    <span className="motion-kind">{KIND_LABEL[l.kind]}</span> {l.name}
                  </button>
                </div>
                <div className="motion-ltrack">
                  <div
                    className={`motion-bar is-${l.kind}${l.visible ? '' : ' is-hidden'}`}
                    data-testid={`motion-bar-${l.id}`}
                    title={`${l.name}: Bild ${l.inFrame} bis ${l.outFrame}`}
                    style={{ left: l.inFrame * ppf, width: Math.max(4, (l.outFrame - l.inFrame) * ppf) }}
                    onPointerDown={(e) => barDown(e, l)}
                    onPointerMove={barMove}
                    onPointerUp={barUp}
                    onPointerCancel={barUp}
                  />
                </div>
              </div>
              {rows.map((p) => {
                const animated = isAnimated(l, p);
                const ks = l.keyframes[p] ?? [];
                const atNow = ks.some((k) => k.t === time);
                return (
                  <div key={p} className="motion-lrow motion-prow" style={{ gridTemplateColumns: `${LABEL_W}px minmax(0, 1fr)` }}>
                    <div className="motion-lhead">
                      <button type="button" className="motion-ibtn" aria-pressed={animated} aria-label={`Stoppuhr ${PROP_LABEL[p]} (${l.name})`} title="Stoppuhr: Animation ein- oder ausschalten" onClick={() => stopwatch(l.id, p)}>
                        <Timer aria-hidden="true" />
                      </button>
                      <span className="motion-plabel">{PROP_LABEL[p]}</span>
                      <span className="tc motion-pval">
                        {fmt(propAt(l, p, time))} {PROP_UNIT[p]}
                      </span>
                      <button type="button" className="motion-ibtn" aria-pressed={atNow} aria-label={`Keyframe ${PROP_LABEL[p]} bei Zeitindikator (${l.name})`} title="Keyframe an der aktuellen Zeit setzen oder entfernen" onClick={() => keyHere(l.id, p)}>
                        <Diamond aria-hidden="true" />
                      </button>
                    </div>
                    <div className="motion-ltrack">
                      {ks.map((k) => {
                        const on = selKeys.some((s) => s.layerId === l.id && s.prop === p && s.t === k.t);
                        return (
                          <Fragment key={k.t}>
                            <button
                              type="button"
                              className={`motion-kf${on ? ' is-on' : ''}${k.ease === 'linear' ? '' : ' is-eased'}`}
                              style={{ left: (k.t + 0.5) * ppf }}
                              aria-pressed={on}
                              aria-label={`Keyframe ${PROP_LABEL[p]} bei Bild ${k.t} (${l.name})`}
                              onPointerDown={(e) => keyDown(e, l.id, p, k.t)}
                              onPointerMove={keyMove}
                              onPointerUp={keyUp}
                              onClick={(e) => keyClick(e, l.id, p, k.t)}
                            />
                          </Fragment>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </li>
          );
        })}
      </ul>
      <div className="motion-playhead" aria-hidden="true" style={{ left: LABEL_W + playX }} />
      </div>
    </section>
  );
}
