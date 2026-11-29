import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { CURVE_MAX_POINTS, channelHistogram, curveLut, normalizeCurve, type Histogram } from '../../domain/bild/adjust';
import type { Adjustment, Channel, CurvePoint, LevelsChannel } from '../../domain/bild/types';
import { useBild } from '../../state/bildStore';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const endGesture = () => useBild.getState().endGesture();

/** Regler mit Zahlenfeld (das Zahlenfeld ist die Tastatur-Alternative und für Screenreader beschriftet). */
function Slider({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange(v: number): void }) {
  const id = useId();
  const dec = step < 1 ? 2 : 0;
  return (
    <div className="bild-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={clamp(value, min, max)} onChange={(e) => onChange(Number(e.target.value))} />
      <input
        type="number"
        className="bild-field-num"
        aria-label={`${label}${unit ? ` in ${unit}` : ''}`}
        min={min}
        max={max}
        step={step}
        value={Number(value.toFixed(dec))}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange(clamp(v, min, max));
        }}
      />
    </div>
  );
}

const CHANNELS: { id: Channel; label: string }[] = [
  { id: 'rgb', label: 'RGB' },
  { id: 'r', label: 'Rot' },
  { id: 'g', label: 'Grün' },
  { id: 'b', label: 'Blau' },
];
const CHANNEL_COLOR: Record<Channel, string> = { rgb: '#c8c8cc', r: '#ff6a5f', g: '#5fd068', b: '#6aa6ff' };

function ChannelSelect({ value, onChange }: { value: Channel; onChange(c: Channel): void }) {
  const id = useId();
  return (
    <div className="bild-field">
      <label htmlFor={id}>Kanal</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as Channel)}>
        {CHANNELS.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Histogramm als Fläche in `ctx` (Breite 256 → `w`, Höhe `h`). */
function drawHist(ctx: CanvasRenderingContext2D, hist: Histogram | null, ch: Channel, w: number, h: number): void {
  if (!hist) return;
  const data = channelHistogram(hist, ch);
  ctx.fillStyle = 'rgba(200,200,204,0.35)';
  for (let i = 0; i < 256; i++) {
    const v = Math.min(1, data[i] / hist.max);
    if (v > 0) ctx.fillRect((i * w) / 256, h - v * h, Math.ceil(w / 256), v * h);
  }
}

// ---------- Tonwertkorrektur ----------

function LevelsGraph({ ch, hist, channel }: { ch: LevelsChannel; hist: Histogram | null; channel: Channel }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#1c1c1e';
    ctx.fillRect(0, 0, c.width, c.height);
    drawHist(ctx, hist, channel, c.width, c.height - 10);
    const mark = (x: number, col: string) => {
      const px = (x / 255) * c.width;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(px, c.height - 10);
      ctx.lineTo(px - 5, c.height);
      ctx.lineTo(px + 5, c.height);
      ctx.fill();
    };
    mark(ch.inBlack, '#000000');
    mark(ch.inBlack + (ch.inWhite - ch.inBlack) * (0.5 ** (1 / Math.max(0.1, ch.gamma))), '#8e8e93');
    mark(ch.inWhite, '#ffffff');
  }, [ch, hist, channel]);
  return <canvas ref={ref} className="bild-graph" width={256} height={72} role="img" aria-label={`Histogramm des Kanals ${CHANNELS.find((c) => c.id === channel)?.label} mit Schwarz-, Gamma- und Weißpunkt`} />;
}

