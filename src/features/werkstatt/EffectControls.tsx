import { ChevronLeft, ChevronRight, Diamond, Spline, Timer } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { EASES, PARAM_RANGE, sectionAt, staticValue, valueAt } from '../../domain/timeline/keyframes';
import { moveParamKeys, setKeysEase, setParamValue, startAnimation, stopAnimation, toggleKeyAt } from '../../domain/timeline/ops';
import type { AnimParam, Clip, Ease, Keyframe, Sequence } from '../../domain/timeline/types';
import { Sheet } from '../../shell/Sheet';
import { useProject } from '../../state/projectStore';
import { IntField, Slider } from './controls';
import { onKind, patchClip } from './inspectorParts';
import { formatTimecode } from './timecode';
import { useWerkstatt } from './uiStore';

/** Was die Effekteinstellungen vom Programm-Monitor brauchen (PlaybackEngine erfüllt das). */
export type PlayheadSource = { readonly frame: number; seek(frame: number): void; onFrame(cb: (frame: number) => void): () => unknown };

/** Eine Zeile: Parameter, Beschriftung (Premiere-Begriffe), Einheit und Regler-Spanne. */
export type ParamDef = { param: AnimParam; label: string; unit: string; min: number; max: number; step: number };

/** Zeilen je Sequenz (Position in Pixeln der Sequenz, ± Breite bzw. Höhe am Regler, weiter per Zahl). */
export function paramDefs(seq: Pick<Sequence, 'width' | 'height'>): Record<AnimParam, ParamDef> {
  return {
    scale: { param: 'scale', label: 'Skalierung', unit: '%', min: 0, max: 400, step: 0.1 },
    posX: { param: 'posX', label: 'Position X', unit: 'px', min: -seq.width, max: seq.width, step: 1 },
    posY: { param: 'posY', label: 'Position Y', unit: 'px', min: -seq.height, max: seq.height, step: 1 },
    rotation: { param: 'rotation', label: 'Drehung', unit: '°', min: -360, max: 360, step: 0.1 },
    opacity: { param: 'opacity', label: 'Deckkraft', unit: '%', min: 0, max: 100, step: 0.1 },
    volume: { param: 'volume', label: 'Pegel (Gain)', unit: 'dB', min: -60, max: 12, step: 0.1 },
    exposure: { param: 'exposure', label: 'Belichtung', unit: 'Blenden', min: -2, max: 2, step: 0.01 },
    contrast: { param: 'contrast', label: 'Kontrast', unit: '', min: -100, max: 100, step: 1 },
    saturation: { param: 'saturation', label: 'Sättigung', unit: '', min: -100, max: 100, step: 1 },
  };
}

/** Deutsche Bezeichnungen der Interpolation (Premiere/After Effects). */
export const EASE_LABEL: Record<Ease, string> = {
  linear: 'Linear',
  easeIn: 'Ease In (langsam ankommen)',
  easeOut: 'Ease Out (langsam losgehen)',
  easeInOut: 'Easy Ease (Ease In/Out)',
  hold: 'Halten',
};

const decimals = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);
const roundTo = (v: number, step: number) => Number(v.toFixed(decimals(step)));
/** „120,5 %“, „−3 dB“ (Komma, echtes Minus). */
export const formatValue = (d: ParamDef, v: number): string =>
  `${roundTo(v, d.step).toFixed(decimals(d.step)).replace('.', ',').replace('-', '−')}${d.unit ? ` ${d.unit}` : ''}`;

/** Lautstärke zeigt den Gesamtpegel (gainDb + Keyframe), alle anderen den Parameter selbst. */
const baseOf = (c: Clip, p: AnimParam) => (p === 'volume' ? c.gainDb : 0);

function usePlayhead(engine: PlayheadSource | null): number {
  const [f, setF] = useState(engine?.frame ?? 0);
  useEffect(() => {
    if (!engine) return;
    setF(engine.frame);
    const off = engine.onFrame(setF);
    return () => {
      off();
    };
  }, [engine]);
  return f;
}

const apply = (...a: Parameters<ReturnType<typeof useProject.getState>['apply']>) => useProject.getState().apply(...a);

type MenuAt = { x: number; y: number; clipId: string; back: HTMLElement | null };

