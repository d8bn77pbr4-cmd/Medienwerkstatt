import { Diamond, Timer } from 'lucide-react';
import type { ReactNode } from 'react';
import { isAnimated, propAt, propsOf } from '../../domain/motion/eval';
import { PRESETS } from '../../domain/motion/presets';
import { KIND_LABEL, PROP_LABEL, PROP_RANGE, PROP_UNIT, type MotionLayer, type MotionProp } from '../../domain/motion/types';
import { useMotion } from '../../state/motionStore';
import { applyPresetToSelected, editLayer, keyHere, setProp, stopwatch } from './actions';
import { useMotionUi } from './motionUi';

/** Zahl aus einem Eingabefeld (Komma erlaubt); leer oder ungültig: `null`. */
const parse = (s: string): number | null => {
  const n = Number(s.replace(',', '.'));
  return s.trim() === '' || !Number.isFinite(n) ? null : n;
};

function Num({ id, label, value, unit, min, onChange }: { id: string; label: string; value: number; unit?: string; min?: number; onChange(v: number): void }) {
  return (
    <div className="motion-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        step="any"
        min={min}
        value={Math.round(value * 100) / 100}
        onChange={(e) => {
          const v = parse(e.target.value);
          if (v !== null) onChange(v);
        }}
      />
      {unit && <span className="motion-unit">{unit}</span>}
    </div>
  );
}
function Color({ id, label, value, onChange }: { id: string; label: string; value: string; onChange(v: string): void }) {
  return (
    <div className="motion-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function LayerFields({ l }: { l: MotionLayer }) {
  const set = (patch: Partial<MotionLayer>, key: string) => editLayer(l.id, (x) => ({ ...x, ...patch }) as MotionLayer, `${key}:${l.id}`);
  return (
    <>
      <div className="motion-field">
        <label htmlFor="mp-name">Name</label>
        <input id="mp-name" type="text" maxLength={80} value={l.name} onChange={(e) => set({ name: e.target.value }, 'name')} />
      </div>
      {l.kind === 'text' && (
        <>
          <div className="motion-field is-block">
            <label htmlFor="mp-text">Text</label>
            <textarea id="mp-text" rows={3} maxLength={2000} value={l.text} onChange={(e) => set({ text: e.target.value }, 'text')} />
          </div>
          <Num id="mp-size" label="Schriftgröße" unit="px" min={1} value={l.size} onChange={(v) => set({ size: Math.max(1, v) }, 'size')} />
          <Color id="mp-color" label="Farbe" value={l.color} onChange={(v) => set({ color: v }, 'color')} />
          <div className="motion-field">
            <label htmlFor="mp-bold">Fett</label>
            <input id="mp-bold" type="checkbox" checked={l.bold} onChange={(e) => set({ bold: e.target.checked }, 'bold')} />
          </div>
        </>
      )}
      {l.kind === 'shape' && (
        <>
          <div className="motion-field">
            <label htmlFor="mp-shape">Form</label>
            <select id="mp-shape" value={l.shape} onChange={(e) => set({ shape: e.target.value === 'ellipse' ? 'ellipse' : 'rect' }, 'shape')}>
              <option value="rect">Rechteck</option>
              <option value="ellipse">Ellipse</option>
            </select>
          </div>
          <Num id="mp-w" label="Breite" unit="px" min={1} value={l.w} onChange={(v) => set({ w: Math.max(1, v) }, 'w')} />
          <Num id="mp-h" label="Höhe" unit="px" min={1} value={l.h} onChange={(v) => set({ h: Math.max(1, v) }, 'h')} />
          <Color id="mp-fill" label="Füllung" value={l.fill} onChange={(v) => set({ fill: v }, 'fill')} />
          <div className="motion-field">
            <label htmlFor="mp-stroke-on">Kontur</label>
            <input id="mp-stroke-on" type="checkbox" checked={l.stroke !== null} onChange={(e) => set({ stroke: e.target.checked ? '#ffffff' : null }, 'stroke')} />
            {l.stroke !== null && <input type="color" aria-label="Konturfarbe" value={l.stroke} onChange={(e) => set({ stroke: e.target.value }, 'stroke')} />}
          </div>
          {l.stroke !== null && <Num id="mp-sw" label="Konturstärke" unit="px" min={0} value={l.strokeWidth} onChange={(v) => set({ strokeWidth: Math.max(0, v) }, 'sw')} />}
          {l.shape === 'rect' && <Num id="mp-radius" label="Eckenradius" unit="px" min={0} value={l.radius} onChange={(v) => set({ radius: Math.max(0, v) }, 'radius')} />}
        </>
      )}
      {l.kind === 'solid' && (
        <>
          <Color id="mp-scolor" label="Farbe" value={l.color} onChange={(v) => set({ color: v }, 'color')} />
          <Num id="mp-sw2" label="Breite" unit="px" min={1} value={l.w} onChange={(v) => set({ w: Math.max(1, v) }, 'w')} />
          <Num id="mp-sh2" label="Höhe" unit="px" min={1} value={l.h} onChange={(v) => set({ h: Math.max(1, v) }, 'h')} />
        </>
      )}
      {l.kind === 'image' && (
        <>
          <Num id="mp-iw" label="Breite" unit="px" min={1} value={l.w} onChange={(v) => set({ w: Math.max(1, v) }, 'w')} />
          <Num id="mp-ih" label="Höhe" unit="px" min={1} value={l.h} onChange={(v) => set({ h: Math.max(1, v) }, 'h')} />
        </>
      )}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="motion-group" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** Eigenschaften der gewählten Ebene (Werte zur aktuellen Zeit; mit Stoppuhr werden Änderungen zu Keyframes) und Animationsvorlagen. */
export function PropertiesPanel() {
  const doc = useMotion((s) => s.doc);
  const selectedId = useMotionUi((s) => s.selectedId);
  const time = useMotionUi((s) => s.time);
  const layer = doc?.layers.find((l) => l.id === selectedId) ?? null;
  if (!doc) return null;

  if (!layer) {
    return (
      <aside className="motion-props" aria-label="Eigenschaften">
        <h2 className="motion-ptitle">Komposition</h2>
        <p className="muted" data-testid="motion-comp-info">
          {doc.width}×{doc.height} px · {doc.fps} fps · {doc.durationFrames} Bilder · Hintergrund {doc.background ?? 'transparent'}
        </p>
        <p className="muted">Wähle eine Ebene in der Zeitleiste oder im Bild, um sie zu bearbeiten.</p>
      </aside>
    );
  }
  const row = (p: MotionProp) => {
    const animated = isAnimated(layer, p);
    const { min, max } = PROP_RANGE[p];
    return (
      <div key={p} className="motion-field motion-prop">
        <button type="button" className="motion-ibtn" aria-pressed={animated} aria-label={`Stoppuhr ${PROP_LABEL[p]}`} title="Stoppuhr" onClick={() => stopwatch(layer.id, p)}>
          <Timer aria-hidden="true" />
        </button>
        <label htmlFor={`mp-${p}`}>{PROP_LABEL[p]}</label>
        <input
          id={`mp-${p}`}
          type="number"
          step={p === 'opacity' || p === 'chars' || p === 'scale' ? 1 : 'any'}
          min={min}
          max={max}
          value={Math.round(propAt(layer, p, time) * 100) / 100}
          data-testid={`motion-prop-${p}`}
          onChange={(e) => {
            const v = parse(e.target.value);
            if (v !== null) setProp(layer.id, p, v);
          }}
        />
        <span className="motion-unit">{PROP_UNIT[p]}</span>
        <button type="button" className="motion-ibtn" aria-pressed={(layer.keyframes[p] ?? []).some((k) => k.t === time)} aria-label={`Keyframe ${PROP_LABEL[p]} bei Zeitindikator`} onClick={() => keyHere(layer.id, p)}>
          <Diamond aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <aside className="motion-props" aria-label="Eigenschaften">
      <h2 className="motion-ptitle">
        {KIND_LABEL[layer.kind]}: {layer.name}
      </h2>
      <Group title="Ebene">
        <LayerFields l={layer} />
        <Num id="mp-in" label="Beginnt bei" unit="Bild" min={0} value={layer.inFrame} onChange={(v) => editLayer(layer.id, (x) => ({ ...x, inFrame: Math.round(Math.min(x.outFrame - 1, Math.max(0, v))) }), `in:${layer.id}`)} />
        <Num id="mp-out" label="Endet vor" unit="Bild" min={1} value={layer.outFrame} onChange={(v) => editLayer(layer.id, (x) => ({ ...x, outFrame: Math.round(Math.max(x.inFrame + 1, Math.min(doc.durationFrames, v))) }), `out:${layer.id}`)} />
      </Group>
      <Group title="Transformieren">{propsOf(layer).map(row)}</Group>
      <Group title="Animationsvorlagen">
        <p className="muted motion-hint">Legt Keyframes ab dem Zeitindikator an.</p>
        <div className="motion-presets">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className="btn btn-small" disabled={p.textOnly && layer.kind !== 'text'} title={p.textOnly && layer.kind !== 'text' ? 'Nur für Text' : undefined} onClick={() => applyPresetToSelected(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      </Group>
    </aside>
  );
}
