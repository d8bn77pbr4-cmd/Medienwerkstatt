import { ChevronDown, Crop, Download, FileAudio, History, Keyboard, LayoutGrid, Pause, Play, SkipBack, SkipForward, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_AUTOSAVE_MINUTES } from '../../backend/types';
import { getBackend } from '../../backend';
import { canRedo, canUndo, redoLabel, removeMarker, renameMarker, undoLabel } from '../../domain/ton/doc';
import { EFFECT_LABELS, type EffectKind } from '../../domain/ton/effects';
import type { TonProject } from '../../domain/projects';
import { useApp } from '../../state/appStore';
import { useTon } from '../../state/tonStore';
import { LevelMeter } from '../werkstatt/LevelMeter';
import { formatDb } from '../werkstatt/meterMath';
import { VersionSheet } from '../werkstatt/VersionSheet';
import * as act from './actions';
import { clearLoaded, player } from './audio';
import { EffectDialog } from './EffectDialog';
import { fmtDuration, fmtTime } from './format';
import { TonExportSheet } from './TonExportSheet';
import { useTonKeys, type TonHandlers } from './tonKeymap';
import { TonShortcuts } from './TonShortcuts';
import { useTonUi } from './tonUi';
import { WaveView } from './WaveView';
import '../werkstatt/workspace.css';
import '../motion/motion.css';
import './ton.css';

const ui = () => useTonUi.getState();
const store = () => useTon.getState();
const EFFECTS: EffectKind[] = ['eq', 'compressor', 'denoise', 'deesser', 'reverb', 'loudness'];