/**
 * Reiter „Effekteinstellungen“ (Premiere: Effect Controls): Bewegung, Deckkraft, Lautstärke, Farbe. Je Zeile Stoppuhr
 * („Animation ein/aus“), Regler mit Zahl, Navigator ◀ ◆ ▶ und eine kleine Keyframe-Spur über die Clip-Dauer mit
 * Abspielkopf. Rauten lassen sich ziehen, wählen (⇧ fügt hinzu), mit ⌫ löschen, per Rechtsklick oder Menü auf eine
 * Interpolation setzen (F9 = Easy Ease). Klick zwischen zwei Rauten wählt den Abschnitt: der Regler setzt dann beide.
 */
export function EffectControls({ seq, clip, engine }: { seq: Sequence; clip: Clip; engine: PlayheadSource | null }) {
  const frame = usePlayhead(engine);
  const [confirm, setConfirm] = useState<{ clip: Clip; def: ParamDef } | null>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const kfSel = useWerkstatt((s) => s.kfSel);
  const defs = paramDefs(seq);
  const video = clip.kind === 'media' ? onKind(seq, clip, 'video') : null;
  const audio = clip.kind === 'media' ? onKind(seq, clip, 'audio') : null;
  const rowProps = { frame, engine, onOff: (c: Clip, def: ParamDef) => setConfirm({ clip: c, def }), onMenu: setMenu };
  const rows = (c: Clip, ps: AnimParam[]) => ps.map((p) => <ParamRow key={`${c.id}:${p}`} clip={c} def={defs[p]} {...rowProps} />);
  const menuEase = (() => {
    if (!menu || kfSel?.clipId !== menu.clipId) return null;
    const c = seq.clips.find((x) => x.id === menu.clipId);
    const eases = new Set(kfSel.keys.map((k) => c?.keyframes?.[k.param]?.find((x) => x.t === k.t)?.ease));
    return eases.size === 1 ? ([...eases][0] ?? null) : null;
  })();
  const closeMenu = () => {
    menu?.back?.focus();
    setMenu(null);
  };

  return (
    <div className="fx">
      {video && <ClipRuler seq={seq} clip={video} frame={frame} engine={engine} />}
      <h3 className="insp-sub">Bewegung</h3>
      {video ? rows(video, ['scale', 'posX', 'posY', 'rotation']) : <p className="insp-empty">{clip.kind === 'title' ? 'Titel verschiebst du im Reiter „Titel“.' : 'Dieser Clip hat kein Bild.'}</p>}
      <h3 className="insp-sub">Deckkraft</h3>
      {video ? rows(video, ['opacity']) : <p className="insp-empty">Nur für Bild-Clips.</p>}
      <h3 className="insp-sub">Lautstärke{audio && video && audio.id !== video.id ? ` (${seq.tracks.find((t) => t.id === audio.trackId)?.name ?? ''})` : ''}</h3>
      {audio ? (
        <>
          {rows(audio, ['volume'])}
          <div className="insp-grid">
            <IntField label="Blende ein (Bilder)" value={audio.fadeIn} min={0} max={audio.duration} onChange={(v) => patchClip(audio.id, { fadeIn: v }, 'fadeIn')} />
            <IntField label="Blende aus (Bilder)" value={audio.fadeOut} min={0} max={audio.duration} onChange={(v) => patchClip(audio.id, { fadeOut: v }, 'fadeOut')} />
          </div>
          <p className="insp-hint">Kurze Blenden an Tonschnitten verhindern Klicks.</p>
        </>
      ) : (
        <p className="insp-empty">{clip.kind === 'title' ? 'Titel haben keinen Ton.' : 'Dieser Clip hat keinen Ton.'}</p>
      )}
      <h3 className="insp-sub">Farbe</h3>
      {video ? (
        <>
          {rows(video, ['exposure', 'contrast', 'saturation'])}
          <p className="insp-hint">Weitere Regler (Lichter, Tiefen, Weißabgleich) im Reiter „Farbe“.</p>
        </>
      ) : (
        <p className="insp-empty">Nur für Bild-Clips.</p>
      )}
      {confirm && (
        <Sheet
          id="fx-off-h"
          title="Animation ausschalten?"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button type="button" className="btn" data-autofocus onClick={() => setConfirm(null)}>
                Abbrechen
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const { clip: c, def } = confirm;
                  const t = Math.min(c.duration, Math.max(0, frame - c.start));
                  apply((s) => stopAnimation(s, c.id, def.param, t));
                  useWerkstatt.getState().clearKeys();
                  setConfirm(null);
                }}
              >
                Keyframes löschen
              </button>
            </>
          }
        >
          <p>
            Alle Keyframes von „{confirm.def.label}“ werden gelöscht. Der Wert am Abspielkopf bleibt als fester Wert stehen. Rückgängig geht mit ⌘Z.
          </p>
        </Sheet>
      )}
      {menu && (
        <EaseMenu
          at={menu}
          current={menuEase}
          onClose={closeMenu}
          onPick={(ease) => {
            const sel = useWerkstatt.getState().kfSel;
            if (sel) apply((s) => setKeysEase(s, sel.clipId, sel.keys, ease));
            closeMenu();
          }}
        />
      )}
    </div>
  );
}