function LevelsEditor({ value, onChange, hist }: { value: Extract<Adjustment, { type: 'levels' }>; onChange(a: Adjustment): void; hist: Histogram | null }) {
  const [channel, setChannel] = useState<Channel>('rgb');
  const ch = value[channel];
  const set = (patch: Partial<LevelsChannel>) => {
    const n = { ...ch, ...patch };
    n.inBlack = clamp(Math.round(n.inBlack), 0, 254);
    n.inWhite = clamp(Math.round(n.inWhite), n.inBlack + 1, 255);
    n.outBlack = clamp(Math.round(n.outBlack), 0, 255);
    n.outWhite = clamp(Math.round(n.outWhite), 0, 255);
    n.gamma = clamp(n.gamma, 0.1, 9.99);
    onChange({ ...value, [channel]: n });
  };
  return (
    <>
      <ChannelSelect value={channel} onChange={setChannel} />
      <LevelsGraph ch={ch} hist={hist} channel={channel} />
      <Slider label="Eingabe Schwarz" value={ch.inBlack} min={0} max={254} onChange={(v) => set({ inBlack: v })} />
      <Slider label="Gamma" value={ch.gamma} min={0.1} max={9.99} step={0.01} onChange={(v) => set({ gamma: v })} />
      <Slider label="Eingabe Weiß" value={ch.inWhite} min={1} max={255} onChange={(v) => set({ inWhite: v })} />
      <Slider label="Ausgabe Schwarz" value={ch.outBlack} min={0} max={255} onChange={(v) => set({ outBlack: v })} />
      <Slider label="Ausgabe Weiß" value={ch.outWhite} min={0} max={255} onChange={(v) => set({ outWhite: v })} />
    </>
  );
}

// ---------- Gradationskurven ----------

const SIZE = 256;
const HIT = 9;

