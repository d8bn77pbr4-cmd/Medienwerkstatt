import { getBackend } from '../../backend';
import { newSequence } from '../../domain/timeline/sequence';
import type { SchnittProject } from '../../domain/projects';
import { frameFile, renderArgs, safeName, type RenderFormat } from '../../domain/motion/export';
import type { MotionDoc } from '../../domain/motion/types';
import { drawFrame, ensureImages } from './render';

export type RenderJob = { dir: string; doc: MotionDoc; name: string; format: RenderFormat; onProgress(p: number): void; cancelled(): boolean };

const toPng = (c: HTMLCanvasElement) =>
  new Promise<Uint8Array>((resolve, reject) =>
    c.toBlob((b) => (b ? void b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('Bild konnte nicht erzeugt werden.'))), 'image/png'),
  );

/**
 * Rendert die Komposition: jedes Bild als PNG nach `Render/frames/` (Canvas 2D, 70 % des Fortschritts), dann ffmpeg
 * (H.264 MP4 oder ProRes 4444 MOV mit Alpha). Die Zwischenbilder werden danach gelöscht, auch bei Fehler oder Abbruch.
 * Gibt den Pfad der Datei zurück.
 */
export async function renderComposition(job: RenderJob): Promise<string> {
  const b = getBackend();
  const { dir, doc } = job;
  await b.clearRenderFrames(dir);
  try {
    await ensureImages(dir, doc);
    const canvas = document.createElement('canvas');
    canvas.width = doc.width;
    canvas.height = doc.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Zeichenfläche nicht verfügbar.');
    const n = doc.durationFrames;
    for (let i = 0; i < n; i++) {
      if (job.cancelled()) throw new Error('Abgebrochen');
      // Ohne Alpha (MP4) wird ein transparenter Hintergrund schwarz.
      drawFrame(ctx, doc, i, job.format === 'mp4' ? '#000000' : undefined);
      await b.writeFile(dir, frameFile(i), await toPng(canvas));
      job.onProgress((0.7 * (i + 1)) / n);
    }
    const out = `${dir}/Render/${safeName(job.name)}.${job.format === 'prores' ? 'mov' : 'mp4'}`;
    await b.runFfmpeg(renderArgs({ dir, fps: doc.fps, frames: n, format: job.format, out }), n / doc.fps, (p) => job.onProgress(0.7 + 0.3 * p));
    return out;
  } finally {
    await b.clearRenderFrames(dir).catch(() => undefined);
  }
}

/**
 * Datei in die Medien eines Schnitt-Projekts übernehmen: bestehender Import (Kopie in `Medien/`), dann im Projekt vermerkt.
 * Ein noch nie geöffnetes Projekt bekommt dafür sein erstes Dokument (wie beim ersten Öffnen im Schnitt).
 */
export async function addToSchnitt(p: SchnittProject, projectDir: string, file: string): Promise<void> {
  const b = getBackend();
  const loaded = await b.loadProject(projectDir);
  let project = loaded.value;
  if (!project) {
    const seq = newSequence({ width: p.format.width, height: p.format.height, fps: p.format.fps, name: p.name });
    project = { version: 1, freeProjectId: p.id, media: [], sequences: [seq], activeSequenceId: seq.id, exports: [] };
  }
  const items = await b.importMedia(projectDir, [file], 'copy');
  await b.saveProject(projectDir, { ...project, media: [...project.media, ...items] });
}
