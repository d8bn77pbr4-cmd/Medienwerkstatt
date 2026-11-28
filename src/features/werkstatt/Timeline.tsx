import { Eye, EyeOff, Lock, LockOpen, Maximize2, Volume2, VolumeX, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { keyTimes } from '../../domain/timeline/keyframes';
import { STYLE_LABEL, styleOf } from '../../domain/timeline/transitionStyles';
import { insertEdit } from '../../domain/timeline/ops';
import type { Clip, Sequence, Track, Transition } from '../../domain/timeline/types';
import { useProject } from '../../state/projectStore';
import { COMMANDS, sourceRange, type CommandCtx } from './commands';
import { applyDrop } from './effectsApply';
import { effectIdOf, effectsFor, isEffectId, type Effect } from './effectsCatalog';
import { planEffectDrop, samePlan as sameFxPlan, type EffectDropPlan } from './effectsDrop';
import { useLibrary } from './library';
import { tooltipFor } from './keymap';
import { useDropTarget, type DropPoint } from './mediaDrag';
import type { PlaybackEngine } from './playback';
import { formatTimecode } from './timecode';
import { drawTimeline, frameToX, layoutRows, rowsHeight, viewOf, zoomAround, type Row, type View } from './timelineCanvas';
import { planMediaDrop, samePlan, type DropPlan } from './timelineDrop';
import { useWerkstatt } from './uiStore';
import { useTimelinePointer, withPartners, type Preview } from './useTimelinePointer';

const seqEnd = (s: Sequence) => Math.max(0, ...s.clips.map((c) => c.start + c.duration));
const setTrack = (s: Sequence, id: string, patch: Partial<Track>): Sequence => ({ ...s, tracks: s.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });

/** Beschriftung eines Clips in der zugänglichen Liste. */
export function clipLabel(c: Clip, track: string, names: ReadonlyMap<string, string>, fps: number): string {
  const name = c.kind === 'title' ? `Titel „${c.title?.line1 || 'Titel'}“` : (c.mediaId && names.get(c.mediaId)) || 'Clip';
  const keyed = keyTimes(c).length ? ' · mit Keyframes' : '';
  return `${track} · ${name} · ${formatTimecode(c.start, fps)} bis ${formatTimecode(c.start + c.duration, fps)}${keyed}`;
}

/** „Überblendung V1 · 25 Bilder“ / „Ton-Blende A1 · 10 Bilder“. */
export const transitionLabel = (t: Transition, track: string): string =>
  `${t.kind === 'dissolve' ? (styleOf(t) === 'dissolve' ? 'Überblendung' : STYLE_LABEL[styleOf(t)]) : 'Ton-Blende'} ${track} · ${t.duration} Bilder`;

type Props = { engine: PlaybackEngine; ctx: CommandCtx };

/** Hinweis an der Ablage-Linie: Art, Spuren, Zeit, ⌘ und die Tastatur-Wege („,“ und „.“). */
function DropHint({ plan, x, width, tracks, fps }: { plan: DropPlan; x: number; width: number; tracks: string; fps: number }) {
  const insert = plan.mode === 'insert';
  return (
    <div className={`tl-drop-hint${x > width - 280 ? ' is-left' : ''}`} style={{ left: `${Math.round(x)}px` }} data-testid="drop-hint">
      <span className="tl-drop-main">
        {insert ? 'Einfügen' : 'Überschreiben'} · {tracks} · <span className="tc">{formatTimecode(plan.at, fps)}</span>
      </span>
      <span>{insert ? 'Späteres rückt nach rechts' : '⌘ beim Loslassen: Einfügen'} · Tastatur: „,“ Einfügen, „.“ Überschreiben</span>
    </div>
  );
}

/**
 * Timeline: Spurköpfe (DOM), Canvas-Zeichnung, zugängliche Clip-Liste. Abspielkopf und Schnitte springen (keine Animation).
 * Nimmt Medien aus der Bibliothek an: Spur und Zeit aus dem Zeiger (mit Einrasten), normal Überschreiben, mit ⌘ Einfügen.
 */
export function Timeline({ engine, ctx }: Props) {
  const seq = useProject((s) => s.seq)!;
  const media = useProject((s) => s.project?.media);
  const apply = useProject((s) => s.apply);
  const selection = useWerkstatt((s) => s.selection);
  const transitionSel = useWerkstatt((s) => s.transitionSel);
  const targets = useWerkstatt((s) => s.targets);
  const pxPerSec = useWerkstatt((s) => s.pxPerSec);
  const scroll = useWerkstatt((s) => s.scroll);
  const notice = useWerkstatt((s) => s.notice);
  const [width, setWidth] = useState(0);
  const [preview, setPreview] = useState<Preview>(null);
  const [drop, setDrop] = useState<DropPlan | null>(null);
  const dropRef = useRef<DropPlan | null>(null);
  /** Zielmarke beim Ziehen eines Effekts (Schnitt, Clip); Sound-Ziele laufen über `drop`. */
  const [fxTarget, setFxTarget] = useState<EffectDropPlan | null>(null);
  const fxRef = useRef<EffectDropPlan | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null);
  const setWrap = useCallback((el: HTMLDivElement | null) => {
    wrap.current = el;
    setWrapEl(el);
  }, []);
  const playhead = useRef(engine.frame);
  const space = useRef(false);
  const raf = useRef(0);

  const names = useMemo(() => new Map((media ?? []).map((m) => [m.id, m.name])), [media]);
  const shown = preview?.seq ?? seq;
  const rows = useMemo(() => layoutRows(shown.tracks), [shown.tracks]);
  const view = useMemo(() => viewOf(pxPerSec, seq.fps, scroll), [pxPerSec, seq.fps, scroll]);
  const height = rowsHeight(rows);
  const snapAt = preview?.snapAt ?? drop?.snapAt ?? null;
  const latest = useRef({ shown, rows, view, width, height, selection, transitionSel, snapAt, names, seq, drop });
  latest.current = { shown, rows, view, width, height, selection, transitionSel, snapAt, names, seq, drop };

  const draw = useCallback(() => {
    raf.current = 0;
    const c = canvas.current;
    const l = latest.current;
    if (!c || l.width <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const [w, h] = [Math.round(l.width * dpr), Math.round(l.height * dpr)];
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTimeline(g, {
      seq: l.shown, rows: l.rows, view: l.view, width: l.width, height: l.height, playhead: playhead.current,
      selection: new Set(l.selection), selectedTransition: l.transitionSel, names: l.names, snapAt: l.snapAt, fontFamily: getComputedStyle(c).fontFamily,
      drop: l.drop,
    });
  }, []);
  const requestDraw = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(draw);
  }, [draw]);
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    },
    [],
  );

  useEffect(requestDraw, [requestDraw, shown, rows, view, width, selection, transitionSel, preview, names, drop]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const w = Math.floor(el.clientWidth);
      setWidth(w);
      useWerkstatt.getState().setTimelineWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Abspielkopf: zeichnen, bei Wiedergabe seitenweise mitlaufen (springt, gleitet nicht).
  useEffect(
    () =>
      engine.onFrame((f) => {
        playhead.current = f;
        const l = latest.current;
        if (engine.isPlaying && l.width > 0 && frameToX(f, l.view) > l.width - 16) useWerkstatt.getState().setScroll(f);
        requestDraw();
      }),
    [engine, requestDraw],
  );

  // Leertaste gedrückt halten + ziehen = Hand.
  useEffect(() => {
    const down = (e: KeyboardEvent) => e.key === ' ' && (space.current = true);
    const up = (e: KeyboardEvent) => e.key === ' ' && (space.current = false);
    const reset = () => (space.current = false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
    };
  }, []);

  // Mausrad: waagerecht blättern, mit ⌘/Strg um den Zeiger zoomen.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const ui = useWerkstatt.getState();
      const fps = latest.current.seq.fps;
      if (e.metaKey || e.ctrlKey) {
        const z = zoomAround(ui.pxPerSec, ui.scroll, e.deltaY < 0 ? 1.25 : 0.8, e.clientX - c.getBoundingClientRect().left, fps);
        ui.setZoom(z.pxPerSec, z.scroll);
      } else {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        ui.setScroll(ui.scroll + d / (ui.pxPerSec / fps));
      }
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);

  const pointer = useTimelinePointer(
    () => ({ seq: latest.current.seq, rows: latest.current.rows, view: latest.current.view, playhead: playhead.current }),
    (f) => {
      engine.pause();
      engine.seek(f);
    },
    setPreview,
    () => space.current,
  );

  // Ablegen aus der Medienbibliothek: Plan an der Zeigerstelle; beim Loslassen genau ein Verlaufsschritt.
  const planAt = (p: DropPoint) => {
    const media = useProject.getState().project?.media.find((m) => m.id === p.mediaId);
    const c = canvas.current;
    if (!media || !c) return null;
    const r = c.getBoundingClientRect();
    const ui = useWerkstatt.getState();
    const l = latest.current;
    const range = sourceRange(media, ctx.source);
    const plan = planMediaDrop({
      seq: l.seq, rows: l.rows, view: l.view, x: p.clientX - r.left, y: p.clientY - r.top, media, ...range,
      insert: p.insert, snapping: ui.snapping, playhead: playhead.current, uiTargets: ui.targets,
    });
    return plan && { plan, media, range };
  };
  const showDrop = (plan: DropPlan | null) => {
    if (samePlan(dropRef.current, plan)) return;
    dropRef.current = plan;
    setDrop(plan);
  };
  const effectOf = (dragId: string): Effect | undefined => effectsFor(useLibrary.getState().entries).find((e) => e.id === effectIdOf(dragId));
  const planFxAt = (p: DropPoint) => {
    const effect = effectOf(p.mediaId);
    const c = canvas.current;
    if (!effect || !c) return null;
    const r = c.getBoundingClientRect();
    const ui = useWerkstatt.getState();
    const l = latest.current;
    const plan = planEffectDrop({
      seq: l.seq, rows: l.rows, view: l.view, x: p.clientX - r.left, y: p.clientY - r.top, effect, insert: p.insert,
      snapping: ui.snapping, playhead: playhead.current, uiTargets: ui.targets,
    });
    return plan && { plan, effect };
  };
  const showFx = (plan: EffectDropPlan | null) => {
    if (sameFxPlan(fxRef.current, plan)) return;
    fxRef.current = plan;
    setFxTarget(plan);
    showDrop(plan?.kind === 'sound' ? plan.plan : null);
  };
  useDropTarget(wrapEl, {
    over: (p) => {
      if (isEffectId(p.mediaId)) {
        const hit = planFxAt(p);
        showFx(hit?.plan ?? null);
        return !!hit;
      }
      const hit = planAt(p);
      showDrop(hit?.plan ?? null);
      return !!hit;
    },
    leave: () => {
      showFx(null);
      showDrop(null);
    },
    drop: (p) => {
      if (isEffectId(p.mediaId)) {
        const hit = planFxAt(p);
        showFx(null);
        showDrop(null);
        if (hit) void applyDrop(hit.effect, hit.plan);
        return;
      }
      const hit = planAt(p);
      showDrop(null);
      if (!hit) return;
      const { plan, media, range } = hit;
      if (useProject.getState().apply((s) => insertEdit(s, media, range.srcIn, range.srcOut, plan.at, plan.targets, plan.mode))) {
        useWerkstatt.getState().setActiveMonitor('program');
      }
    },
  });

  const listed = useMemo(() => {
    const order = new Map(rows.map((r, i) => [r.trackId, i]));
    return [...seq.clips].sort((a, b) => (order.get(a.trackId) ?? 0) - (order.get(b.trackId) ?? 0) || a.start - b.start);
  }, [seq.clips, rows]);
  const trackName = (id: string) => seq.tracks.find((t) => t.id === id)?.name ?? id;

  return (
    <section className="tl" aria-labelledby="tl-h">
      <div className="tl-bar">
        <h2 id="tl-h" className="ws-h">Timeline</h2>
        <span className="tl-seq">{seq.name}</span>
        <span className="tl-len">
          Länge <span className="tc" data-testid="seq-length">{formatTimecode(seqEnd(seq), seq.fps)}</span>
        </span>
        {notice && (
          <p className="tl-notice" role="status">
            {notice}
          </p>
        )}
        <span className="tl-zoom">
          <button type="button" className="icon-btn" aria-label="Herauszoomen" title={tooltipFor('zoom.out')} onClick={() => COMMANDS['zoom.out'](ctx)}>
            <ZoomOut aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn" aria-label="Hineinzoomen" title={tooltipFor('zoom.in')} onClick={() => COMMANDS['zoom.in'](ctx)}>
            <ZoomIn aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn" aria-label="Ganze Sequenz zeigen" title={tooltipFor('zoom.fit')} onClick={() => COMMANDS['zoom.fit'](ctx)}>
            <Maximize2 aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="tl-body">
        <div className="tl-heads" style={{ paddingTop: rows[0]?.y ?? 0 }}>
          {rows.map((r) => (
            <TrackHead key={r.trackId} row={r} target={targets[r.kind] === r.trackId} onChange={(patch) => apply((s) => setTrack(s, r.trackId, patch))} />
          ))}
        </div>
        <div className="tl-canvas" ref={setWrap}>
          <canvas
            ref={canvas}
            data-testid="timeline-canvas"
            aria-hidden="true"
            style={{ width: `${width}px`, height: `${height}px` }}
            {...pointer}
          />
          {fxTarget && fxTarget.kind !== 'sound' && <FxMark plan={fxTarget} rows={rows} view={view} seq={seq} />}
          {drop && (
            <DropHint
              plan={drop}
              x={frameToX(drop.at, view)}
              width={width}
              tracks={drop.trackIds.map(trackName).join(' + ')}
              fps={seq.fps}
            />
          )}
        </div>
      </div>
      <ul className="tl-clips" role="list" aria-label="Clips in der Timeline">
        {listed.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              aria-pressed={selection.includes(c.id)}
              onClick={(e) => {
                const ids = withPartners(seq, c.id, e.altKey);
                useWerkstatt.getState().select(ids, e.shiftKey ? 'add' : 'replace');
              }}
            >
              {clipLabel(c, trackName(c.trackId), names, seq.fps)}
            </button>
          </li>
        ))}
        {seq.transitions.map((t) => (
          <li key={t.id}>
            <button type="button" aria-pressed={transitionSel === t.id} onClick={() => useWerkstatt.getState().selectTransition(t.id)}>
              {transitionLabel(t, trackName(t.trackId))}
            </button>
          </li>
        ))}
        {listed.length === 0 && <li>Noch keine Clips. Lade einen Clip in die Quelle und füge ihn mit „,“ ein, oder ziehe ihn aus der Medienbibliothek hierher.</li>}
      </ul>
    </section>
  );
}

