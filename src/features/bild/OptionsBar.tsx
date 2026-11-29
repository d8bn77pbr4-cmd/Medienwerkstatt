import { AlignCenter, AlignLeft, AlignRight, Bold, Check, Italic, X } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { activeLayer, BILD_FONTS } from '../../domain/bild/doc';
import type { MaskMode } from '../../domain/bild/mask';
import type { ShapeLayer, TextAlign, TextLayer } from '../../domain/bild/types';
import { useBild } from '../../state/bildStore';
import { stateSize, setSize } from '../../domain/bild/transform';
import { applyCrop, cancelCrop, cancelText, cancelTransform, commitText, commitTransform, setLayer, updateTransform } from './actions';
import { useBildUi, type TextOptions } from './bildUi';
import { centered } from './view';

/** Zahlenfeld mit sichtbarer Beschriftung (Werkstatt-Größe). */
function Num({ label, value, min, max, step = 1, unit, onChange, width = 56 }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange(v: number): void; width?: number }) {
  const id = useId();
  return (
    <span className="bild-opt">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={Math.round(value * 100) / 100}
        style={{ width }}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
        }}
      />
      {unit && <span className="bild-unit">{unit}</span>}
    </span>
  );
}

/** Regler 0–100 % mit Zahl. */
function Pct({ label, value, onChange, min = 1 }: { label: string; value: number; onChange(v: number): void; min?: number }) {
  const id = useId();
  return (
    <span className="bild-opt">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={100} value={Math.round(value * 100)} onChange={(e) => onChange(Number(e.target.value) / 100)} style={{ width: 80 }} />
      <span className="bild-unit tc">{Math.round(value * 100)} %</span>
    </span>
  );
}

