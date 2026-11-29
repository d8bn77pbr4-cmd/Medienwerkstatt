import { useState } from 'react';
import { defaultEffect, EFFECT_LABELS, LOUD_TARGETS, REVERB_LABELS, type EffectKind, type EffectSpec, type EqBand, type LoudTarget, type ReverbPreset } from '../../domain/ton/effects';
import { Sheet } from '../../shell/Sheet';
import * as act from './actions';
import { useTonUi } from './tonUi';

type Num = { id: string; label: string; value: number; min: number; max: number; step: number; unit: string; onChange(v: number): void };
function NumField({ id, label, value, min, max, step, unit, onChange }: Num) {
  return (
    <div className="ton-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="ton-unit">{unit}</span>
    </div>
  );
}

const BAND_NAMES = ['Tiefen', 'Mitten', 'Höhen'];

/** Felder je Effekt (kleiner Dialog). */
function Params({ spec, set }: { spec: EffectSpec; set(s: EffectSpec): void }) {
  switch (spec.kind) {
    case 'eq': {
      const band = (i: number, patch: Partial<EqBand>) => set({ ...spec, bands: spec.bands.map((b, k) => (k === i ? { ...b, ...patch } : b)) as typeof spec.bands });
      return (
        <>
          <div className="ton-field">
            <label htmlFor="fx-low">
              <input id="fx-low" type="checkbox" checked={spec.lowCut !== null} onChange={(e) => set({ ...spec, lowCut: e.target.checked ? 80 : null })} /> Tiefenfilter (Low Cut)
            </label>
            <input aria-label="Grenzfrequenz Tiefenfilter" type="number" min={20} max={2000} step={10} disabled={spec.lowCut === null} value={spec.lowCut ?? 80} onChange={(e) => set({ ...spec, lowCut: Number(e.target.value) })} />
            <span className="ton-unit">Hz</span>
          </div>
          <div className="ton-field">
            <label htmlFor="fx-high">
              <input id="fx-high" type="checkbox" checked={spec.highCut !== null} onChange={(e) => set({ ...spec, highCut: e.target.checked ? 12000 : null })} /> Höhenfilter (High Cut)
            </label>
            <input aria-label="Grenzfrequenz Höhenfilter" type="number" min={2000} max={20000} step={100} disabled={spec.highCut === null} value={spec.highCut ?? 12000} onChange={(e) => set({ ...spec, highCut: Number(e.target.value) })} />
            <span className="ton-unit">Hz</span>
          </div>
          {spec.bands.map((b, i) => (
            <fieldset key={BAND_NAMES[i]} className="ton-band">
              <legend>{BAND_NAMES[i]}</legend>
              <NumField id={`fx-f${i}`} label="Frequenz" value={b.freq} min={20} max={20000} step={10} unit="Hz" onChange={(v) => band(i, { freq: v })} />
              <NumField id={`fx-g${i}`} label="Pegel" value={b.gain} min={-24} max={24} step={0.5} unit="dB" onChange={(v) => band(i, { gain: v })} />
              <NumField id={`fx-q${i}`} label="Güte (Q)" value={b.q} min={0.1} max={10} step={0.1} unit="" onChange={(v) => band(i, { q: v })} />
            </fieldset>
          ))}
        </>
      );
    }
    case 'compressor':
      return (
        <>
          <NumField id="fx-th" label="Schwelle (Threshold)" value={spec.thresholdDb} min={-60} max={0} step={1} unit="dB" onChange={(v) => set({ ...spec, thresholdDb: v })} />
          <NumField id="fx-ra" label="Verhältnis (Ratio)" value={spec.ratio} min={1} max={20} step={0.5} unit=": 1" onChange={(v) => set({ ...spec, ratio: v })} />
          <NumField id="fx-at" label="Anstieg (Attack)" value={spec.attackMs} min={0.1} max={2000} step={1} unit="ms" onChange={(v) => set({ ...spec, attackMs: v })} />
          <NumField id="fx-re" label="Abfall (Release)" value={spec.releaseMs} min={1} max={9000} step={10} unit="ms" onChange={(v) => set({ ...spec, releaseMs: v })} />
          <NumField id="fx-mk" label="Ausgleich (Make-up)" value={spec.makeupDb} min={0} max={36} step={0.5} unit="dB" onChange={(v) => set({ ...spec, makeupDb: v })} />
        </>
      );
    case 'denoise':
      return <NumField id="fx-st" label="Stärke" value={spec.strength} min={0} max={100} step={5} unit="%" onChange={(v) => set({ ...spec, strength: v })} />;
    case 'deesser':
      return (
        <>
          <NumField id="fx-in" label="Intensität" value={spec.intensity} min={0} max={1} step={0.05} unit="" onChange={(v) => set({ ...spec, intensity: v })} />
          <NumField id="fx-fr" label="Frequenz (0 tief – 1 hoch)" value={spec.frequency} min={0} max={1} step={0.05} unit="" onChange={(v) => set({ ...spec, frequency: v })} />
        </>
      );
    case 'reverb':
      return (
        <div className="ton-field">
          <label htmlFor="fx-pre">Raum</label>
          <select id="fx-pre" value={spec.preset} onChange={(e) => set({ ...spec, preset: e.target.value as ReverbPreset })}>
            {(Object.keys(REVERB_LABELS) as ReverbPreset[]).map((p) => (
              <option key={p} value={p}>
                {REVERB_LABELS[p]}
              </option>
            ))}
          </select>
        </div>
      );
    case 'loudness':
      return (
        <>
          <div className="ton-field">
            <label htmlFor="fx-ziel">Ziel</label>
            <select id="fx-ziel" value={spec.target} onChange={(e) => set({ ...spec, target: e.target.value as LoudTarget })}>
              {(Object.keys(LOUD_TARGETS) as LoudTarget[]).map((t) => (
                <option key={t} value={t}>
                  {LOUD_TARGETS[t].label}
                </option>
              ))}
            </select>
          </div>
          <p className="muted">Zwei Durchgänge: erst messen, dann anpassen. Der True Peak bleibt bei höchstens −1 dBTP.</p>
        </>
      );
  }
}