function CurvesEditor({ value, onChange, hist }: { value: Extract<Adjustment, { type: 'curves' }>; onChange(a: Adjustment): void; hist: Histogram | null }) {
  const [channel, setChannel] = useState<Channel>('rgb');
  const [sel, setSel] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pts = value[channel];
  const live = useRef({ value, channel });
  live.current = { value, channel };
  const drag = useRef<number | null>(null);
  const selId = useId();

  const commit = (next: CurvePoint[]) => {
    const { value: v, channel: c } = live.current;
    onChange({ ...v, [c]: next });
  };

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.fillStyle = '#1c1c1e';
    ctx.fillRect(0, 0, SIZE, SIZE);
    drawHist(ctx, hist, channel, SIZE, SIZE);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      ctx.moveTo((i * SIZE) / 4 + 0.5, 0);
      ctx.lineTo((i * SIZE) / 4 + 0.5, SIZE);
      ctx.moveTo(0, (i * SIZE) / 4 + 0.5);
      ctx.lineTo(SIZE, (i * SIZE) / 4 + 0.5);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(0, SIZE);
    ctx.lineTo(SIZE, 0);
    ctx.stroke();
    const lut = curveLut(pts);
    ctx.strokeStyle = CHANNEL_COLOR[channel];
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x < 256; x++) {
      if (x) ctx.lineTo(x, SIZE - 1 - lut[x]);
      else ctx.moveTo(x, SIZE - 1 - lut[x]);
    }
    ctx.stroke();
    pts.forEach((p, i) => {
      ctx.fillStyle = i === sel ? CHANNEL_COLOR[channel] : '#1c1c1e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(p.x - 4, SIZE - 1 - p.y - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    });
  }, [pts, hist, channel, sel]);

  const toPoint = (e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number; outside: boolean } => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * SIZE;
    const py = ((e.clientY - r.top) / r.height) * SIZE;
    const slack = 14;
    return { x: clamp(Math.round(px), 0, 255), y: clamp(Math.round(SIZE - 1 - py), 0, 255), outside: px < -slack || px > SIZE + slack || py < -slack || py > SIZE + slack };
  };

  const move = (i: number, x: number, y: number) => {
    const cur = live.current.value[live.current.channel];
    const lo = i > 0 ? cur[i - 1].x + 1 : 0;
    const hi = i < cur.length - 1 ? cur[i + 1].x - 1 : 255;
    // Die Endpunkte bleiben an den Rändern der Eingabe (nur die Ausgabe ändert sich).
    const nx = i === 0 ? 0 : i === cur.length - 1 ? 255 : clamp(x, lo, hi);
    commit(cur.map((p, k) => (k === i ? { x: nx, y } : p)));
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const { x, y } = toPoint(e);
    // Fokus auf das Diagramm (Pfeiltasten, Entf); `preventDefault` unten unterdrückt sonst den Fokuswechsel.
    e.currentTarget.focus();
    const near = pts.findIndex((p) => Math.abs(p.x - x) <= HIT && Math.abs(p.y - y) <= HIT);
    if (near >= 0) {
      drag.current = near;
      setSel(near);
    } else if (pts.length < CURVE_MAX_POINTS) {
      // Klick auf die Kurve/ins Feld fügt einen Punkt hinzu.
      const next = normalizeCurve([...pts, { x, y }]);
      const i = next.findIndex((p) => p.x === x);
      commit(next);
      drag.current = i;
      setSel(i);
    } else return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const i = drag.current;
    if (i === null) return;
    const { x, y, outside } = toPoint(e);
    const cur = live.current.value[live.current.channel];
    // Über den Rand des Diagramms hinausziehen entfernt den Punkt (außer den beiden Endpunkten).
    if (outside && i > 0 && i < cur.length - 1) {
      commit(cur.filter((_, k) => k !== i));
      drag.current = null;
      setSel(Math.max(0, i - 1));
      return;
    }
    move(i, x, y);
  };
  const onUp = () => {
    drag.current = null;
    endGesture();
  };
  const remove = (i: number) => {
    if (i <= 0 || i >= pts.length - 1) return;
    commit(pts.filter((_, k) => k !== i));
    setSel(i - 1);
    endGesture();
  };
  const onKey = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const p = pts[sel];
    if (!p) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(sel);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(sel, p.x, clamp(p.y + (e.key === 'ArrowUp' ? step : -step), 0, 255));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      move(sel, p.x + (e.key === 'ArrowRight' ? step : -step), p.y);
    } else if (e.key === 'Tab') return;
    else if (e.key === '+') {
      e.preventDefault();
      addGap();
    }
  };
  const addGap = () => {
    if (pts.length >= CURVE_MAX_POINTS) return;
    let gap = 0;
    let best = -1;
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i].x - pts[i - 1].x;
      if (d > best) {
        best = d;
        gap = i - 1;
      }
    }
    const a = pts[gap];
    const b = pts[gap + 1];
    if (b.x - a.x < 2) return;
    const x = Math.round((a.x + b.x) / 2);
    const lut = curveLut(pts);
    commit(normalizeCurve([...pts, { x, y: lut[x] }]));
    setSel(gap + 1);
    endGesture();
  };
  const p = pts[Math.min(sel, pts.length - 1)];
  return (
    <>
      <ChannelSelect
        value={channel}
        onChange={(c) => {
          setChannel(c);
          setSel(0);
        }}
      />
      <canvas
        ref={canvas}
        className="bild-graph bild-curve"
        width={SIZE}
        height={SIZE}
        tabIndex={0}
        role="application"
        aria-label={`Gradationskurve, Kanal ${CHANNELS.find((c) => c.id === channel)?.label}, ${pts.length} Punkte. Klick fügt einen Punkt hinzu, Pfeiltasten verschieben den gewählten Punkt, Entf entfernt ihn.`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        onKeyUp={() => endGesture()}
      />
      <div className="bild-field">
        <label htmlFor={selId}>Punkt</label>
        <select id={selId} value={Math.min(sel, pts.length - 1)} onChange={(e) => setSel(Number(e.target.value))}>
          {pts.map((q, i) => (
            <option key={i} value={i}>
              {i + 1}: {q.x} → {q.y}
            </option>
          ))}
        </select>
      </div>
      {p && (
        <>
          <Slider label="Eingabe" value={p.x} min={0} max={255} onChange={(v) => move(Math.min(sel, pts.length - 1), v, p.y)} />
          <Slider label="Ausgabe" value={p.y} min={0} max={255} onChange={(v) => move(Math.min(sel, pts.length - 1), p.x, v)} />
        </>
      )}
      <div className="bild-field-row">
        <button type="button" className="btn btn-small" disabled={pts.length >= CURVE_MAX_POINTS} onClick={addGap}>
          Punkt hinzufügen
        </button>
        <button type="button" className="btn btn-small" disabled={sel <= 0 || sel >= pts.length - 1} onClick={() => remove(sel)}>
          Punkt entfernen
        </button>
        <span className="bild-hint">{pts.length} von {CURVE_MAX_POINTS} Punkten</span>
      </div>
    </>
  );
}

