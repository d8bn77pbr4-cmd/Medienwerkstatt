import { FolderOpen } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { getBackend } from '../../backend';
import type { MediaItem } from '../../domain/timeline/types';
import { Sheet } from '../../shell/Sheet';
import { useProject } from '../../state/projectStore';
import { KIND_LABEL, codecLabel, containerInfo, durationLabel, fmtFps, rotationLabel } from './mediaInfo';

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Name und, wenn er sich unterscheidet, der ffprobe-Rohwert (zum Vergleich mit `ffprobe` im Terminal). */
function Named({ label, raw }: { label: string; raw: string | null }) {
  return (
    <>
      {label}
      {raw && raw !== label && <span className="mi-raw">{raw}</span>}
    </>
  );
}

function proxyText(m: MediaItem, progress: number | undefined, queued: boolean): string {
  if (m.kind !== 'video') return 'nicht nötig';
  if (m.proxyPath) return 'ja';
  if (progress !== undefined) return `wird erstellt (${Math.round(progress * 100)} %)`;
  return queued ? 'wartet auf Erstellung' : 'nein';
}

/** „Medien-Info“ zu einem Medium der Bibliothek: Art, Container, Codecs, Bild, Dauer, Pfad und Proxy. Modal (Fokus bleibt im Blatt). */
export function MediaInfoSheet({ mediaId, onClose }: { mediaId: string; onClose(): void }) {
  const m = useProject((s) => s.project?.media.find((x) => x.id === mediaId) ?? null);
  const progress = useProject((s) => s.proxyProgress[mediaId]);
  const queued = useProject((s) => s.proxyQueue.includes(mediaId));

  // Medium verschwunden (anderes Projekt geöffnet): Blatt schließen.
  useEffect(() => {
    if (!m) onClose();
  }, [m, onClose]);
  if (!m) return null;

  const container = containerInfo(m);
  const visual = m.kind !== 'audio';
  return (
    <Sheet id="mi-h" title="Medien-Info" onClose={onClose}>
      <p className="mi-name">{m.name}</p>
      <dl className="mi-facts">
        <Row term="Art">
          {KIND_LABEL[m.kind]}
          {m.kind === 'image' && ' (Standbild)'}
        </Row>
        <Row term="Container/Format">
          <Named label={container.label} raw={container.raw} />
        </Row>
        <Row term="Videocodec">{visual ? <Named label={codecLabel(m.videoCodec, m.kind) ?? 'unbekannt'} raw={m.videoCodec} /> : 'kein Bild'}</Row>
        <Row term="Audiocodec">{m.hasAudio ? <Named label={codecLabel(m.audioCodec, m.kind) ?? 'unbekannt'} raw={m.audioCodec} /> : 'kein Ton'}</Row>
        <Row term="Auflösung">{visual && m.width > 0 ? `${m.width}×${m.height}${m.height > m.width ? ' (Hochformat)' : ''}` : '–'}</Row>
        <Row term="Bildrate">{m.fps ? `${fmtFps(m.fps)} fps` : '–'}</Row>
        <Row term="Dauer">{durationLabel(m)}</Row>
        <Row term="Drehung">{rotationLabel(m.rotation)}</Row>
        {m.kind === 'video' && <Row term="HDR">{m.hdr ? 'ja (Proxy wird auf SDR umgerechnet)' : 'nein'}</Row>}
        <Row term="Original-Pfad">
          <span className="mi-path">{m.path}</span>
          <button type="button" className="btn btn-small mi-reveal" onClick={() => void getBackend().revealInFinder(m.path).catch(() => undefined)}>
            <FolderOpen aria-hidden="true" /> Im Finder zeigen
          </button>
        </Row>
        <Row term="Proxy">{proxyText(m, progress, queued)}</Row>
      </dl>
      <p className="mi-hint">Der Export nutzt immer das Original, nie den Proxy.</p>
    </Sheet>
  );
}
