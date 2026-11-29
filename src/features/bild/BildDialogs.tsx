import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ADJUSTMENT_LABELS, defaultAdjustment, isIdentity } from '../../domain/bild/adjust';
import { activeLayer } from '../../domain/bild/doc';
import type { Adjustment, AdjustmentType } from '../../domain/bild/types';
import { Sheet } from '../../shell/Sheet';
import { useBild } from '../../state/bildStore';
import { applyDirectAdjustment, featherSelection, growSelection } from './actions';
import { AdjustmentEditor } from './AdjustmentEditors';
import { useBildUi } from './bildUi';
import { useHistogram } from './histogram';
import { compositor, invalidate } from './runtime';

/** Direkte Korrektur (⌘L, ⌘M, ⌘U): Dialog mit Vorschau auf der aktiven Pixelebene; OK rechnet die Pixel um (mit Rückgängig). */
export function AdjustDialog({ type, onClose }: { type: AdjustmentType; onClose(): void }) {
  const [adj, setAdj] = useState<Adjustment>(() => defaultAdjustment(type));
  const doc = useBild((s) => s.doc);
  const layer = doc ? activeLayer(doc) : null;
  const hist = useHistogram(null);
  const layerId = layer?.id ?? null;
  const title = ADJUSTMENT_LABELS[type];
  // Vorschau: die Korrektur wirkt beim Zusammensetzen auf diese Ebene, ohne die Pixel zu ändern.
  useEffect(() => {
    if (!layerId) return;
    compositor().pending = isIdentity(adj) ? null : { layerId, adjustment: adj };
    invalidate();
  }, [adj, layerId]);
  useEffect(
    () => () => {
      compositor().pending = null;
      invalidate();
    },
    [],
  );
  const ok = () => {
    compositor().pending = null;
    if (!isIdentity(adj)) applyDirectAdjustment(adj);
    onClose();
  };
  return (
    <Sheet
      id="bild-adjust-h"
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={() => setAdj(defaultAdjustment(type))}>
            Zurücksetzen
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="btn btn-primary" onClick={ok} data-autofocus>
            OK
          </button>
        </>
      }
    >
      <p className="bild-hint">Wirkt direkt auf die Pixel der Ebene „{layer?.name}“{useBildUi.getState().selection ? ' innerhalb der Auswahl' : ''}. Als Einstellungsebene (Bild › Korrekturen) bleibt sie jederzeit änderbar.</p>
      <AdjustmentEditor value={adj} onChange={setAdj} hist={hist} />
    </Sheet>
  );
}

const SELECTION: Record<'feather' | 'grow' | 'shrink', { title: string; label: string; min: number; max: number; def: number }> = {
  feather: { title: 'Weiche Kante', label: 'Weichzeichnungsradius', min: 1, max: 250, def: 5 },
  grow: { title: 'Auswahl erweitern', label: 'Erweitern um', min: 1, max: 100, def: 5 },
  shrink: { title: 'Auswahl verkleinern', label: 'Verkleinern um', min: 1, max: 100, def: 5 },
};

/** Auswahl › Ändern › Weiche Kante (⇧F6), Erweitern, Verkleinern: ein Zahlenfeld in Pixeln. */
export function SelectionDialog({ kind, onClose }: { kind: 'feather' | 'grow' | 'shrink'; onClose(): void }) {
  const c = SELECTION[kind];
  const [v, setV] = useState(c.def);
  const id = useId();
  const valid = useMemo(() => Number.isFinite(v) && v >= c.min && v <= c.max, [v, c]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    if (kind === 'feather') featherSelection(v);
    else growSelection(v, kind === 'grow');
    onClose();
  };
  return (
    <Sheet
      id="bild-selection-h"
      title={c.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="bild-selection-form" className="btn btn-primary" disabled={!valid}>
            OK
          </button>
        </>
      }
    >
      <form id="bild-selection-form" noValidate onSubmit={submit}>
        <div className="bild-field">
          <label htmlFor={id}>{c.label}</label>
          <input id={id} type="number" min={c.min} max={c.max} step={1} value={v} data-autofocus onChange={(e) => setV(Number(e.target.value))} />
          <span className="bild-unit">px</span>
        </div>
        {!valid && (
          <p className="bild-hint" role="alert">
            Gib eine Zahl zwischen {c.min} und {c.max} ein.
          </p>
        )}
      </form>
    </Sheet>
  );
}