/** Zielmarke eines Effekts: senkrechter Balken am Schnitt oder Rahmen um den Clip. */
function FxMark({ plan, rows, view, seq }: { plan: Exclude<EffectDropPlan, { kind: 'sound' }>; rows: Row[]; view: View; seq: Sequence }) {
  const row = rows.find((r) => r.trackId === plan.trackId);
  if (!row) return null;
  if (plan.kind === 'cut') {
    return <div className="tl-fx-target tl-fx-cut" data-testid="fx-target" data-kind="cut" style={{ left: frameToX(plan.frame, view), top: row.y, height: row.h }} />;
  }
  const c = seq.clips.find((x) => x.id === plan.clipId);
  if (!c) return null;
  const x0 = frameToX(c.start, view);
  return <div className="tl-fx-target tl-fx-clip" data-testid="fx-target" data-kind="clip" style={{ left: x0, width: frameToX(c.start + c.duration, view) - x0, top: row.y, height: row.h }} />;
}

function TrackHead({ row, target, onChange }: { row: Row; target: boolean; onChange(p: Partial<Track>): void }) {
  const setTarget = useWerkstatt((s) => s.setTarget);
  const video = row.kind === 'video';
  return (
    <div className={`tl-head${target ? ' is-target' : ''}`} style={{ height: row.h }}>
      <span className="tl-name">{row.name}</span>
      <button
        type="button"
        className="tl-target"
        aria-pressed={target}
        aria-label={`Ziel ${row.name}`}
        title="Zielspur für Einfügen (,) und Überschreiben (.)"
        onClick={() => setTarget(row.kind, row.trackId)}
      >
        Ziel
      </button>
      <button type="button" className="tl-toggle" aria-pressed={row.locked} aria-label={`${row.name} sperren`} title="Spur sperren" onClick={() => onChange({ locked: !row.locked })}>
        {row.locked ? <Lock aria-hidden="true" /> : <LockOpen aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="tl-toggle"
        aria-pressed={row.muted}
        aria-label={video ? `${row.name} ausblenden` : `${row.name} stummschalten`}
        title={video ? 'Spur ausblenden (auch im Export)' : 'Spur stummschalten'}
        onClick={() => onChange({ muted: !row.muted })}
      >
        {video ? row.muted ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" /> : row.muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
      </button>
    </div>
  );
}
