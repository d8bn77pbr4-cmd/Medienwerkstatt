import { SlidersHorizontal } from 'lucide-react';
import { ADJUSTMENT_LABELS, defaultAdjustment } from '../../domain/bild/adjust';
import { activeLayer } from '../../domain/bild/doc';
import { useBild } from '../../state/bildStore';
import { setAdjustment } from './actions';
import { AdjustmentEditor } from './AdjustmentEditors';
import { useHistogram } from './histogram';

/** Bedienfeld „Eigenschaften“: Einstellungen der aktiven Einstellungsebene (Regler, Histogramm, Kurve). */
export function PropertiesPanel() {
  const doc = useBild((s) => s.doc);
  const l = doc ? activeLayer(doc) : null;
  const adj = l?.kind === 'adjustment' ? l : null;
  const hist = useHistogram(adj?.id ?? null);
  return (
    <section className="bild-panel bild-props" aria-labelledby="bild-props-h">
      <div className="bild-panel-head">
        <h2 id="bild-props-h" className="ws-h">
          <SlidersHorizontal aria-hidden="true" /> Eigenschaften
        </h2>
        {adj && (
          <button type="button" className="btn btn-small" onClick={() => setAdjustment(adj.id, defaultAdjustment(adj.adjustment.type), `reset:${adj.id}`)}>
            Zurücksetzen
          </button>
        )}
      </div>
      {adj ? (
        <>
          <p className="bild-props-title">{ADJUSTMENT_LABELS[adj.adjustment.type]}</p>
          <AdjustmentEditor value={adj.adjustment} onChange={(a) => setAdjustment(adj.id, a)} hist={hist} />
        </>
      ) : (
        <p className="bild-empty">Wähle eine Einstellungsebene, um sie hier zu ändern. Neue legst du mit dem Knopf „Neue Füll- oder Einstellungsebene“ im Bedienfeld „Ebenen“ oder über Bild › Korrekturen an.</p>
      )}
    </section>
  );
}