function Toggle({ pressed, label, onClick, children }: { pressed: boolean; label: string; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" className="bild-seg" aria-pressed={pressed} aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}

const MODES: { id: MaskMode; label: string }[] = [
  { id: 'replace', label: 'Neu – neue Auswahl' },
  { id: 'add', label: 'Der Auswahl hinzufügen' },
  { id: 'subtract', label: 'Von Auswahl subtrahieren' },
  { id: 'intersect', label: 'Schnittmenge mit Auswahl' },
];

function SelectModes() {
  const mode = useBildUi((s) => s.selectMode);
  return (
    <span className="bild-group" role="group" aria-label="Auswahlmodus">
      {MODES.map((m) => (
        <Toggle key={m.id} pressed={mode === m.id} label={m.label} onClick={() => useBildUi.getState().setSelectMode(m.id)}>
          {m.id === 'replace' ? 'Neu' : m.id === 'add' ? '+' : m.id === 'subtract' ? '−' : '∩'}
        </Toggle>
      ))}
    </span>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return (
    <span className="bild-hint" title={typeof children === 'string' ? children : undefined}>
      {children}
    </span>
  );
}

function PaintOptions({ which }: { which: 'brush' | 'eraser' | 'stamp' }) {
  const o = useBildUi((s) => s[which]);
  const aligned = useBildUi((s) => s.stamp.aligned);
  const maskTarget = useBildUi((s) => s.maskTarget);
  const alignId = useId();
  const set = (patch: Partial<typeof o>) => useBildUi.getState().setPaint(which, patch);
  return (
    <>
      <Num label="Größe" value={o.size} min={1} max={1000} unit="px" onChange={(size) => set({ size })} />
      <Pct label="Härte" value={o.hardness} min={0} onChange={(hardness) => set({ hardness })} />
      <Pct label="Deckkraft" value={o.opacity} onChange={(opacity) => set({ opacity })} />
      {which !== 'stamp' && <Pct label="Fluss" value={(o as { flow: number }).flow} onChange={(flow) => set({ flow })} />}
      {which === 'stamp' ? (
        <>
          <span className="bild-opt">
            <input id={alignId} type="checkbox" checked={aligned} onChange={(e) => useBildUi.getState().set('stamp', { aligned: e.target.checked })} />
            <label htmlFor={alignId}>Ausgerichtet</label>
          </span>
          <Hint>⌥-Klick wählt die Quelle · dann malen</Hint>
        </>
      ) : (
        <Hint>
          [ ] Größe · ⇧-Klick: gerade Linie{maskTarget ? ` · auf der Maske: ${which === 'brush' ? 'Vordergrundfarbe als Grauwert (D/X: Schwarz/Weiß)' : 'Hintergrundfarbe als Grauwert'}` : ''}
        </Hint>
      )}
    </>
  );
}

/** Optionsleiste während „Frei transformieren“: Breite, Höhe und Winkel als Zahlen, Verhältnis halten, Übernehmen/Abbrechen. */
function TransformOptions() {
  const t = useBildUi((s) => s.transform);
  const keepId = useId();
  const angleId = useId();
  if (!t) return null;
  const z = stateSize(t.cur);
  return (
    <>
      <Num label="B" value={Math.round(z.w * 100) / 100} min={1} max={32000} step={1} unit="px" onChange={(w) => updateTransform(setSize(t.cur, 'w', w, t.keep))} />
      <Num label="H" value={Math.round(z.h * 100) / 100} min={1} max={32000} step={1} unit="px" onChange={(h) => updateTransform(setSize(t.cur, 'h', h, t.keep))} />
      <span className="bild-opt">
        <label htmlFor={angleId}>Winkel</label>
        <input
          id={angleId}
          type="number"
          min={-180}
          max={180}
          step={0.1}
          value={Math.round(z.angle * 100) / 100}
          style={{ width: 64 }}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) updateTransform({ ...t.cur, rot: Math.min(180, Math.max(-180, v)) });
          }}
        />
        <span className="bild-unit">°</span>
      </span>
      <span className="bild-opt">
        <input id={keepId} type="checkbox" checked={t.keep} onChange={(e) => useBildUi.getState().setTransform({ ...t, keep: e.target.checked })} />
        <label htmlFor={keepId}>Seitenverhältnis halten</label>
      </span>
      <button type="button" className="btn btn-small" onClick={() => commitTransform()} title="Transformation übernehmen (↩)">
        <Check aria-hidden="true" /> Übernehmen
      </button>
      <button type="button" className="btn btn-small" onClick={() => cancelTransform()} title="Abbrechen (Esc)">
        <X aria-hidden="true" /> Abbrechen
      </button>
      <Hint>Griffe ziehen: skalieren (⇧ kehrt „Seitenverhältnis“ um, ⌥ von der Mitte) · außerhalb ziehen: drehen (⇧ in 15°-Schritten) · innen: verschieben</Hint>
    </>
  );
}