/** „Gespeichert · 18:42“ wie in den anderen Programmen; vorgelesen werden nur Fehler. */
function SaveStatus() {
  const saveError = useTon((s) => s.saveError);
  const versionError = useTon((s) => s.versionError);
  const pending = useTon((s) => s.savePending);
  const savedAt = useTon((s) => s.savedAt);
  let text: string;
  if (saveError) text = 'Nicht gespeichert – neuer Versuch läuft';
  else if (versionError) text = 'Sicherungsversion fehlgeschlagen – neuer Versuch folgt';
  else if (pending) text = 'Speichert …';
  else if (savedAt !== null) text = `Gespeichert · ${new Date(savedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
  else text = 'Gespeichert';
  const failed = saveError || versionError;
  return (
    <span className={`ws-save${failed ? ' is-error' : ''}`} aria-live={failed ? 'polite' : 'off'} data-testid="save-status">
      {text}
    </span>
  );
}

/** Menü „Effekte“: sechs Einträge, jeder öffnet seinen Dialog. */
function EffectsMenu({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="ton-menu" ref={root}>
      <button type="button" className="btn btn-small" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        Effekte <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div className="ton-menu-list" role="menu" aria-label="Effekte">
          {EFFECTS.map((k) => (
            <button
              key={k}
              type="button"
              role="menuitem"
              className="ton-menu-item"
              onClick={() => {
                setOpen(false);
                ui().set({ effect: k });
              }}
            >
              {EFFECT_LABELS[k]} …
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Bearbeiten-Leiste: Ausschneiden bis Normalisieren (PCM in TypeScript, jeder Schritt eine neue WAV im Verlauf). */
function EditBar() {
  const busy = useTonUi((s) => s.busy) !== null;
  const selection = useTonUi((s) => s.selection);
  const curve = useTonUi((s) => s.curve);
  const doc = useTon((s) => s.doc);
  const [silence, setSilence] = useState('1');
  const [db, setDb] = useState('3');
  const hasSel = selection !== null;
  return (
    <div className="ton-edit" role="group" aria-label="Bearbeiten">
      <button type="button" className="btn btn-small" disabled={busy || !doc || !canUndo(doc)} onClick={act.undo} title={doc && undoLabel(doc) ? `Rückgängig: ${undoLabel(doc)} – ⌘Z` : 'Rückgängig – ⌘Z'}>
        Rückgängig
      </button>
      <button type="button" className="btn btn-small" disabled={busy || !doc || !canRedo(doc)} onClick={act.redo} title={doc && redoLabel(doc) ? `Wiederholen: ${redoLabel(doc)} – ⇧⌘Z` : 'Wiederholen – ⇧⌘Z'}>
        Wiederholen
      </button>
      <span className="ton-sep" aria-hidden="true" />
      <button type="button" className="btn btn-small" disabled={busy || !hasSel} onClick={() => void act.cutSelection()} title="Ausschneiden – ⌘X">
        Ausschneiden
      </button>
      <button type="button" className="btn btn-small" disabled={busy || !hasSel} onClick={act.copySelection} title="Kopieren – ⌘C">
        Kopieren
      </button>
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act.pasteClip()} title="Einfügen – ⌘V">
        Einfügen
      </button>
      <button type="button" className="btn btn-small" disabled={busy || !hasSel} onClick={() => void act.deleteSelection()} title="Löschen – Entf">
        Löschen
      </button>
      <button type="button" className="btn btn-small" disabled={busy || !hasSel} onClick={() => void act.cropToSelection()}>
        <Crop aria-hidden="true" /> Auswahl zuschneiden
      </button>
      <span className="ton-sep" aria-hidden="true" />
      <div className="ton-inline">
        <label htmlFor="ton-silence">Stille (s)</label>
        <input id="ton-silence" type="number" min={0.1} max={3600} step={0.5} value={silence} onChange={(e) => setSilence(e.target.value)} />
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act.insertSilence(Number(silence))}>
          Stille einfügen
        </button>
      </div>
      <span className="ton-sep" aria-hidden="true" />
      <div className="ton-inline">
        <label htmlFor="ton-curve">Kurve</label>
        <select id="ton-curve" value={curve} onChange={(e) => ui().set({ curve: e.target.value as 'linear' | 'log' })}>
          <option value="linear">Linear</option>
          <option value="log">Logarithmisch</option>
        </select>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act.fadeSelection('in')}>
          Einblenden
        </button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act.fadeSelection('out')}>
          Ausblenden
        </button>
      </div>
      <span className="ton-sep" aria-hidden="true" />
      <div className="ton-inline">
        <label htmlFor="ton-db">Verstärken (dB)</label>
        <input id="ton-db" type="number" min={-48} max={48} step={0.5} value={db} onChange={(e) => setDb(e.target.value)} />
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act.amplify(Number(db))}>
          Verstärken
        </button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act.normalizePeak()} title="Spitze auf −1 dBFS">
          Normalisieren
        </button>
      </div>
    </div>
  );
}

/** Analyse: integrierte Lautheit, True Peak (ebur128 über `analyze`) und Länge; nach jedem Schritt neu gemessen. */
function AnalysisPanel() {
  const dir = useTon((s) => s.dir);
  const current = useTon((s) => s.doc?.current);
  const pcmRev = useTonUi((s) => s.pcmRev);
  const [m, setM] = useState<{ lufs: number | null; tp: number | null } | 'busy' | 'error'>('busy');
  useEffect(() => {
    if (!dir || !current || pcmRev === 0) return;
    let live = true;
    setM('busy');
    getBackend()
      .analyze(`${dir}/${current}`, [])
      .then((r) => live && setM({ lufs: r.audio.integratedLufs, tp: r.audio.truePeakDbtp }))
      .catch(() => live && setM('error'));
    return () => {
      live = false;
    };
  }, [dir, current, pcmRev]);
  return (
    <section className="ton-card" aria-labelledby="ton-analyse-h" data-testid="ton-analyse">
      <h2 id="ton-analyse-h" className="ws-h">
        Analyse
      </h2>
      <dl className="meter-values">
        <div>
          <dt>Lautheit (integriert)</dt>
          <dd>{m === 'busy' ? 'misst …' : m === 'error' ? 'nicht messbar' : `${formatDb(m.lufs)} LUFS`}</dd>
        </div>
        <div>
          <dt>True Peak</dt>
          <dd>{typeof m === 'object' ? `${formatDb(m.tp)} dBTP` : '–'}</dd>
        </div>
        <div>
          <dt>Länge</dt>
          <dd>{fmtDuration(act.duration())}</dd>
        </div>
      </dl>
    </section>
  );
}

function MarkersPanel() {
  const doc = useTon((s) => s.doc);
  if (!doc) return null;
  return (
    <section className="ton-card" aria-labelledby="ton-marken-h">
      <h2 id="ton-marken-h" className="ws-h">
        Marken
      </h2>
      {doc.markers.length === 0 ? (
        <p className="muted">Noch keine Marken. Mit M setzt du eine an der Schreibmarke.</p>
      ) : (
        <ul className="ton-markers">
          {doc.markers.map((m, i) => (
            <li key={`${m.t}-${i}`}>
              <button type="button" className="link-btn ton-mtime" onClick={() => act.setCursor(m.t)} aria-label={`Zu ${m.name} bei ${fmtTime(m.t, true)}`}>
                {fmtTime(m.t, true)}
              </button>
              <input type="text" aria-label={`Name der Marke bei ${fmtTime(m.t, true)}`} value={m.name} maxLength={80} onChange={(e) => store().commit(renameMarker(doc, i, e.target.value))} />
              <button type="button" className="icon-btn" aria-label={`${m.name} entfernen`} onClick={() => store().commit(removeMarker(doc, i))}>
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function HistoryPanel() {
  const doc = useTon((s) => s.doc);
  if (!doc) return null;
  return (
    <section className="ton-card" aria-labelledby="ton-verlauf-h">
      <h2 id="ton-verlauf-h" className="ws-h">
        Verlauf
      </h2>
      <ol className="ton-history">
        {doc.history.map((h) => (
          <li key={h.path} aria-current={h.path === doc.current ? 'step' : undefined} className={h.path === doc.current ? 'is-current' : undefined}>
            {h.label}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Das Ton-Programm (Audition-artig, eigenes Design, immer dunkel): Wellenform in der Mitte, Pegel, Analyse, Marken und Verlauf rechts.
 * Eigene Tastenkürzel nach Audition.
 */
export function TonWorkspace({ project }: { project: TonProject }) {
  const navigate = useNavigate();
  const doc = useTon((s) => s.doc);
  const status = useTon((s) => s.status);
  const restored = useTon((s) => s.restoredFromBackup);
  const saveError = useTon((s) => s.saveError);
  const playing = useTonUi((s) => s.playing);
  const busy = useTonUi((s) => s.busy);
  const notice = useTonUi((s) => s.notice);
  const effect = useTonUi((s) => s.effect);
  const shortcutsOpen = useTonUi((s) => s.shortcutsOpen);
  const exportOpen = useTonUi((s) => s.exportOpen);
  const versionsOpen = useTonUi((s) => s.versionsOpen);
  const selection = useTonUi((s) => s.selection);
  const cursor = useTonUi((s) => s.cursor);
  const viewStart = useTonUi((s) => s.viewStart);
  const viewSpan = useTonUi((s) => s.viewSpan);
  const autosaveMinutes = useApp((s) => s.state?.settings.autosaveMinutes ?? DEFAULT_AUTOSAVE_MINUTES);
  const sheetOpen = shortcutsOpen || exportOpen || versionsOpen || effect !== null;
  const current = doc?.current;

  useEffect(() => {
    ui().reset();
    clearLoaded();
    return () => {
      player.stop();
      ui().reset();
      clearLoaded();
    };
  }, [project.id]);

  // Aktuelle WAV laden (beim Öffnen, nach Rückgängig/Wiederholen oder einer anderen Version).
  useEffect(() => {
    if (status === 'ready' && current) {
      const sel = store().doc?.selection;
      if (sel && !ui().selection) ui().set({ selection: sel });
      void act.loadCurrent();
    }
  }, [status, current]);

  const handlers = useMemo<TonHandlers>(
    () => ({
      play: act.togglePlay,
      toStart: () => act.setCursor(0),
      toEnd: () => act.setCursor(act.duration()),
      zoomIn: act.zoomIn,
      zoomOut: act.zoomOut,
      zoomFull: act.zoomFull,
      marker: act.addMarkerAtCursor,
      cut: () => void act.cutSelection(),
      copy: act.copySelection,
      paste: () => void act.pasteClip(),
      remove: () => void act.deleteSelection(),
      selectAll: act.selectAll,
      undo: act.undo,
      redo: act.redo,
      help: () => ui().set({ shortcutsOpen: !ui().shortcutsOpen }),
    }),
    [],
  );
  useTonKeys(handlers, !sheetOpen && status === 'ready' && doc !== null && busy === null);
  useTonKeys({ help: handlers.help }, !sheetOpen && status === 'ready' && (doc === null || busy !== null));

  return (
    <main className="main werkstatt">
      <div className="ws ton">
        <header className="ws-bar">
          <button
            type="button"
            className="btn btn-small"
            title="Zur Projektübersicht"
            onClick={() => {
              act.stop();
              void store().flush();
              navigate('/projekte?app=ton');
            }}
          >
            <LayoutGrid aria-hidden="true" /> Projekte
          </button>
          <h1 className="ws-title">{project.name}</h1>
          <span className="ws-format" aria-hidden="true" />
          <SaveStatus />
          <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void act.openFile()}>
            <FileAudio aria-hidden="true" /> {doc ? 'Andere Datei öffnen …' : 'Datei öffnen …'}
          </button>
          <EffectsMenu disabled={!doc || busy !== null} />
          <button type="button" className="btn btn-small" disabled={!doc} onClick={() => ui().set({ exportOpen: true })}>
            <Download aria-hidden="true" /> Exportieren …
          </button>
          <button type="button" className="btn btn-small" disabled={!doc} onClick={() => ui().set({ versionsOpen: true })}>
            <History aria-hidden="true" /> Ältere Version …
          </button>
          <button type="button" className="btn btn-small" title="Tastenkürzel – ⌘/" onClick={() => ui().set({ shortcutsOpen: true })}>
            <Keyboard aria-hidden="true" /> Tastenkürzel
          </button>
        </header>
        {saveError && (
          <div className="banner ws-banner" role="alert">
            <span>Ton-Projekt speichern fehlgeschlagen – neuer Versuch …</span>
          </div>
        )}
        {restored && (
          <div className="banner ws-banner" role="status">
            <span>Letzte Sicherung des Projekts geladen</span>
            <button type="button" className="icon-btn" aria-label="Hinweis schließen" onClick={() => store().dismissRestored()}>
              <X aria-hidden="true" />
            </button>
          </div>
        )}
        {!doc ? (
          <div className="ton-empty">
            <p>Öffne eine Audio- oder Videodatei. Bei einem Video wird der Ton als WAV herausgezogen.</p>
            <button type="button" className="btn btn-primary" disabled={busy !== null || status !== 'ready'} onClick={() => void act.openFile()}>
              <FileAudio aria-hidden="true" /> Datei öffnen …
            </button>
            <p role="status" className="muted">
              {busy ?? notice ?? ''}
            </p>
          </div>
        ) : (
          <div className="ton-mid">
            <div className="ton-center">
              <EditBar />
              <WaveView />
              <div className="ton-transport" role="group" aria-label="Wiedergabe">
                <button type="button" className="motion-ibtn" aria-label="Zum Anfang" onClick={() => act.setCursor(0)}>
                  <SkipBack aria-hidden="true" />
                </button>
                <button type="button" className="motion-ibtn" aria-label={playing ? 'Anhalten' : 'Abspielen'} aria-pressed={playing} onClick={act.togglePlay}>
                  {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                </button>
                <button type="button" className="motion-ibtn" aria-label="Zum Ende" onClick={() => act.setCursor(act.duration())}>
                  <SkipForward aria-hidden="true" />
                </button>
                <button type="button" className="motion-ibtn" aria-label="Hineinzoomen" onClick={act.zoomIn}>
                  <ZoomIn aria-hidden="true" />
                </button>
                <button type="button" className="motion-ibtn" aria-label="Herauszoomen" onClick={act.zoomOut}>
                  <ZoomOut aria-hidden="true" />
                </button>
                <button type="button" className="btn btn-small" onClick={act.zoomFull} title="Ganz herauszoomen – ⌘0">
                  Alles zeigen
                </button>
                <label className="sr-only" htmlFor="ton-scroll">
                  Ansicht verschieben
                </label>
                <input id="ton-scroll" className="ton-scroll" type="range" min={0} max={1000} value={act.duration() > viewSpan ? Math.round((viewStart / (act.duration() - viewSpan)) * 1000) : 0} disabled={act.duration() <= viewSpan + 0.001} onChange={(e) => act.scrollTo((Number(e.target.value) / 1000) * (act.duration() - viewSpan))} />
                <span className="ton-time" data-testid="ton-time">
                  {fmtTime(cursor, true)}
                </span>
                <span className="ton-sel" role="status" data-testid="ton-selection">
                  {busy ?? (selection ? `Auswahl ${fmtTime(selection.start, true)} – ${fmtTime(selection.end, true)}` : 'Keine Auswahl')}
                </span>
              </div>
              {notice && (
                <div className="ton-notice" role="status">
                  <span>{notice}</span>
                  <button type="button" className="motion-ibtn" aria-label="Hinweis schließen" onClick={() => ui().set({ notice: null })}>
                    <X aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
            <aside className="ton-side" aria-label="Pegel, Analyse, Marken und Verlauf">
              <LevelMeter engine={player} />
              <AnalysisPanel />
              <MarkersPanel />
              <HistoryPanel />
            </aside>
          </div>
        )}
      </div>
      {shortcutsOpen && <TonShortcuts onClose={() => ui().set({ shortcutsOpen: false })} />}
      {exportOpen && <TonExportSheet onClose={() => ui().set({ exportOpen: false })} />}
      {effect && <EffectDialog kind={effect} onClose={() => ui().set({ effect: null })} />}
      {versionsOpen && (
        <VersionSheet
          minutes={autosaveMinutes}
          onClose={() => ui().set({ versionsOpen: false })}
          source={{
            list: () => store().listVersions(),
            restore: (name, backup) => store().restoreVersion(name, backup),
            restored: (message) => ui().set({ selection: null, notice: message }),
          }}
        />
      )}
    </main>
  );
}