/** Zeitlineal des Clips: Anfang und Ende, Abspielkopf; Ziehen bewegt den Abspielkopf (Scrubben). */
function ClipRuler({ seq, clip, frame, engine }: { seq: Sequence; clip: Clip; frame: number; engine: PlayheadSource | null }) {
  const last = clip.start + Math.max(0, clip.duration - 1);
  return (
    <div className="fx-ruler">
      <input
        type="range"
        aria-label="Abspielkopf im Clip"
        aria-valuetext={formatTimecode(frame, seq.fps)}
        min={clip.start}
        max={last}
        step={1}
        value={Math.min(last, Math.max(clip.start, frame))}
        onChange={(e) => engine?.seek(Number(e.target.value))}
      />
      <div className="fx-ruler-tc">
        <span className="tc">{formatTimecode(clip.start, seq.fps)}</span>
        <span className="tc" aria-live="off">
          {formatTimecode(frame, seq.fps)}
        </span>
        <span className="tc">{formatTimecode(clip.start + clip.duration, seq.fps)}</span>
      </div>
    </div>
  );
}

type RowProps = {
  clip: Clip;
  def: ParamDef;
  frame: number;
  engine: PlayheadSource | null;
  onOff(c: Clip, def: ParamDef): void;
  onMenu(m: MenuAt): void;
};

