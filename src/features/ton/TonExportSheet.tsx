import { useState } from 'react';
import { getBackend } from '../../backend';
import { safeName } from '../../domain/motion/export';
import { EXPORT_LABELS, exportArgs, exportExt, type ExportFormat } from '../../domain/ton/effects';
import { folderOf, isSchnittProject } from '../../domain/projects';
import { Sheet } from '../../shell/Sheet';
import { useApp } from '../../state/appStore';
import { useTon } from '../../state/tonStore';
import { addToSchnitt } from '../motion/renderComposition';
import { duration } from './actions';

type Phase = { s: 'idle' } | { s: 'running'; p: number } | { s: 'done'; file: string } | { s: 'error'; text: string };

/** „Exportieren“: WAV (24 Bit) oder AAC/M4A nach `Export/`, danach „Im Finder zeigen“ und „In Schnitt-Projekt verwenden …“. */
export function TonExportSheet({ onClose }: { onClose(): void }) {
  const doc = useTon((s) => s.doc);
  const dir = useTon((s) => s.dir);
  const project = useTon((s) => s.project);
  const projects = useApp((s) => s.state?.projects);
  const [format, setFormat] = useState<ExportFormat>('wav24');
  const [phase, setPhase] = useState<Phase>({ s: 'idle' });
  const [target, setTarget] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const schnitt = (projects ?? []).filter(isSchnittProject);
  if (!doc || !dir || !project) return null;
  const running = phase.s === 'running';

  const start = async () => {
    setNote(null);
    setPhase({ s: 'running', p: 0 });
    try {
      await useTon.getState().flush();
      const out = `${dir}/Export/${safeName(doc.sourceName.replace(/\.[^.]+$/, '') || project.name)}.${exportExt(format)}`;
      await getBackend().runFfmpeg(exportArgs(`${dir}/${doc.current}`, out, format), duration(), (p) => setPhase({ s: 'running', p }));
      setPhase({ s: 'done', file: out });
    } catch (e) {
      setPhase({ s: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };
  const toSchnitt = async (file: string) => {
    const p = schnitt.find((x) => x.id === target);
    if (!p) return;
    try {
      await addToSchnitt(p, await getBackend().projectDir(folderOf(p)), file);
      setNote(`In „${p.name}“ übernommen. Du findest die Datei in den Medien des Projekts.`);
    } catch (e) {
      setNote(`Das hat nicht geklappt: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <Sheet
      id="ton-export-h"
      title="Exportieren"
      busy={running}
      onClose={onClose}
      footer={
        phase.s === 'done' ? (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        ) : (
          <>
            <button type="button" className="btn" disabled={running} onClick={onClose}>
              Schließen
            </button>
            <button type="button" className="btn btn-primary" data-autofocus disabled={running} onClick={() => void start()}>
              Exportieren
            </button>
          </>
        )
      }
    >
      <fieldset className="proj-formats" disabled={running || phase.s === 'done'}>
        <legend>Format</legend>
        {(Object.keys(EXPORT_LABELS) as ExportFormat[]).map((f) => (
          <label key={f} className="proj-format">
            <input type="radio" name="ton-format" checked={format === f} onChange={() => setFormat(f)} />
            <span>{EXPORT_LABELS[f]}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted">Die Datei landet im Projektordner unter „Export“.</p>
      {running && (
        <div role="progressbar" aria-label="Export" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(phase.p * 100)} className="motion-progress">
          <span style={{ width: `${Math.round(phase.p * 100)}%` }} />
        </div>
      )}
      {phase.s === 'error' && (
        <p className="ws-warn" role="alert">
          Export fehlgeschlagen: {phase.text}
        </p>
      )}
      {phase.s === 'done' && (
        <div className="motion-done">
          <p role="status">Fertig: {phase.file}</p>
          <div className="motion-done-actions">
            <button type="button" className="btn btn-small" onClick={() => void getBackend().revealInFinder(phase.file)}>
              Im Finder zeigen
            </button>
          </div>
          <div className="motion-field">
            <label htmlFor="ton-target">In Schnitt-Projekt verwenden …</label>
            <select id="ton-target" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Projekt wählen</option>
              {schnitt.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-small" disabled={!target} onClick={() => void toSchnitt(phase.file)}>
              Übernehmen
            </button>
          </div>
          {note && <p role="status">{note}</p>}
        </div>
      )}
    </Sheet>
  );
}
