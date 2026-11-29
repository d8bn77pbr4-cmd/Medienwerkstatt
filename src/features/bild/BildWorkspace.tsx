import { Download, History, ImagePlus, Keyboard, LayoutGrid, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_AUTOSAVE_MINUTES } from '../../backend/types';
import { stepBrushSize, stepHardness } from '../../domain/bild/brush';
import { activeLayer, layerIndex } from '../../domain/bild/doc';
import type { BildProject } from '../../domain/projects';
import { useApp } from '../../state/appStore';
import { useBild } from '../../state/bildStore';
import { isTypingTarget } from '../werkstatt/keymap';
import { VersionSheet } from '../werkstatt/VersionSheet';
import { RechercheButton } from '../recherche/RechercheButton';
import * as act from './actions';
import { AdjustDialog, SelectionDialog } from './BildDialogs';
import { BildExportSheet } from './BildExportSheet';
import { BildShortcuts } from './BildShortcuts';
import { bildTooltip, useBildKeys, type BildHandlers } from './bildKeymap';
import { useBildUi, type BildTool } from './bildUi';
import { CanvasView } from './CanvasView';
import { ColorSheet } from './ColorSheet';
import { HistoryPanel, LayersPanel } from './LayersPanel';
import { Menubar } from './Menubar';
import { PropertiesPanel } from './PropertiesPanel';
import { OptionsBar } from './OptionsBar';
import { chooseTool, Toolbar } from './Toolbar';
import { centered, nextZoom, zoomAt, zoomLabel } from './view';
import '../werkstatt/workspace.css';
import './bild.css';

const ui = () => useBildUi.getState();
const bild = () => useBild.getState();

