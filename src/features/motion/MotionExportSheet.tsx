import { useRef, useState } from 'react';
import { type RenderFormat } from '../../domain/motion/export';
import { isSchnittProject, folderOf } from '../../domain/projects';
import { getBackend } from '../../backend';
import { Sheet } from '../../shell/Sheet';
import { useApp } from '../../state/appStore';
import { useMotion } from '../../state/motionStore';
import { renderComposition, addToSchnitt } from './renderComposition';

type Phase = { s: 'idle' } | { s: 'running'; p: number } | { s: 'done'; file: string } | { s: 'error'; text: string };

/** „Rendern“: Format wählen (MP4 oder ProRes 4444 mit Alpha), Fortschritt, dann „Im Finder zeigen“ und „In Schnitt-Projekt verwenden …“. */
export function MotionExportSheet({ onClose }: { onClose(): void }) {
  const doc = useMotion((s) => s.doc);
  const dir = useMotion((s) => s.dir);
  const project = useMotion((s) => s.project);
  const projects = useApp((s) => s.state?.projects);
  const [format, setFormat] = useState<RenderFormat>(doc?.background === null ? 'prores' : 'mp4');
  const [phase, setPhase] = useState<Phase>({ s: 'idle' });
  const [target, setTarget] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const cancel = useRef(false);
  const schnitt = (projects ?? []).filter(isSchnittProject);
  if (!doc || !dir || !project) return null;
  const running = phase.s === 'running';

  const start = async () => {
    cancel.current = false;
    setNote(null);
    setPhase({ s: 'running', p: 0 });
    try {
      await useMotion.getState().flush();
      const file = await renderComposition({ dir, doc, name: project.name, format, onProgress: (p) => setPhase({ s: 'running', p }), cancelled: () => cancel.current });
      setPhase({ s: 'done', file });
    } catch (e) {
      setPhase(cancel.current ? { s: 'idle' } : { s: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };
  const toSchnitt = async (file: string) => {
    const p = schnitt.find((x) => x.id === target);
    if (!p) return;
    try {
      const d = await getBackend().projectDir(folderOf(p));
      await addToSchnitt(p, d, file);
      setNote(`In „${p.name}“ übernommen. Du findest die Datei in den Medien des Projekts.`);
    } catch (e) {
      setNote(`Das hat nicht geklappt: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <Sheet
      id="motion-export-h"
      title="Rendern"
      busy={running}
      onClose={onClose}
      footer={
        phase.s === 'done' ? (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        ) : running ? (
          <button type="button" className="btn" onClick={() => (cancel.current = true)}>
            Abbrechen
          </button>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Schließen
            </button>
            <button type="button" className="btn btn-primary" data-autofocus onClick={() => void start()}>
              Rendern
            </button>
          </>
        )
      }
    >
      <fieldset className="proj-formats" disabled={running || phase.s === 'done'}>
        <legend>Format</legend>
        <label className="proj-format">
          <input type="radio" name="motion-format" checked={format === 'mp4'} onChange={() => setFormat('mp4')} />
          <span>MP4 (H.264) – für Web und Social Media{doc.background === null ? ', Transparenz wird schwarz' : ''}</span>
        </label>
        <label className="proj-format">
          <input type="radio" name="motion-format" checked={format === 'prores'} onChange={() => setFormat('prores')} />
          <span>ProRes 4444 (MOV) mit Transparenz – als Overlay im Schnitt</span>
        </label>
      </fieldset>
      <p className="muted">
        {doc.width}×{doc.height} · {doc.fps} fps · {doc.durationFrames} Bilder. Die Datei landet im Projektordner unter „Render“.
      </p>
      {running && (
        <div role="progressbar" aria-label="Rendern" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(phase.p * 100)} className="motion-progress">
          <span style={{ width: `${Math.round(phase.p * 100)}%` }} />
        </div>
      )}
      {running && (
        <p role="status" className="muted">
          {phase.p < 0.7 ? 'Bilder werden gezeichnet …' : 'Video wird kodiert …'} {Math.round(phase.p * 100)} %
        </p>
      )}
      {phase.s === 'error' && (
        <p className="ws-warn" role="alert">
          Rendern fehlgeschlagen: {phase.text}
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
            <label htmlFor="motion-target">In Schnitt-Projekt verwenden …</label>
            <select id="motion-target" value={target} onChange={(e) => setTarget(e.target.value)}>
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
