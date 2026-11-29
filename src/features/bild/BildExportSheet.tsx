import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { getBackend } from '../../backend';
import { slugify } from '../../domain/assignments/naming';
import { useBild } from '../../state/bildStore';
import { Sheet } from '../../shell/Sheet';
import { compositor, makeCanvas } from './runtime';
import { formatSize } from '../werkstatt/VersionSheet';

export type ExportFormat = 'png' | 'jpg';

/** Dateiname ohne Pfad- und Steuerzeichen, ohne führenden Punkt; leer = „Bild“. */
export function exportFileName(raw: string, format: ExportFormat): string {
  const base = [...raw.replace(/\.(png|jpe?g)$/i, '')].map((c) => (c < ' ' || '/\\:'.includes(c) ? '-' : c)).join('').replace(/^\.+/, '').trim().slice(0, 80) || 'Bild';
  return `${base}.${format}`;
}

/** Zielgröße bei Skalierung in Prozent (mindestens 1 px). */
export const exportSize = (w: number, h: number, pct: number) => ({ w: Math.max(1, Math.round((w * pct) / 100)), h: Math.max(1, Math.round((h * pct) / 100)) });

/**
 * „Exportieren als …“ (⇧⌥⌘W): PNG (mit Transparenz) oder JPG (Qualität, Transparenz wird weiß) in 100 % oder eigener Größe in den
 * Ordner `Export/` des Projekts; danach „Im Finder zeigen“.
 */
export function BildExportSheet({ onClose }: { onClose(): void }) {
  const doc = useBild((s) => s.doc);
  const dir = useBild((s) => s.dir);
  const project = useBild((s) => s.project);
  const [format, setFormat] = useState<ExportFormat>('png');
  const [quality, setQuality] = useState(90);
  const [scale, setScale] = useState(100);
  const [name, setName] = useState(() => slugify(project?.name ?? '') || 'Bild');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ path: string; bytes: number; file: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!doc) return null;
  const size = exportSize(doc.width, doc.height, scale);
  const file = exportFileName(name, format);

  const run = async () => {
    if (!dir) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const comp = compositor();
      // Exportiert wird das fertige Bild, nie die allein gezeigte Maske oder eine laufende Vorschau.
      comp.soloMask = null;
      comp.override = null;
      comp.pending = null;
      comp.render(doc);
      const c = makeCanvas(size.w, size.h);
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Kein Zeichenkontext');
      // JPG kennt keine Transparenz: auf Weiß wie „Exportieren als“ in Photoshop.
      if (format === 'jpg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size.w, size.h);
      }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(comp.canvas, 0, 0, size.w, size.h);
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, format === 'png' ? 'image/png' : 'image/jpeg', quality / 100));
      if (!blob) throw new Error('Das Bild ließ sich nicht kodieren.');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const path = await getBackend().writeFile(dir, `Export/${file}`, bytes);
      setDone({ path, bytes: bytes.length, file });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      id="bild-export-h"
      title="Exportieren als"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          {done && (
            <button type="button" className="btn" onClick={() => void getBackend().revealInFinder(done.path)}>
              <FolderOpen aria-hidden="true" /> Im Finder zeigen
            </button>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {done ? 'Fertig' : 'Abbrechen'}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
            Exportieren
          </button>
        </>
      }
    >
      <div className="bild-export">
        <fieldset className="proj-formats">
          <legend>Format</legend>
          {(['png', 'jpg'] as const).map((f) => (
            <label key={f} className="proj-format">
              <input type="radio" name="bild-export-format" value={f} checked={format === f} onChange={() => setFormat(f)} />
              <span>{f === 'png' ? 'PNG (mit Transparenz)' : 'JPG'}</span>
            </label>
          ))}
        </fieldset>
        {format === 'jpg' && (
          <div className="field">
            <label htmlFor="bild-export-q">Qualität: {quality} %</label>
            <input id="bild-export-q" type="range" min={10} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
          </div>
        )}
        <fieldset className="proj-formats">
          <legend>Größe</legend>
          <label className="proj-format">
            <input type="radio" name="bild-export-scale" checked={scale === 100} onChange={() => setScale(100)} />
            <span>100 % · {doc.width}×{doc.height} px</span>
          </label>
          <label className="proj-format">
            <input type="radio" name="bild-export-scale" checked={scale !== 100} onChange={() => setScale(50)} />
            <span>Eigene Skalierung</span>
          </label>
        </fieldset>
        {scale !== 100 && (
          <div className="field">
            <label htmlFor="bild-export-scale">Skalierung (%)</label>
            <input id="bild-export-scale" type="number" min={1} max={400} value={scale} onChange={(e) => setScale(Math.min(400, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
            <span className="muted tc">
              Ergebnis: {size.w}×{size.h} px
            </span>
          </div>
        )}
        <div className="field">
          <label htmlFor="bild-export-name">Dateiname</label>
          <input id="bild-export-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
          <span className="muted">Wird gespeichert als „Export/{file}“ im Projektordner.</span>
        </div>
        <div className="exp-status" role="status">
          {busy && 'Exportiere …'}
          {done && (
            <span data-testid="bild-export-done">
              Gespeichert: „{done.file}“ · {formatSize(done.bytes)}
            </span>
          )}
        </div>
        {error && (
          <p className="ws-warn" role="alert">
            Export fehlgeschlagen: {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