/** „Gespeichert · 18:42“ wie im Schnitt; vorgelesen werden nur Fehler. */
function SaveStatus() {
  const saveError = useBild((s) => s.saveError);
  const versionError = useBild((s) => s.versionError);
  const pending = useBild((s) => s.savePending);
  const savedAt = useBild((s) => s.savedAt);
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

function StatusBar() {
  const doc = useBild((s) => s.doc);
  const view = useBildUi((s) => s.view);
  const notice = useBildUi((s) => s.notice);
  const warning = useBild((s) => s.loadWarning);
  return (
    <div className="bild-status">
      <span className="tc" data-testid="bild-zoom">
        {zoomLabel(view.zoom)}
      </span>
      {doc && (
        <span className="tc" data-testid="bild-size">
          {doc.width}×{doc.height} px · {doc.ppi} ppi
        </span>
      )}
      <span className="bild-notice" role="status">
        {notice ?? warning ?? ''}
      </span>
      {notice && (
        <button type="button" className="bild-icon" aria-label="Hinweis schließen" onClick={() => ui().showNotice(null)}>
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const zoomBy = (dir: 1 | -1) => {
  const s = ui();
  s.setView(zoomAt(s.view, nextZoom(s.view.zoom, dir), { x: s.viewport.w / 2, y: s.viewport.h / 2 }));
};
const sizeBrush = (dir: 1 | -1) => {
  const which = ui().tool === 'eraser' ? 'eraser' : 'brush';
  ui().setPaint(which, { size: stepBrushSize(ui()[which].size, dir) });
};
const hardBrush = (dir: 1 | -1) => {
  const which = ui().tool === 'eraser' ? 'eraser' : 'brush';
  ui().setPaint(which, { hardness: stepHardness(ui()[which].hardness, dir) });
};
const tool = (t: BildTool) => () => chooseTool(t);
const cycle = (g: 'marquee' | 'fill' | 'shape') => {
  if (ui().editing) act.commitText();
  ui().cycle(g);
};
const onMove = (fn: () => void) => () => {
  if (ui().tool === 'move') fn();
};
const shiftLayer = (dir: 1 | -1) => {
  const doc = bild().doc;
  const l = doc ? activeLayer(doc) : null;
  if (doc && l) act.moveLayerTo(l.id, layerIndex(doc, l.id) + dir);
};

/**
 * Das Bildprogramm „Bild“ (Photoshop-artig, eigenes Design): Werkzeuge links, Optionsleiste oben, Arbeitsfläche in der Mitte,
 * Bedienfelder „Ebenen“ und „Protokoll“ rechts. Immer dunkel; eigene Tastenkürzel nach Photoshop.
 */
export function BildWorkspace({ project }: { project: BildProject }) {
  const navigate = useNavigate();
  const restored = useBild((s) => s.restoredFromBackup);
  const saveError = useBild((s) => s.saveError);
  const shortcutsOpen = useBildUi((s) => s.shortcutsOpen);
  const exportOpen = useBildUi((s) => s.exportOpen);
  const versionsOpen = useBildUi((s) => s.versionsOpen);
  const colorTarget = useBildUi((s) => s.colorTarget);
  const adjustDialog = useBildUi((s) => s.adjustDialog);
  const selectionDialog = useBildUi((s) => s.selectionDialog);
  const autosaveMinutes = useApp((s) => s.state?.settings.autosaveMinutes ?? DEFAULT_AUTOSAVE_MINUTES);
  const sheetOpen = shortcutsOpen || exportOpen || versionsOpen || colorTarget !== null || adjustDialog !== null || selectionDialog !== null;

  useEffect(() => {
    ui().resetForDoc();
    // Freistellen: Rahmen = ganzes Bild, solange das Werkzeug aktiv ist.
    const syncCrop = () => {
      const s = ui();
      const doc = bild().doc;
      if (s.tool === 'crop' && !s.crop && doc) s.setCrop({ x: 0, y: 0, w: doc.width, h: doc.height });
      if (s.tool !== 'crop' && s.crop) s.setCrop(null);
    };
    syncCrop();
    const off = useBildUi.subscribe((s, prev) => {
      if (s.tool !== prev.tool) syncCrop();
    });
    // Ändert sich das Dokument von außen (Rückgängig, Protokoll), endet „Frei transformieren“ ohne Übernahme.
    const offDoc = useBild.subscribe((s, prev) => {
      if (s.doc !== prev.doc && ui().transform) act.cancelTransform();
    });
    return () => {
      off();
      offDoc();
      if (ui().transform) act.cancelTransform();
      if (ui().editing) act.commitText();
      ui().resetForDoc();
    };
  }, [project.id]);

  const handlers = useMemo<BildHandlers>(
    () => ({
      'tool.move': tool('move'),
      'tool.marquee': tool('marquee'),
      'tool.marqueeCycle': () => cycle('marquee'),
      'tool.lasso': tool('lasso'),
      'tool.wand': tool('wand'),
      'tool.brush': tool('brush'),
      'tool.eraser': tool('eraser'),
      'tool.stamp': tool('stamp'),
      'tool.fill': tool('fill'),
      'tool.fillCycle': () => cycle('fill'),
      'tool.text': tool('text'),
      'tool.shape': tool('shape'),
      'tool.shapeCycle': () => cycle('shape'),
      'tool.crop': tool('crop'),
      'tool.eyedropper': tool('eyedropper'),
      'tool.hand': tool('hand'),
      'tool.zoom': tool('zoom'),
      'brush.smaller': () => sizeBrush(-1),
      'brush.bigger': () => sizeBrush(1),
      'brush.softer': () => hardBrush(-1),
      'brush.harder': () => hardBrush(1),
      'color.reset': () => ui().resetColors(),
      'color.swap': () => ui().swapColors(),
      'select.all': act.selectAll,
      'select.none': act.deselect,
      'select.invert': act.invertSelection,
      'select.feather': () => {
        if (ui().selection) ui().setSelectionDialog('feather');
        else ui().showNotice('Es gibt keine Auswahl. Zieh mit einem Auswahlwerkzeug eine auf.');
      },
      'transform.free': act.beginTransform,
      'adjust.levels': () => act.openAdjustDialog('levels'),
      'adjust.curves': () => act.openAdjustDialog('curves'),
      'adjust.hueSat': () => act.openAdjustDialog('hueSaturation'),
      'edit.clear': () => {
        if (ui().tool !== 'crop') act.clearSelection();
      },
      'edit.fillFg': () => act.fillWith('fg'),
      'edit.fillBg': () => act.fillWith('bg'),
      'layer.new': act.newLayer,
      'layer.copy': act.layerViaCopy,
      'layer.mergeDown': act.mergeDown,
      'layer.up': () => shiftLayer(1),
      'layer.down': () => shiftLayer(-1),
      'nudge.left': onMove(() => act.nudge(-1, 0)),
      'nudge.right': onMove(() => act.nudge(1, 0)),
      'nudge.up': onMove(() => act.nudge(0, -1)),
      'nudge.down': onMove(() => act.nudge(0, 1)),
      'nudge.left10': onMove(() => act.nudge(-10, 0)),
      'nudge.right10': onMove(() => act.nudge(10, 0)),
      'nudge.up10': onMove(() => act.nudge(0, -10)),
      'nudge.down10': onMove(() => act.nudge(0, 10)),
      'history.undo': () => bild().undo(),
      'history.redo': () => bild().redo(),
      'history.back': () => bild().undo(),
      'zoom.in': () => zoomBy(1),
      'zoom.out': () => zoomBy(-1),
      'zoom.fit': () => {
        const doc = bild().doc;
        if (doc) ui().fit(doc);
      },
      'zoom.actual': () => {
        const doc = bild().doc;
        if (doc) ui().setView(centered({ w: doc.width, h: doc.height }, ui().viewport, 1));
      },
      'export.as': () => ui().setExportOpen(true),
      'help.shortcuts': () => ui().setShortcutsOpen(!ui().shortcutsOpen),
      'crop.apply': () => {
        if (ui().transform) act.commitTransform();
        else if (ui().tool === 'crop') act.applyCrop();
      },
    }),
    [],
  );
  useBildKeys(handlers, !sheetOpen);

  // Leertaste halten: Hand; Esc beim Freistellen: Rahmen zurücksetzen.
  useEffect(() => {
    if (sheetOpen) return;
    const down = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.key === ' ') {
        if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
        e.preventDefault();
        ui().setSpaceHand(true);
      } else if (e.key === 'Escape' && ui().transform) {
        e.preventDefault();
        act.cancelTransform();
      } else if (e.key === 'Escape' && ui().tool === 'crop') {
        e.preventDefault();
        act.cancelCrop();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') ui().setSpaceHand(false);
    };
    const blur = () => ui().setSpaceHand(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [sheetOpen]);

  return (
    <main className="main werkstatt">
      <div className="ws bild">
        <header className="ws-bar">
          <button
            type="button"
            className="btn btn-small"
            title="Zur Projektübersicht"
            onClick={() => {
              if (ui().editing) act.commitText();
              void bild().flush();
              navigate('/projekte?app=bild');
            }}
          >
            <LayoutGrid aria-hidden="true" /> Projekte
          </button>
          <h1 className="ws-title">{project.name}</h1>
          <span className="ws-format" aria-hidden="true" />
          <SaveStatus />
          <button type="button" className="btn btn-small" onClick={() => void act.placeImage()}>
            <ImagePlus aria-hidden="true" /> Bild platzieren …
          </button>
          <button type="button" className="btn btn-small" title={bildTooltip('export.as')} onClick={() => ui().setExportOpen(true)}>
            <Download aria-hidden="true" /> Exportieren als …
          </button>
          <RechercheButton projectId={project.id} />
          <button type="button" className="btn btn-small" onClick={() => ui().setVersionsOpen(true)}>
            <History aria-hidden="true" /> Ältere Version …
          </button>
          <button type="button" className="btn btn-small" title={bildTooltip('help.shortcuts')} onClick={() => ui().setShortcutsOpen(true)}>
            <Keyboard aria-hidden="true" /> Tastenkürzel
          </button>
        </header>
        {saveError && (
          <div className="banner ws-banner" role="alert">
            <span>Bild speichern fehlgeschlagen – neuer Versuch …</span>
          </div>
        )}
        {restored && (
          <div className="banner ws-banner" role="status">
            <span>Letzte Sicherung des Bildes geladen</span>
            <button type="button" className="icon-btn" aria-label="Hinweis schließen" onClick={() => bild().dismissRestored()}>
              <X aria-hidden="true" />
            </button>
          </div>
        )}
        <Menubar />
        <OptionsBar />
        <div className="bild-mid">
          <Toolbar />
          <CanvasView />
          <div className="bild-side">
            <LayersPanel />
            <PropertiesPanel />
            <HistoryPanel />
          </div>
        </div>
        <StatusBar />
      </div>
      {shortcutsOpen && <BildShortcuts onClose={() => ui().setShortcutsOpen(false)} />}
      {exportOpen && <BildExportSheet onClose={() => ui().setExportOpen(false)} />}
      {adjustDialog && <AdjustDialog type={adjustDialog} onClose={() => ui().setAdjustDialog(null)} />}
      {selectionDialog && <SelectionDialog kind={selectionDialog} onClose={() => ui().setSelectionDialog(null)} />}
      {colorTarget && <ColorSheet which={colorTarget} onClose={() => ui().setColorTarget(null)} />}
      {versionsOpen && (
        <VersionSheet
          minutes={autosaveMinutes}
          onClose={() => ui().setVersionsOpen(false)}
          source={{
            list: () => bild().listVersions(),
            restore: (name, backup) => bild().restoreVersion(name, backup),
            restored: (message) => {
              ui().setSelection(null);
              ui().showNotice(message);
            },
          }}
        />
      )}
    </main>
  );
}