// ---------- übrige Korrekturen ----------

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  const id = useId();
  return (
    <div className="bild-field bild-field-check">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

/** Eigenschaften einer Korrektur (Bedienfeld „Eigenschaften“ und Dialog der direkten Korrektur). */
export function AdjustmentEditor({ value, onChange, hist }: { value: Adjustment; onChange(a: Adjustment): void; hist: Histogram | null }): ReactNode {
  let body: ReactNode = null;
  switch (value.type) {
    case 'brightnessContrast':
      body = (
        <>
          <Slider label="Helligkeit" value={value.brightness} min={-150} max={150} onChange={(brightness) => onChange({ ...value, brightness })} />
          <Slider label="Kontrast" value={value.contrast} min={-50} max={100} onChange={(contrast) => onChange({ ...value, contrast })} />
        </>
      );
      break;
    case 'levels':
      body = <LevelsEditor value={value} onChange={onChange} hist={hist} />;
      break;
    case 'curves':
      body = <CurvesEditor value={value} onChange={onChange} hist={hist} />;
      break;
    case 'hueSaturation':
      body = (
        <>
          <Slider label="Farbton" value={value.hue} min={value.colorize ? 0 : -180} max={value.colorize ? 360 : 180} onChange={(hue) => onChange({ ...value, hue })} />
          <Slider label="Sättigung" value={value.saturation} min={value.colorize ? 0 : -100} max={100} onChange={(saturation) => onChange({ ...value, saturation })} />
          <Slider label="Helligkeit" value={value.lightness} min={-100} max={100} onChange={(lightness) => onChange({ ...value, lightness })} />
          <Check
            label="Färben"
            checked={value.colorize}
            onChange={(colorize) => onChange({ ...value, colorize, hue: 0, saturation: colorize ? 25 : 0, lightness: 0 })}
          />
        </>
      );
      break;
    case 'blackWhite':
      body = (
        <>
          <Slider label="Rot" value={value.reds} min={-200} max={300} onChange={(reds) => onChange({ ...value, reds })} />
          <Slider label="Gelb" value={value.yellows} min={-200} max={300} onChange={(yellows) => onChange({ ...value, yellows })} />
          <Slider label="Grün" value={value.greens} min={-200} max={300} onChange={(greens) => onChange({ ...value, greens })} />
          <Slider label="Cyan" value={value.cyans} min={-200} max={300} onChange={(cyans) => onChange({ ...value, cyans })} />
          <Slider label="Blau" value={value.blues} min={-200} max={300} onChange={(blues) => onChange({ ...value, blues })} />
          <Slider label="Magenta" value={value.magentas} min={-200} max={300} onChange={(magentas) => onChange({ ...value, magentas })} />
        </>
      );
      break;
    case 'exposure':
      body = (
        <>
          <Slider label="Belichtung" value={value.exposure} min={-20} max={20} step={0.01} onChange={(exposure) => onChange({ ...value, exposure })} />
          <Slider label="Versatz" value={value.offset} min={-0.5} max={0.5} step={0.0001} onChange={(offset) => onChange({ ...value, offset })} />
          <Slider label="Gammakorrektur" value={value.gamma} min={0.01} max={9.99} step={0.01} onChange={(gamma) => onChange({ ...value, gamma })} />
        </>
      );
      break;
  }
  return (
    <div className="bild-adjust" onPointerUp={endGesture} onBlur={endGesture} onKeyUp={(e) => e.key.startsWith('Arrow') && endGesture()}>
      {body}
    </div>
  );
}