function ParamRow({ clip, def, frame, engine, onOff, onMenu }: RowProps) {
  const p = def.param;
  const keys = clip.keyframes?.[p];
  const animated = !!keys?.length;
  const local = frame - clip.start;
  const inside = local >= 0 && local <= clip.duration;
  const t = Math.min(clip.duration, Math.max(0, local));
  const kfSel = useWerkstatt((s) => s.kfSel);
  const section = useWerkstatt((s) => s.kfSection);
  const mine =
    section && section.clipId === clip.id && section.param === p && keys?.some((k) => k.t === section.from) && keys.some((k) => k.t === section.to)
      ? section
      : null;
  const selected = kfSel?.clipId === clip.id ? kfSel.keys.filter((k) => k.param === p).map((k) => k.t) : [];
  const raw = mine ? keys!.find((k) => k.t === mine.from)!.v : animated ? valueAt(keys, t, 0) : staticValue(clip, p);
  const shown = roundTo(baseOf(clip, p) + raw, def.step);
  const atKey = animated && inside && keys!.some((k) => k.t === t);
  const prev = animated ? [...keys!].reverse().find((k) => k.t < local) : undefined;
  const next = animated ? keys!.find((k) => k.t > local) : undefined;
  const around = animated && inside ? sectionAt(keys, t) : null;
  const editable = !animated || !!mine || inside;
  const range = PARAM_RANGE[p];

  const setValue = (v: number) => {
    const target = mine ? { section: [mine.from, mine.to] as [number, number] } : { t };
    const gesture = `kf:${clip.id}:${p}:${mine ? `s${mine.from}` : animated ? t : 'fest'}`;
    apply(
      (s) => {
        const c = s.clips.find((x) => x.id === clip.id);
        return c ? setParamValue(s, clip.id, p, v - baseOf(c, p), target) : s;
      },
      { coalesce: gesture },
    );
  };
  const toggleKey = () => apply((s) => (animated ? toggleKeyAt(s, clip.id, p, t) : startAnimation(s, clip.id, p, t)));

  return (
    <div className={`fx-row${animated ? ' is-animated' : ''}`} role="group" aria-label={def.label}>
      <div className="fx-head">
        <button
          type="button"
          className="fx-watch"
          aria-pressed={animated}
          aria-label={`Animation ein/aus: ${def.label}`}
          title={animated ? 'Animation aus (löscht die Keyframes nach Rückfrage)' : 'Animation ein: setzt einen Keyframe am Abspielkopf'}
          onClick={() => (animated ? onOff(clip, def) : apply((s) => startAnimation(s, clip.id, p, t)))}
        >
          <Timer aria-hidden="true" />
        </button>
        <span className="fx-label">{def.label}</span>
        {around && (
          <button
            type="button"
            className="fx-sec"
            aria-pressed={!!mine}
            title="Abschnitt zwischen den beiden Keyframes um den Abspielkopf: der Regler setzt beide"
            onClick={() =>
              useWerkstatt.getState().selectSection(mine ? null : { clipId: clip.id, param: p, from: around[0].t, to: around[1].t })
            }
          >
            Abschnitt
          </button>
        )}
        <button
          type="button"
          className="fx-icon"
          aria-haspopup="menu"
          aria-label={`Interpolation der gewählten Keyframes: ${def.label}`}
          title="Interpolation (Rechtsklick auf eine Raute geht auch)"
          disabled={!selected.length}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onMenu({ x: r.left, y: r.bottom + 4, clipId: clip.id, back: e.currentTarget });
          }}
        >
          <Spline aria-hidden="true" />
        </button>
        <div className="fx-nav" role="group" aria-label={`Keyframe-Navigator ${def.label}`}>
          <button type="button" className="fx-icon" aria-label="Vorheriger Keyframe" disabled={!prev} onClick={() => prev && engine?.seek(clip.start + prev.t)}>
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`fx-icon fx-add${atKey ? ' is-on' : ''}`}
            aria-label={atKey ? 'Keyframe entfernen' : 'Keyframe hinzufügen'}
            title={atKey ? 'Keyframe entfernen' : 'Keyframe hinzufügen'}
            disabled={!inside}
            onClick={toggleKey}
          >
            <Diamond aria-hidden="true" />
          </button>
          <button type="button" className="fx-icon" aria-label="Nächster Keyframe" disabled={!next} onClick={() => next && engine?.seek(clip.start + next.t)}>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
      <Slider
        label={mine ? `${def.label} im Abschnitt` : def.label}
        min={def.min}
        max={def.max}
        numberMin={p === 'volume' ? -60 : range.min}
        numberMax={p === 'volume' ? 12 : range.max}
        step={def.step}
        unit={def.unit || undefined}
        numberInput
        disabled={!editable}
        value={shown}
        onChange={setValue}
      />
      {animated && !editable && <p className="insp-hint">Der Abspielkopf liegt außerhalb des Clips.</p>}
      {animated && (
        <KeyLane clip={clip} def={def} keys={keys!} playhead={inside ? local : null} selected={selected} section={mine} engine={engine} onMenu={onMenu} />
      )}
    </div>
  );
}

type LaneProps = {
  clip: Clip;
  def: ParamDef;
  keys: Keyframe[];
  playhead: number | null;
  selected: number[];
  section: { from: number; to: number } | null;
  engine: PlayheadSource | null;
  onMenu(m: MenuAt): void;
};

