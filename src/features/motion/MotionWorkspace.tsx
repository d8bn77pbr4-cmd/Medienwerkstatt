import { Download, History, Image as ImageIcon, Keyboard, LayoutGrid, Pause, Play, Square, Circle, Type, RectangleHorizontal, SkipBack, SkipForward, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_AUTOSAVE_MINUTES } from '../../backend/types';
import type { MotionProject } from '../../domain/projects';
import { useApp } from '../../state/appStore';
import { useMotion } from '../../state/motionStore';
import { VersionSheet } from '../werkstatt/VersionSheet';
import * as act from './actions';
import { MotionExportSheet } from './MotionExportSheet';
import { useMotionKeys, type MotionHandlers } from './motionKeymap';
import { MotionShortcuts } from './MotionShortcuts';
import { useMotionUi } from './motionUi';
import { PropertiesPanel } from './PropertiesPanel';
import { clearImages } from './render';
import { TimelinePanel } from './TimelinePanel';
import { Viewer } from './Viewer';
import '../werkstatt/workspace.css';
import './motion.css';

const ui = () => useMotionUi.getState();
const motion = () => useMotion.getState();

/** „Gespeichert · 18:42“ wie im Schnitt; vorgelesen werden nur Fehler. */
function SaveStatus() {
  const saveError = useMotion((s) => s.saveError);
  const versionError = useMotion((s) => s.versionError);
  const pending = useMotion((s) => s.savePending);
  const savedAt = useMotion((s) => s.savedAt);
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

/** Wiedergabe: ein Zeitgeber mit `requestAnimationFrame`, der die Zeit aus der Uhr rechnet – ist die Darstellung zu langsam, werden Bilder übersprungen. */
function usePlayback() {
  const playing = useMotionUi((s) => s.playing);
  const fps = useMotion((s) => s.doc?.fps ?? 25);
  const frames = useMotion((s) => s.doc?.durationFrames ?? 1);
  useEffect(() => {
    if (!playing) return;
    const t0 = performance.now();
    const f0 = ui().time;
    let raf = 0;
    const tick = (now: number) => {
      const f = f0 + Math.floor(((now - t0) / 1000) * fps);
      if (f >= frames - 1) {
        ui().setTime(frames - 1);
        ui().setPlaying(false);
        return;
      }
      ui().setTime(f);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, fps, frames]);
}

/**
 * Das Motion-Programm (After-Effects-artig, eigenes Design, immer dunkel): Komposition in der Mitte, Eigenschaften rechts,
 * Zeitleiste unten. Eigene Tastenkürzel nach After Effects.
 */
export function MotionWorkspace({ project }: { project: MotionProject }) {
  const navigate = useNavigate();
  const restored = useMotion((s) => s.restoredFromBackup);
  const saveError = useMotion((s) => s.saveError);
  const status = useMotion((s) => s.status);
  const playing = useMotionUi((s) => s.playing);
  const shortcutsOpen = useMotionUi((s) => s.shortcutsOpen);
  const exportOpen = useMotionUi((s) => s.exportOpen);
  const versionsOpen = useMotionUi((s) => s.versionsOpen);
  const notice = useMotionUi((s) => s.notice);
  const autosaveMinutes = useApp((s) => s.state?.settings.autosaveMinutes ?? DEFAULT_AUTOSAVE_MINUTES);
  const sheetOpen = shortcutsOpen || exportOpen || versionsOpen;
  usePlayback();

  useEffect(() => {
    ui().reset();
    clearImages();
    return () => {
      ui().reset();
      clearImages();
    };
  }, [project.id]);

  const handlers = useMemo<MotionHandlers>(
    () => ({
      play: act.togglePlay,
      toStart: () => act.setTime(0),
      toEnd: () => act.setTime((motion().doc?.durationFrames ?? 1) - 1),
      showPos: (e) => act.showProps(['posX', 'posY'], e.shiftKey),
      showScale: (e) => act.showProps(['scale'], e.shiftKey),
      showRot: (e) => act.showProps(['rotation'], e.shiftKey),
      showOpacity: (e) => act.showProps(['opacity'], e.shiftKey),
      showAnchor: (e) => act.showProps(['anchorX', 'anchorY'], e.shiftKey),
      showAnimated: () => act.showProps('animated', false),
      prevKey: () => act.jumpKey(-1),
      nextKey: () => act.jumpKey(1),
      easyEase: act.easyEase,
      inPoint: () => act.layerToTime('in', 'move'),
      outPoint: () => act.layerToTime('out', 'move'),
      trimIn: () => act.layerToTime('in', 'trim'),
      trimOut: () => act.layerToTime('out', 'trim'),
      duplicate: () => {
        const id = ui().selectedId;
        if (id) act.duplicateLayer(id);
      },
      remove: () => {
        if (act.deleteKeys()) return;
        const id = ui().selectedId;
        if (id && !act.layerOf(id)?.locked) act.removeLayer(id);
      },
      undo: () => motion().undo(),
      redo: () => motion().redo(),
      help: () => ui().setShortcutsOpen(!ui().shortcutsOpen),
    }),
    [],
  );
  useMotionKeys(handlers, !sheetOpen && status === 'ready');

  return (
    <main className="main werkstatt">
      <div className="ws motion">
        <header className="ws-bar">
          <button
            type="button"
            className="btn btn-small"
            title="Zur Projektübersicht"
            onClick={() => {
              ui().setPlaying(false);
              void motion().flush();
              navigate('/projekte?app=motion');
            }}
          >
            <LayoutGrid aria-hidden="true" /> Projekte
          </button>
          <h1 className="ws-title">{project.name}</h1>
          <span className="ws-format" aria-hidden="true" />
          <SaveStatus />
          <button type="button" className="btn btn-small" onClick={act.addText}>
            <Type aria-hidden="true" /> Text
          </button>
          <button type="button" className="btn btn-small" onClick={() => act.addShape('rect')}>
            <RectangleHorizontal aria-hidden="true" /> Rechteck
          </button>
          <button type="button" className="btn btn-small" onClick={() => act.addShape('ellipse')}>
            <Circle aria-hidden="true" /> Ellipse
          </button>
          <button type="button" className="btn btn-small" onClick={act.addSolid}>
            <Square aria-hidden="true" /> Fläche
          </button>
          <button type="button" className="btn btn-small" onClick={() => void act.addImage()}>
            <ImageIcon aria-hidden="true" /> Bild …
          </button>
          <button type="button" className="btn btn-small" onClick={() => ui().setExportOpen(true)}>
            <Download aria-hidden="true" /> Rendern …
          </button>
          <button type="button" className="btn btn-small" onClick={() => ui().setVersionsOpen(true)}>
            <History aria-hidden="true" /> Ältere Version …
          </button>
          <button type="button" className="btn btn-small" title="Tastenkürzel – ⌘/" onClick={() => ui().setShortcutsOpen(true)}>
            <Keyboard aria-hidden="true" /> Tastenkürzel
          </button>
        </header>
        {saveError && (
          <div className="banner ws-banner" role="alert">
            <span>Motion-Projekt speichern fehlgeschlagen – neuer Versuch …</span>
          </div>
        )}
        {restored && (
          <div className="banner ws-banner" role="status">
            <span>Letzte Sicherung des Projekts geladen</span>
            <button type="button" className="icon-btn" aria-label="Hinweis schließen" onClick={() => motion().dismissRestored()}>
              <X aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="motion-mid">
          <div className="motion-center">
            <Viewer />
            <div className="motion-transport" role="group" aria-label="Wiedergabe">
              <button type="button" className="motion-ibtn" aria-label="Zum Anfang" onClick={() => act.setTime(0)}>
                <SkipBack aria-hidden="true" />
              </button>
              <button type="button" className="motion-ibtn" aria-label={playing ? 'Anhalten' : 'Abspielen'} aria-pressed={playing} onClick={act.togglePlay}>
                {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
              </button>
              <button type="button" className="motion-ibtn" aria-label="Zum Ende" onClick={() => act.setTime((motion().doc?.durationFrames ?? 1) - 1)}>
                <SkipForward aria-hidden="true" />
              </button>
              <span className="motion-notice" role="status">
                {notice ?? ''}
              </span>
              {notice && (
                <button type="button" className="motion-ibtn" aria-label="Hinweis schließen" onClick={() => ui().showNotice(null)}>
                  <X aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <PropertiesPanel />
        </div>
        <TimelinePanel />
      </div>
      {shortcutsOpen && <MotionShortcuts onClose={() => ui().setShortcutsOpen(false)} />}
      {exportOpen && <MotionExportSheet onClose={() => ui().setExportOpen(false)} />}
      {versionsOpen && (
        <VersionSheet
          minutes={autosaveMinutes}
          onClose={() => ui().setVersionsOpen(false)}
          source={{
            list: () => motion().listVersions(),
            restore: (name, backup) => motion().restoreVersion(name, backup),
            restored: (message) => {
              ui().select(null);
              ui().showNotice(message);
            },
          }}
        />
      )}
    </main>
  );
}
