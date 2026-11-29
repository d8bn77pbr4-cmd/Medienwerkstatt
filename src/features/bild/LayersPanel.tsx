import { Contrast, Copy, Eye, EyeOff, Layers, Lock, LockOpen, Plus, SlidersHorizontal, Trash2, VenetianMask } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ADJUSTMENT_LABELS, ADJUSTMENT_TYPES } from '../../domain/bild/adjust';
import { BLEND_MODES, isBlendMode } from '../../domain/bild/blend';
import { activeLayer, maskKey } from '../../domain/bild/doc';
import type { Layer } from '../../domain/bild/types';
import { bildPixels, useBild } from '../../state/bildStore';
import { addAdjustmentLayer, addMask, deleteLayer, deleteMask, duplicateLayer, flatten, moveLayerTo, newLayer, setLayer, setMaskSolo, toggleMask } from './actions';
import { useBildUi } from './bildUi';
import { drawRaster } from './compositor';
import { PopupMenu } from './PopupMenu';
import { compositor } from './runtime';

const THUMB = 36;
const KIND: Record<Layer['kind'], string> = { pixel: 'Pixelebene', text: 'Textebene', shape: 'Formebene', adjustment: 'Einstellungsebene' };

/** Miniatur einer Ebene (eingepasst, mit Schachbrett), neu gezeichnet bei jeder Änderung der Ebene oder ihrer Pixel. */
function Thumb({ layer, docW, docH }: { layer: Layer; docW: number; docH: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pixelRev = useBild((s) => s.pixelRev);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || layer.kind === 'adjustment') return;
    const k = Math.min(THUMB / docW, THUMB / docH);
    const w = Math.max(1, Math.round(docW * k));
    const h = Math.max(1, Math.round(docH * k));
    c.width = w;
    c.height = h;
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = ((x + y) / 4) % 2 ? '#cccccc' : '#ffffff';
      ctx.fillRect(x, y, 4, 4);
    }
    const r = compositor().raster(layer);
    if (r) drawRaster(ctx, r, k);
  }, [layer, pixelRev, docW, docH]);
  if (layer.kind === 'adjustment') {
    return (
      <span className="bild-thumb bild-thumb-adj" aria-hidden="true">
        {layer.adjustment.type === 'brightnessContrast' ? <Contrast /> : <SlidersHorizontal />}
      </span>
    );
  }
  return <canvas ref={ref} className="bild-thumb" aria-hidden="true" />;
}

/** Miniatur der Ebenenmaske (Graustufen, eingepasst). Klick wählt die Maske zum Malen, ⇧-Klick schaltet sie aus, ⌥-Klick zeigt sie allein. */
function MaskThumb({ layer, docW, docH }: { layer: Layer; docW: number; docH: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pixelRev = useBild((s) => s.pixelRev);
  const target = useBildUi((s) => s.maskTarget === layer.id);
  const solo = useBildUi((s) => s.maskSolo === layer.id);
  const m = layer.mask;
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    const raw = bildPixels().canvas(maskKey(layer.id));
    if (!c || !ctx || !m) return;
    const k = Math.min(THUMB / docW, THUMB / docH);
    c.width = Math.max(1, Math.round(docW * k));
    c.height = Math.max(1, Math.round(docH * k));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    if (raw) ctx.drawImage(raw, (layer.x + m.ox) * k, (layer.y + m.oy) * k, m.w * k, m.h * k);
  }, [layer, m, pixelRev, docW, docH]);
  if (!m) return null;
  return (
    <button
      type="button"
      className={`bild-maskthumb${target ? ' is-target' : ''}${m.enabled ? '' : ' is-off'}`}
      aria-pressed={target}
      aria-label={`Ebenenmaske von „${layer.name}“${m.enabled ? '' : ' (deaktiviert)'}${solo ? ' (wird allein gezeigt)' : ''}`}
      title="Klick: Maske bearbeiten · ⇧-Klick: Maske ein-/ausschalten · ⌥-Klick: Maske allein zeigen"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        useBild.getState().select(layer.id);
        if (e.shiftKey) toggleMask(layer.id);
        else if (e.altKey) setMaskSolo(solo ? null : layer.id);
        else {
          useBildUi.getState().setMaskTarget(layer.id);
          if (solo) setMaskSolo(null);
        }
      }}
    >
      <canvas ref={ref} aria-hidden="true" />
    </button>
  );
}

function NameEditor({ layer, onDone }: { layer: Layer; onDone(): void }) {
  const [v, setV] = useState(layer.name);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const done = (save: boolean) => {
    const name = v.trim().slice(0, 120);
    if (save && name && name !== layer.name) setLayer(layer.id, { name }, 'Ebene umbenennen');
    onDone();
  };
  return (
    <input
      ref={ref}
      type="text"
      className="bild-layer-rename"
      aria-label={`Ebene „${layer.name}“ umbenennen`}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => done(true)}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') done(true);
        if (e.key === 'Escape') {
          e.stopPropagation();
          done(false);
        }
      }}
    />
  );
}