/** Keyframe-Spur über die Clip-Dauer (wie in Premieres Effekteinstellungen). */
function KeyLane({ clip, def, keys, playhead, selected, section, engine, onMenu }: LaneProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; applied: number; ts: number[]; moved: boolean; pxPerFrame: number } | null>(null);
  const dur = Math.max(1, clip.duration);
  const pct = (t: number) => `${(Math.min(dur, Math.max(0, t)) / dur) * 100}%`;
  const p = def.param;
  const ui = () => useWerkstatt.getState();
  const fps = useProject.getState().seq?.fps ?? 25;

  const onLaneDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !ref.current || (e.target as HTMLElement).closest('.kf-diamond')) return;
    const r = ref.current.getBoundingClientRect();
    const t = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))) * clip.duration);
    const sec = sectionAt(keys, t);
    if (sec) ui().selectSection({ clipId: clip.id, param: p, from: sec[0].t, to: sec[1].t });
    else {
      ui().clearKeys();
      engine?.seek(clip.start + Math.min(t, clip.duration - 1));
    }
  };
  const onKeyDown = (k: Keyframe) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !ref.current) return;
    e.stopPropagation();
    const ref1 = { param: p, t: k.t };
    if (e.shiftKey) {
      ui().selectKeys(clip.id, [ref1], 'toggle');
      return;
    }
    const isSel = selected.includes(k.t);
    if (!isSel) ui().selectKeys(clip.id, [ref1]);
    drag.current = { x: e.clientX, applied: 0, ts: isSel ? selected : [k.t], moved: false, pxPerFrame: ref.current.getBoundingClientRect().width / dur };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onKeyMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pxPerFrame <= 0) return;
    const want = Math.round((e.clientX - d.x) / d.pxPerFrame);
    if (want === d.applied) return;
    let moved = 0;
    apply(
      (s) => {
        const r = moveParamKeys(s, clip.id, p, d.ts, want - d.applied);
        moved = r.delta;
        return r.seq;
      },
      { coalesce: `kfdrag:${clip.id}:${p}` },
    );
    if (!moved) return;
    d.applied += moved;
    d.ts = d.ts.map((t) => t + moved);
    d.moved = true;
    ui().selectKeys(clip.id, d.ts.map((t) => ({ param: p, t })));
  };
  const onKeyUp = () => {
    if (drag.current?.moved) useProject.getState().endGesture();
    drag.current = null;
  };
  const onContext = (k: Keyframe) => (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (!selected.includes(k.t)) ui().selectKeys(clip.id, [{ param: p, t: k.t }]);
    onMenu({ x: e.clientX, y: e.clientY, clipId: clip.id, back: e.currentTarget });
  };

  return (
    <div className="kf-lane" ref={ref} role="group" aria-label={`Keyframes ${def.label}`} onPointerDown={onLaneDown}>
      {section && <div className="kf-section" style={{ left: pct(section.from), width: `calc(${pct(section.to)} - ${pct(section.from)})` }} aria-hidden="true" />}
      {playhead !== null && <div className="kf-playhead" style={{ left: pct(playhead) }} aria-hidden="true" />}
      {keys.map((k, i) => (
        <button
          // Index als Schlüssel: beim Ziehen ändert sich `t`, die Raute (und ihr Zeiger-Fang) bleibt dieselbe.
          key={i}
          type="button"
          className={`kf-diamond is-${k.ease}${selected.includes(k.t) ? ' is-selected' : ''}`}
          style={{ left: pct(k.t) }}
          aria-pressed={selected.includes(k.t)}
          aria-label={`Keyframe ${formatTimecode(clip.start + k.t, fps)}, ${formatValue(def, baseOf(clip, p) + k.v)}, ${EASE_LABEL[k.ease]}`}
          title={`${formatTimecode(clip.start + k.t, fps)} · ${formatValue(def, baseOf(clip, p) + k.v)} · ${EASE_LABEL[k.ease]}`}
          onPointerDown={onKeyDown(k)}
          onPointerMove={onKeyMove}
          onPointerUp={onKeyUp}
          onPointerCancel={onKeyUp}
          onClick={(e) => {
            // Tastatur (Eingabe/Leertaste): wählen; mit der Maus ist das schon beim Drücken passiert.
            if (e.detail === 0) ui().selectKeys(clip.id, [{ param: p, t: k.t }], e.shiftKey ? 'toggle' : 'replace');
          }}
          onDoubleClick={() => engine?.seek(clip.start + Math.min(k.t, clip.duration - 1))}
          onContextMenu={onContext(k)}
        />
      ))}
    </div>
  );
}

/** Kleines Menü für die Interpolation (Rechtsklick auf eine Raute oder Knopf in der Zeile). Esc schließt. */
function EaseMenu({ at, current, onPick, onClose }: { at: MenuAt; current: Ease | null; onPick(e: Ease): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.focus();
    const down = (e: globalThis.PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }
  };
  const left = Math.max(8, Math.min(at.x, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 236));
  return (
    <div className="fx-menu" role="menu" aria-label="Interpolation" ref={ref} style={{ left, top: at.y }} onKeyDown={onKey}>
      {EASES.map((e) => (
        <button key={e} type="button" role="menuitemradio" aria-checked={current === e} onClick={() => onPick(e)}>
          <span>{EASE_LABEL[e]}</span>
          {e === 'easeInOut' && <kbd>F9</kbd>}
        </button>
      ))}
    </div>
  );
}