/** Kleiner Dialog je Effekt: Parameter, „Vorschau“ (5 s der Auswahl) und „Anwenden“ (neuer Schritt im Verlauf). */
export function EffectDialog({ kind, onClose }: { kind: EffectKind; onClose(): void }) {
  const [spec, setSpec] = useState<EffectSpec>(() => defaultEffect(kind));
  const [phase, setPhase] = useState<{ s: 'idle' } | { s: 'run'; what: 'preview' | 'apply'; p: number } | { s: 'error'; text: string }>({ s: 'idle' });
  const selection = useTonUi((s) => s.selection);
  const running = phase.s === 'run';
  const run = async (what: 'preview' | 'apply') => {
    setPhase({ s: 'run', what, p: 0 });
    try {
      const onProgress = (p: number) => setPhase({ s: 'run', what, p });
      if (what === 'preview') await act.previewEffect(spec, onProgress);
      else await act.applyEffect(spec, onProgress);
      if (what === 'apply') onClose();
      else setPhase({ s: 'idle' });
    } catch (e) {
      setPhase({ s: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <Sheet
      id="ton-fx-h"
      title={EFFECT_LABELS[kind]}
      busy={running}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={running} onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="btn" disabled={running} onClick={() => void run('preview')}>
            Vorschau
          </button>
          <button type="button" className="btn btn-primary" data-autofocus disabled={running} onClick={() => void run('apply')}>
            Anwenden
          </button>
        </>
      }
    >
      <p className="muted">{selection ? 'Wirkt auf die Auswahl; die Vorschau spielt bis zu 5 Sekunden davon.' : 'Wirkt auf die ganze Datei; die Vorschau spielt die ersten 5 Sekunden.'}</p>
      <div className="ton-params" role="group" aria-label="Parameter">
        <Params spec={spec} set={setSpec} />
      </div>
      {running && (
        <div role="progressbar" aria-label={phase.what === 'preview' ? 'Vorschau' : 'Anwenden'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(phase.p * 100)} className="motion-progress">
          <span style={{ width: `${Math.round(phase.p * 100)}%` }} />
        </div>
      )}
      {phase.s === 'error' && (
        <p className="ws-warn" role="alert">
          {phase.text}
        </p>
      )}
    </Sheet>
  );
}