type Drag = { id: string; startY: number; active: boolean; insert: number };

/**
 * Bedienfeld „Ebenen“: oberste Ebene zuerst; Auge, Sperren, Deckkraft, Umbenennen per Doppelklick, Reihenfolge per Ziehen (Zeiger-
 * Ereignisse, funktioniert auch im Tauri-Fenster), neue Ebene, duplizieren, löschen, „Auf eine Ebene reduzieren“.
 */
export function LayersPanel() {
  const doc = useBild((s) => s.doc);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const maskTarget = useBildUi((s) => s.maskTarget);
  if (!doc) return null;
  const active = activeLayer(doc);
  const shown = [...doc.layers].reverse();

  const insertAt = (clientY: number): number => {
    let n = 0;
    for (const l of shown) {
      const el = rows.current.get(l.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY > r.top + r.height / 2) n++;
    }
    return n;
  };
  const onRowDown = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0 || renaming) return;
    setDrag({ id, startY: e.clientY, active: false, insert: 0 });
  };
  const onRowMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    if (!drag.active && Math.abs(e.clientY - drag.startY) <= 4) return;
    // Erst beim Ziehen festhalten: ein einfacher Klick erreicht weiter den Knopf darunter.
    if (!drag.active) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ ...drag, active: true, insert: insertAt(e.clientY) });
  };
  const onRowUp = () => {
    if (!drag) return;
    if (drag.active) {
      const from = shown.findIndex((l) => l.id === drag.id);
      const target = drag.insert > from ? drag.insert - 1 : drag.insert;
      if (target !== from) moveLayerTo(drag.id, doc.layers.length - 1 - target);
    }
    setDrag(null);
  };

  return (
    <section className="bild-panel bild-layers" aria-labelledby="bild-layers-h">
      <div className="bild-panel-head">
        <h2 id="bild-layers-h" className="ws-h">
          <Layers aria-hidden="true" /> Ebenen
        </h2>
      </div>
      <div className="bild-layer-blend">
        <label htmlFor="bild-fuellmethode">Füllmethode</label>
        <select
          id="bild-fuellmethode"
          disabled={!active || active.kind === 'adjustment'}
          value={active?.blendMode ?? 'normal'}
          onChange={(e) => active && isBlendMode(e.target.value) && setLayer(active.id, { blendMode: e.target.value }, 'Füllmethode')}
        >
          {BLEND_MODES.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      </div>
      <div className="bild-layer-opacity">
        <label htmlFor="bild-deckkraft">Deckkraft</label>
        <input
          id="bild-deckkraft"
          type="range"
          min={0}
          max={100}
          disabled={!active}
          value={Math.round((active?.opacity ?? 1) * 100)}
          onChange={(e) => active && setLayer(active.id, { opacity: Number(e.target.value) / 100 }, 'Deckkraft', `opacity:${active.id}`)}
          onPointerUp={() => useBild.getState().endGesture()}
          onBlur={() => useBild.getState().endGesture()}
        />
        <span className="tc">{Math.round((active?.opacity ?? 1) * 100)} %</span>
      </div>
      {doc.layers.length === 0 ? (
        <p className="bild-empty">Keine Ebenen. Leg mit ⇧⌘N eine neue an.</p>
      ) : (
        <ul className={`bild-layer-list${drag?.active ? ' is-dragging' : ''}`} aria-label="Ebenen, oberste zuerst">
          {shown.map((l, i) => (
            <li
              key={l.id}
              ref={(el) => {
                if (el) rows.current.set(l.id, el);
                else rows.current.delete(l.id);
              }}
              className={`bild-layer${l.id === doc.activeLayerId ? ' is-active' : ''}${drag?.active && drag.id === l.id ? ' is-moving' : ''}${drag?.active && drag.insert === i ? ' drop-before' : ''}${drag?.active && drag.insert === shown.length && i === shown.length - 1 ? ' drop-after' : ''}`}
              data-testid="bild-layer"
              onPointerDown={(e) => onRowDown(e, l.id)}
              onPointerMove={onRowMove}
              onPointerUp={onRowUp}
              onPointerCancel={() => setDrag(null)}
            >
              <button
                type="button"
                className="bild-icon"
                aria-pressed={l.visible}
                aria-label={`Ebene „${l.name}“ sichtbar`}
                title={l.visible ? 'Ebene ausblenden' : 'Ebene einblenden'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setLayer(l.id, { visible: !l.visible }, l.visible ? 'Ebene ausblenden' : 'Ebene einblenden')}
              >
                {l.visible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
              </button>
              <span
                className="bild-thumbwrap"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  useBild.getState().select(l.id);
                  useBildUi.getState().setMaskTarget(null);
                }}
              >
                <Thumb layer={l} docW={doc.width} docH={doc.height} />
              </span>
              <MaskThumb layer={l} docW={doc.width} docH={doc.height} />
              {renaming === l.id ? (
                <NameEditor layer={l} onDone={() => setRenaming(null)} />
              ) : (
                <button
                  type="button"
                  className="bild-layer-name"
                  aria-current={l.id === doc.activeLayerId ? 'true' : undefined}
                  aria-label={`${l.name} (${KIND[l.kind]}${l.locked ? ', gesperrt' : ''}${l.visible ? '' : ', ausgeblendet'})`}
                  title="Klick: auswählen · Doppelklick: umbenennen · Ziehen: Reihenfolge"
                  onClick={() => useBild.getState().select(l.id)}
                  onDoubleClick={() => setRenaming(l.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'F2') setRenaming(l.id);
                  }}
                >
                  {l.name}
                </button>
              )}
              <button
                type="button"
                className="bild-icon"
                aria-pressed={l.locked}
                aria-label={`Ebene „${l.name}“ sperren`}
                title={l.locked ? 'Entsperren' : 'Sperren (kein Malen, kein Verschieben)'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setLayer(l.id, { locked: !l.locked }, l.locked ? 'Ebene entsperren' : 'Ebene sperren')}
              >
                {l.locked ? <Lock aria-hidden="true" /> : <LockOpen aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="bild-panel-foot">
        <button
          type="button"
          className="bild-icon"
          aria-label="Ebenenmaske hinzufügen"
          title="Maske hinzufügen (mit Auswahl: aus der Auswahl) · ⌥-Klick: schwarze Maske, alles verdeckt"
          disabled={!active || !!active.mask}
          onClick={(e) => addMask(e.altKey)}
        >
          <VenetianMask aria-hidden="true" />
        </button>
        <PopupMenu
          label="Neue Füll- oder Einstellungsebene"
          up
          title="Neue Füll- oder Einstellungsebene"
          className="bild-menu-icon"
          entries={ADJUSTMENT_TYPES.map((t) => ({ kind: 'item' as const, label: ADJUSTMENT_LABELS[t], onSelect: () => addAdjustmentLayer(t) }))}
        >
          <Contrast aria-hidden="true" />
        </PopupMenu>
        <button type="button" className="bild-icon" aria-label="Neue Ebene (⇧⌘N)" title="Neue Ebene (⇧⌘N)" onClick={() => newLayer()}>
          <Plus aria-hidden="true" />
        </button>
        <button type="button" className="bild-icon" aria-label="Ebene duplizieren (⌘J)" title="Ebene duplizieren (⌘J)" disabled={!active} onClick={() => duplicateLayer()}>
          <Copy aria-hidden="true" />
        </button>
        <button
          type="button"
          className="bild-icon"
          aria-label={active?.mask && maskTarget === active.id ? 'Ebenenmaske löschen' : 'Ebene löschen'}
          title="Ebene löschen (mit gewählter Maske: Maske löschen)"
          disabled={!active}
          onClick={() => (active?.mask && maskTarget === active.id ? deleteMask() : deleteLayer())}
        >
          <Trash2 aria-hidden="true" />
        </button>
        <button type="button" className="btn btn-small" disabled={doc.layers.length === 0} onClick={() => flatten()} title="Alle sichtbaren Ebenen zu einer Pixelebene">
          Auf eine Ebene reduzieren
        </button>
      </div>
    </section>
  );
}

/** Bedienfeld „Protokoll“: alle Schritte; Klick springt zurück (spätere Schritte bleiben grau, bis du etwas Neues machst). */
export function HistoryPanel() {
  const steps = useBild((s) => s.steps);
  const index = useBild((s) => s.stepIndex);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current="step"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [index, steps.length]);
  return (
    <section className="bild-panel bild-history" aria-labelledby="bild-history-h">
      <div className="bild-panel-head">
        <h2 id="bild-history-h" className="ws-h">
          Protokoll
        </h2>
        <span className="bild-hint">{steps.length - 1} von 50 Schritten</span>
      </div>
      <ol className="bild-steps" ref={list} aria-label="Protokollschritte, ältester zuerst">
        {steps.map((s, i) => (
          <li key={s.id}>
            <button type="button" className={`bild-step${i > index ? ' is-future' : ''}`} aria-current={i === index ? 'step' : undefined} onClick={() => useBild.getState().goTo(i)}>
              {s.label}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
