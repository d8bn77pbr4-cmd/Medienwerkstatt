import { Import, Info, Tag, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getBackend } from '../../backend';
import type { ShotSize } from '../../domain/assignments/types';
import type { MediaItem } from '../../domain/timeline/types';
import { useProject } from '../../state/projectStore';
import { mediaDragSource } from './mediaDrag';
import { KIND_LABEL, fmtDuration, fmtFps } from './mediaInfo';
import { useWerkstatt } from './uiStore';

const EMPTY: MediaItem[] = [];
/** Tooltip am Medium: Laden, Ziehen und die Tastatur-Wege (für alle, die nicht ziehen). */
const ITEM_TIP =
  'Doppelklick oder Eingabe: in den Quell-Monitor laden. Ziehen: in die Timeline (Überschreiben, mit ⌘ Einfügen) oder in den Quell-Monitor. ' +
  'Per Tastatur: laden, dann „,“ Einfügen oder „.“ Überschreiben am Abspielkopf.';

/** Einstellungsgrößen wie Profis ihr Material beschriften (Spec §9.2). */
export const SHOT_SIZES: { id: ShotSize; label: string }[] = [
  { id: 'totale', label: 'Totale' },
  { id: 'halbtotale', label: 'Halbtotale' },
  { id: 'halbnah', label: 'Halbnah' },
  { id: 'nah', label: 'Nah' },
  { id: 'gross', label: 'Groß' },
  { id: 'detail', label: 'Detail' },
];

/** Warnungen eines Clips (Farbe + Symbol + Text). */
export function mediaWarnings(m: MediaItem, seqFps: number): string[] {
  const out: string[] = [];
  if (m.hdr) out.push('Am Handy HDR-Video ausschalten');
  if (m.kind === 'video' && m.fps && Math.abs(m.fps - seqFps) > 0.01) out.push(`Bildrate passt nicht zur Sequenz (${fmtFps(m.fps)} statt ${fmtFps(seqFps)} fps)`);
  return out;
}

type Props = {
  seqFps: number;
  /** Medium, das gerade im Quell-Monitor liegt. */
  loadedId: string | null;
  onLoad(m: MediaItem): void;
};

/**
 * Medienbibliothek des Auftrags: Import (Dialog, Drag & Drop im Tauri-Fenster), Art (Video, Bild, Ton), Proxy-Fortschritt,
 * Warnungen, Einstellungsgröße und „Medien-Info“ (Knopf oder ⌘I für das gewählte Medium).
 */
export function MediaBin({ seqFps, loadedId, onLoad }: Props) {
  const media = useProject((s) => s.project?.media ?? EMPTY);
  const selected = useWerkstatt((s) => s.binSelection);
  const progress = useProject((s) => s.proxyProgress);
  const queue = useProject((s) => s.proxyQueue);
  const importError = useProject((s) => s.importError);
  const importPaths = useProject((s) => s.import);
  const setShotSize = useProject((s) => s.setShotSize);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const dragMode = getBackend().inPageDrag;

  useEffect(() => getBackend().onFileDrop({ over: setOver, drop: (paths) => void importPaths(paths) }), [importPaths]);

  const pick = async () => {
    setBusy(true);
    try {
      await importPaths(await getBackend().pickMediaFiles());
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`bin${over ? ' is-over' : ''}`} aria-labelledby="bin-h">
      <div className="ws-panel-head">
        <h2 id="bin-h" className="ws-h">Medienbibliothek</h2>
        <button type="button" className="btn btn-small" onClick={() => void pick()} disabled={busy} title="Dateien in den Projektordner kopieren und prüfen">
          <Import aria-hidden="true" />
          Importieren
        </button>
      </div>
      {importError && (
        <p className="ws-warn" role="alert">
          <TriangleAlert aria-hidden="true" /> Import fehlgeschlagen: {importError}
        </p>
      )}
      <div role="status">{over && <p className="bin-drop">Loslassen zum Importieren</p>}</div>
      {media.length === 0 ? (
        <p className="bin-empty">Noch keine Medien. Importiere Clips von der Platte{over ? '' : ' oder ziehe sie aus dem Finder hierher'}.</p>
      ) : (
        <ul className="bin-list" role="list">
          {media.map((m) => {
            const warnings = mediaWarnings(m, seqFps);
            const p = progress[m.id];
            const needsSize = m.kind !== 'audio';
            return (
              <li key={m.id} className={`bin-item${loadedId === m.id ? ' is-loaded' : ''}${selected === m.id ? ' is-selected' : ''}`}>
                <div className="bin-grab" data-testid="bin-drag" {...mediaDragSource(m, dragMode)}>
                  <div className="bin-row">
                    <button
                      type="button"
                      className="bin-name"
                      aria-current={selected === m.id ? 'true' : undefined}
                      title={ITEM_TIP}
                      onFocus={() => useWerkstatt.getState().selectMedia(m.id)}
                      onClick={() => useWerkstatt.getState().selectMedia(m.id)}
                      onDoubleClick={() => onLoad(m)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onLoad(m);
                        }
                      }}
                    >
                      {m.name}
                    </button>
                    <button
                      type="button"
                      className="icon-btn bin-info"
                      data-no-drag
                      aria-label={`Medien-Info zu ${m.name}`}
                      title="Medien-Info (⌘I)"
                      onClick={() => useWerkstatt.getState().openMediaInfo(m.id)}
                    >
                      <Info aria-hidden="true" />
                    </button>
                  </div>
                  <p className="bin-meta">
                    <span className={`bin-kind is-${m.kind}`} data-testid="media-kind">
                      {KIND_LABEL[m.kind]}
                    </span>
                    <span>{m.kind === 'image' ? 'Standbild' : fmtDuration(m.durationSec)}</span>
                    {m.kind !== 'audio' && (
                      <span>
                        {m.width}×{m.height}
                        {m.fps ? ` · ${fmtFps(m.fps)} fps` : ''}
                      </span>
                    )}
                  </p>
                </div>
                {p !== undefined ? (
                  <label className="bin-proxy">
                    <span>Proxy {Math.round(p * 100)} %</span>
                    <progress max={1} value={p} aria-label={`Proxy für ${m.name}`} />
                  </label>
                ) : (
                  queue.includes(m.id) && <p className="bin-proxy bin-wait">Proxy: Wartet …</p>
                )}
                {warnings.map((w) => (
                  <p key={w} className="ws-warn">
                    <TriangleAlert aria-hidden="true" /> {w}
                  </p>
                ))}
                {needsSize && (
                  <div className="bin-size">
                    <select
                      aria-label={`Einstellungsgröße für ${m.name}`}
                      value={m.shotSize ?? ''}
                      required
                      aria-invalid={m.shotSize === null}
                      onChange={(e) => setShotSize(m.id, (e.target.value || null) as ShotSize | null)}
                    >
                      <option value="">Einstellungsgröße wählen</option>
                      {SHOT_SIZES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    {m.shotSize === null && (
                      <p className="ws-care">
                        <Tag aria-hidden="true" /> Einstellungsgröße fehlt
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