/** Textoptionen: in Bearbeitung für den Entwurf, sonst für die aktive Textebene und neue Texte. */
function TextOptionsBar() {
  const t = useBildUi((s) => s.text);
  const editing = useBildUi((s) => s.editing);
  const doc = useBild((s) => s.doc);
  const al = doc ? activeLayer(doc) : null;
  const target: TextLayer | null = editing ? editing.draft : al?.kind === 'text' ? al : null;
  const cur: TextOptions = target ? { font: target.font, size: target.size, bold: target.bold, italic: target.italic, align: target.align, lineHeight: target.lineHeight } : t;
  const set = (patch: Partial<TextOptions>) => {
    const ui = useBildUi.getState();
    ui.set('text', patch);
    if (ui.editing) ui.setEditing({ ...ui.editing, draft: { ...ui.editing.draft, ...patch } });
    else if (al?.kind === 'text') setLayer(al.id, patch, 'Text bearbeiten');
  };
  const fontId = useId();
  const aligns: { id: TextAlign; label: string; icon: typeof AlignLeft }[] = [
    { id: 'left', label: 'Text linksbündig', icon: AlignLeft },
    { id: 'center', label: 'Text zentrieren', icon: AlignCenter },
    { id: 'right', label: 'Text rechtsbündig', icon: AlignRight },
  ];
  return (
    <>
      <span className="bild-opt">
        <label htmlFor={fontId}>Schrift</label>
        <select id={fontId} value={cur.font} onChange={(e) => set({ font: e.target.value })} style={{ width: 140 }}>
          {!(BILD_FONTS as readonly string[]).includes(cur.font) && <option value={cur.font}>{cur.font}</option>}
          {BILD_FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </span>
      <Num label="Größe" value={cur.size} min={1} max={2000} unit="px" onChange={(size) => set({ size })} />
      <span className="bild-group" role="group" aria-label="Schriftschnitt">
        <Toggle pressed={cur.bold} label="Fett" onClick={() => set({ bold: !cur.bold })}>
          <Bold aria-hidden="true" />
        </Toggle>
        <Toggle pressed={cur.italic} label="Kursiv" onClick={() => set({ italic: !cur.italic })}>
          <Italic aria-hidden="true" />
        </Toggle>
      </span>
      <span className="bild-group" role="group" aria-label="Ausrichtung">
        {aligns.map((a) => (
          <Toggle key={a.id} pressed={cur.align === a.id} label={a.label} onClick={() => set({ align: a.id })}>
            <a.icon aria-hidden="true" />
          </Toggle>
        ))}
      </span>
      <Num label="Zeilenabstand" value={cur.lineHeight} min={0.5} max={4} step={0.1} onChange={(lineHeight) => set({ lineHeight })} />
      {editing ? (
        <span className="bild-group">
          <button type="button" className="btn btn-small" onClick={() => commitText()} title="Übernehmen (⌘↩)">
            <Check aria-hidden="true" /> Übernehmen
          </button>
          <button type="button" className="btn btn-small" onClick={() => cancelText()} title="Abbrechen (Esc)">
            <X aria-hidden="true" /> Abbrechen
          </button>
        </span>
      ) : (
        <Hint>Klick ins Bild: neuer Text · Klick auf Text: bearbeiten · Farbe = Vordergrundfarbe</Hint>
      )}
    </>
  );
}

function ShapeOptions() {
  const kind = useBildUi((s) => s.shapeKind);
  const o = useBildUi((s) => s.shape);
  const doc = useBild((s) => s.doc);
  const al = doc ? activeLayer(doc) : null;
  const shape: ShapeLayer | null = al?.kind === 'shape' ? al : null;
  const strokeId = useId();
  const fillId = useId();
  const set = (patch: Partial<typeof o>) => {
    useBildUi.getState().set('shape', patch);
    if (!shape) return;
    const p: Partial<ShapeLayer> = {};
    if ('stroke' in patch) {
      p.stroke = patch.stroke ?? null;
      p.strokeWidth = patch.stroke ? o.strokeWidth : 0;
    }
    if (patch.strokeWidth !== undefined) p.strokeWidth = shape.stroke ? patch.strokeWidth : 0;
    if (patch.radius !== undefined && shape.shape === 'rect') p.radius = patch.radius;
    setLayer(shape.id, p, 'Form ändern', `form:${shape.id}`);
  };
  const stroke = shape ? shape.stroke : o.stroke;
  return (
    <>
      <span className="bild-group" role="group" aria-label="Form">
        <Toggle pressed={kind === 'rect'} label="Rechteck" onClick={() => useBildUi.setState({ shapeKind: 'rect' })}>
          Rechteck
        </Toggle>
        <Toggle pressed={kind === 'ellipse'} label="Ellipse" onClick={() => useBildUi.setState({ shapeKind: 'ellipse' })}>
          Ellipse
        </Toggle>
      </span>
      {shape && (
        <span className="bild-opt">
          <label htmlFor={fillId}>Füllung</label>
          <input id={fillId} type="color" value={shape.fill ?? '#000000'} onChange={(e) => setLayer(shape.id, { fill: e.target.value }, 'Form ändern', `form:${shape.id}`)} />
        </span>
      )}
      <span className="bild-opt">
        <input
          id={strokeId}
          type="checkbox"
          checked={!!stroke}
          onChange={(e) => set({ stroke: e.target.checked ? (stroke ?? useBildUi.getState().bg) : null })}
        />
        <label htmlFor={strokeId}>Kontur</label>
        {stroke && <input type="color" aria-label="Konturfarbe" value={stroke} onChange={(e) => set({ stroke: e.target.value })} />}
      </span>
      <Num label="Stärke" value={shape ? shape.strokeWidth || o.strokeWidth : o.strokeWidth} min={0} max={500} unit="px" onChange={(strokeWidth) => set({ strokeWidth })} />
      {kind === 'rect' && <Num label="Radius" value={shape?.shape === 'rect' ? shape.radius : o.radius} min={0} max={4000} unit="px" onChange={(radius) => set({ radius })} />}
      <Hint>Füllung neuer Formen = Vordergrundfarbe · ⇧ gleichseitig · ⌥ aus der Mitte</Hint>
    </>
  );
}

/** Optionsleiste über der Arbeitsfläche: Einstellungen des aktiven Werkzeugs (wie in Photoshop). */
export function OptionsBar() {
  const tool = useBildUi((s) => s.tool);
  const marquee = useBildUi((s) => s.marquee);
  const fillMode = useBildUi((s) => s.fillMode);
  const fill = useBildUi((s) => s.fill);
  const gradient = useBildUi((s) => s.gradient);
  const crop = useBildUi((s) => s.crop);
  const cropDelete = useBildUi((s) => s.cropDelete);
  const wand = useBildUi((s) => s.wand);
  const transforming = useBildUi((s) => s.transform !== null);
  const doc = useBild((s) => s.doc);
  const contigId = useId();
  const wandContigId = useId();
  const wandAllId = useId();
  const cropDelId = useId();
  let content: ReactNode = null;
  if (transforming) {
    return (
      <div className="bild-options" role="toolbar" aria-label="Werkzeugoptionen: Frei transformieren">
        <TransformOptions />
      </div>
    );
  }
  switch (tool) {
    case 'move':
      content = <Hint>Ziehen verschiebt die aktive Ebene (mit Auswahl: nur die ausgewählten Pixel) · Pfeiltasten 1 px, mit ⇧ 10 px · ⌘T Frei transformieren</Hint>;
      break;
    case 'marquee':
      content = (
        <>
          <SelectModes />
          <span className="bild-group" role="group" aria-label="Auswahlform">
            <Toggle pressed={marquee === 'rect'} label="Auswahlrechteck" onClick={() => useBildUi.setState({ marquee: 'rect' })}>
              Rechteck
            </Toggle>
            <Toggle pressed={marquee === 'ellipse'} label="Auswahlellipse" onClick={() => useBildUi.setState({ marquee: 'ellipse' })}>
              Ellipse
            </Toggle>
          </span>
          <Hint>⇧ vor dem Ziehen: hinzufügen, ⌥: abziehen · währenddessen ⇧ Quadrat bzw. Kreis, ⌥ aus der Mitte · ⌘D aufheben</Hint>
        </>
      );
      break;
    case 'lasso':
      content = (
        <>
          <SelectModes />
          <Hint>Frei um den Bereich ziehen; beim Loslassen schließt sich die Auswahl</Hint>
        </>
      );
      break;
    case 'wand':
      content = (
        <>
          <SelectModes />
          <Num label="Toleranz" value={wand.tolerance} min={0} max={255} onChange={(tolerance) => useBildUi.getState().set('wand', { tolerance })} />
          <span className="bild-opt">
            <input id={wandContigId} type="checkbox" checked={wand.contiguous} onChange={(e) => useBildUi.getState().set('wand', { contiguous: e.target.checked })} />
            <label htmlFor={wandContigId}>Benachbart</label>
          </span>
          <span className="bild-opt">
            <input id={wandAllId} type="checkbox" checked={wand.sampleAll} onChange={(e) => useBildUi.getState().set('wand', { sampleAll: e.target.checked })} />
            <label htmlFor={wandAllId}>Alle Ebenen aufnehmen</label>
          </span>
          <Hint>Klick wählt Bereiche ähnlicher Farbe · ⇧ hinzufügen · ⌥ abziehen</Hint>
        </>
      );
      break;
    case 'brush':
    case 'eraser':
    case 'stamp':
      content = <PaintOptions which={tool} />;
      break;
    case 'fill':
      content = (
        <>
          <span className="bild-group" role="group" aria-label="Werkzeug">
            <Toggle pressed={fillMode === 'fill'} label="Füllwerkzeug" onClick={() => useBildUi.setState({ fillMode: 'fill' })}>
              Füllen
            </Toggle>
            <Toggle pressed={fillMode === 'gradient'} label="Verlaufswerkzeug" onClick={() => useBildUi.setState({ fillMode: 'gradient' })}>
              Verlauf
            </Toggle>
          </span>
          {fillMode === 'fill' ? (
            <>
              <Num label="Toleranz" value={fill.tolerance} min={0} max={255} onChange={(tolerance) => useBildUi.getState().set('fill', { tolerance })} />
              <span className="bild-opt">
                <input id={contigId} type="checkbox" checked={fill.contiguous} onChange={(e) => useBildUi.getState().set('fill', { contiguous: e.target.checked })} />
                <label htmlFor={contigId}>Benachbart</label>
              </span>
              <Pct label="Deckkraft" value={fill.opacity} onChange={(opacity) => useBildUi.getState().set('fill', { opacity })} />
            </>
          ) : (
            <>
              <span className="bild-group" role="group" aria-label="Verlaufsart">
                <Toggle pressed={gradient.kind === 'linear'} label="Linearer Verlauf" onClick={() => useBildUi.getState().set('gradient', { kind: 'linear' })}>
                  Linear
                </Toggle>
                <Toggle pressed={gradient.kind === 'radial'} label="Radialer Verlauf" onClick={() => useBildUi.getState().set('gradient', { kind: 'radial' })}>
                  Radial
                </Toggle>
              </span>
              <Pct label="Deckkraft" value={gradient.opacity} onChange={(opacity) => useBildUi.getState().set('gradient', { opacity })} />
              <Hint>Von Vordergrund- zu Hintergrundfarbe ziehen · ⇧ in 45°-Schritten</Hint>
            </>
          )}
        </>
      );
      break;
    case 'text':
      content = <TextOptionsBar />;
      break;
    case 'shape':
      content = <ShapeOptions />;
      break;
    case 'crop':
      content = (
        <>
          {crop && (
            <span className="bild-opt tc" data-testid="crop-size">
              {Math.round(crop.w)} × {Math.round(crop.h)} px
            </span>
          )}
          <button type="button" className="btn btn-small" onClick={() => applyCrop()} title="Freistellen anwenden (↩)">
            <Check aria-hidden="true" /> Anwenden
          </button>
          <button type="button" className="btn btn-small" onClick={() => cancelCrop()} title="Zurücksetzen (Esc)">
            <X aria-hidden="true" /> Abbrechen
          </button>
          <span className="bild-opt">
            <input id={cropDelId} type="checkbox" checked={cropDelete} onChange={(e) => useBildUi.setState({ cropDelete: e.target.checked })} />
            <label htmlFor={cropDelId}>Ausgeschnittene Pixel löschen</label>
          </span>
          <Hint>Griffe ziehen oder neuen Rahmen aufziehen · ⇧ Seitenverhältnis · ↩ anwenden · Esc abbrechen</Hint>
        </>
      );
      break;
    case 'eyedropper':
      content = <Hint>Klick: Vordergrundfarbe aufnehmen · ⌥-Klick: Hintergrundfarbe</Hint>;
      break;
    case 'hand':
    case 'zoom':
      content = (
        <>
          <button type="button" className="btn btn-small" onClick={() => doc && useBildUi.getState().fit(doc)} title="Ganzes Bild (⌘0)">
            Ganzes Bild
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => doc && useBildUi.getState().setView(centered({ w: doc.width, h: doc.height }, useBildUi.getState().viewport, 1))}
            title="100 % (⌥⌘0)"
          >
            100 %
          </button>
          <Hint>{tool === 'zoom' ? 'Klick: einzoomen · ⌥-Klick: auszoomen · Doppelklick: 100 %' : 'Ziehen verschiebt die Ansicht · Leertaste halten: Hand in jedem Werkzeug'}</Hint>
        </>
      );
      break;
  }
  return (
    <div className="bild-options" role="toolbar" aria-label="Werkzeugoptionen">
      {content}
    </div>
  );
}
