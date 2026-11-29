import { create } from 'zustand';
import { getBackend } from '../backend';
import type { Backend } from '../backend/Backend';
import type { VersionInfo } from '../backend/types';
import { maskFile, maskKey, newBildDoc, sanitizeBildDoc } from '../domain/bild/doc';
import { maskEmpty, type Mask } from '../domain/bild/mask';
import { BildHistory, TILE, changedTiles, type PixelPatch, type Tile } from '../domain/bild/history';
import { layerFile, type BildDoc, type Rect } from '../domain/bild/types';
import { base64ToBytes } from '../domain/bild/version';
import { folderOf, type BildProject } from '../domain/projects';
import { uuid } from '../domain/uuid';
import { CanvasPixels, MemoryPixels, fillGray, hasCanvas2d, type LayerPixels } from './bildPixels';

export const BILD_SAVE_DEBOUNCE_MS = 2000;
export const BILD_SWITCH_ERROR = 'Wechsel nicht möglich – Bild konnte nicht gespeichert werden';

export type BildStatus = 'idle' | 'loading' | 'ready' | 'error';
/** Ein Eintrag im Bedienfeld „Protokoll“. */
export type StepInfo = { id: number; label: string };

export interface BildStore {
  status: BildStatus;
  project: BildProject | null;
  dir: string | null;
  doc: BildDoc | null;
  /** Schritte des Protokolls (ältester zuerst) und der aktuelle. */
  steps: StepInfo[];
  stepIndex: number;
  canUndo: boolean;
  canRedo: boolean;
  /** Auswahl (Teil des Protokolls: Rückgängig stellt sie wieder her); nicht gespeichert. */
  selection: Mask | null;
  /** Zählt hoch, wenn sich Pixel einer Ebene ändern (Zusammensetzen, Miniaturen). */
  pixelRev: number;
  saveError: boolean;
  savePending: boolean;
  savedAt: number | null;
  versionError: boolean;
  /** Zählt jede Änderung hoch (nie zurückgesetzt); der Sicherungstakt vergleicht damit. */
  rev: number;
  versionedRev: number;
  loadError: string | null;
  /** Einzelne Ebenen ließen sich nicht lesen (das Dokument ist trotzdem offen). */
  loadWarning: string | null;
  restoredFromBackup: boolean;
  switchError: string | null;
  /** Öffnet das Bild-Projekt (legt das Dokument bei Bedarf an); ungesicherte Änderungen eines anderen werden vorher gesichert. */
  open(p: BildProject, backend?: Backend): Promise<boolean>;
  /** Sichert und schließt das offene Bild (Wechsel zu einem Schnitt-Projekt). `false`, wenn das Sichern scheitert. */
  close(): Promise<boolean>;
  /**
   * Neuer Protokollschritt mit Dokumentstand `doc`. `patches` = Vorher-Kacheln geänderter Pixel, `touched` = Ebenen, deren Pixel
   * sich geändert haben (werden gesichert). `coalesce`: eine Geste (Regler) bleibt ein Schritt.
   */
  commit(label: string, doc: BildDoc, opts?: { patches?: PixelPatch[]; touched?: string[]; coalesce?: string; selection?: Mask | null }): void;
  /** Auswahl setzen (eigener Protokollschritt, z. B. „Auswahl aufheben“); `null` hebt auf. */
  setSelection(label: string, m: Mask | null): void;
  /** Pixel einer Ebene im Rechteck `r` (Ebenen-Koordinaten) ersetzen, als Schritt mit Vorher-Kacheln. `before`: Schritte davor (z. B. Ebene vergrößert). */
  paintRect(label: string, layerId: string, r: Rect, data: Uint8ClampedArray, doc?: BildDoc, before?: PixelPatch[]): boolean;
  /** Aktive Ebene wählen (kein eigener Protokollschritt, wie in Photoshop). */
  select(layerId: string | null): void;
  endGesture(): void;
  undo(): void;
  redo(): void;
  /** Klick im Protokoll: zu diesem Schritt springen. */
  goTo(index: number): void;
  flush(): Promise<void>;
  saveVersion(name: string): Promise<boolean>;
  listVersions(): Promise<VersionInfo[]>;
  restoreVersion(name: string, backupName: string): Promise<void>;
  dismissRestored(): void;
}

let backend: Backend | null = null;
let history: BildHistory | null = null;
let pixels: LayerPixels | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
let gesture: string | null = null;
let openToken = 0;
let inFlight: { key: string; promise: Promise<boolean> } | null = null;
/** Sichern läuft nacheinander (PNGs, dann `bild.json`): ein späteres Sichern überholt nie ein früheres. */
let chain: Promise<void> = Promise.resolve();
/** Änderungszähler der Pixel je Ebene und der zuletzt gesicherte Stand. */
const layerRev = new Map<string, number>();
const savedRev = new Map<string, number>();

/** Pixel-Speicher der Ebenen (Canvas in der App; ohne Canvas, etwa in jsdom, ein Speicherpuffer). */
export function bildPixels(): LayerPixels {
  if (!pixels) pixels = hasCanvas2d() ? new CanvasPixels() : new MemoryPixels();
  return pixels;
}
/** Nur Tests: eigener Pixel-Speicher. */
export function setBildPixelsForTests(p: LayerPixels): void {
  pixels = p;
}

function cancelTimer() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

/** Pixel einer Ebene haben sich geändert (wird beim nächsten Sichern als PNG geschrieben). */
export function markPixels(id: string): void {
  layerRev.set(id, (layerRev.get(id) ?? 0) + 1);
}
const pixelDirty = (id: string) => (layerRev.get(id) ?? 0) !== (savedRev.get(id) ?? -1);

const EMPTY = {
  selection: null as Mask | null,
  status: 'idle' as BildStatus,
  project: null,
  dir: null,
  doc: null,
  steps: [] as StepInfo[],
  stepIndex: 0,
  canUndo: false,
  canRedo: false,
  saveError: false,
  savePending: false,
  savedAt: null as number | null,
  versionError: false,
  loadError: null,
  loadWarning: null,
  restoredFromBackup: false,
  switchError: null,
};

/** Laufzeit-Flächen, die kein Schritt mehr kennt, freigeben. */
function collectGarbage(): void {
  if (!history || !pixels) return;
  const keep = history.referencedLayers();
  for (const id of pixels.ids()) if (!keep.has(id)) pixels.drop(id);
}

/** Pixel der Pixelebenen laden (fehlt eine Datei: leere Fläche). Gibt die Namen nicht lesbarer Ebenen zurück. */
async function loadLayers(b: Backend, dir: string, doc: BildDoc, px: LayerPixels): Promise<string[]> {
  const failed: string[] = [];
  await Promise.all(
    doc.layers.map(async (l) => {
      if (l.mask) {
        // Maske: Graustufen-PNG; fehlt sie, ist die Ebene ganz sichtbar (weiß).
        const key = maskKey(l.id);
        let mb: Uint8Array | null = null;
        try {
          mb = await b.readImageFile(`${dir}/${maskFile(l.id)}`);
        } catch {
          failed.push(`Maske von „${l.name}“`);
        }
        let ok = false;
        if (mb) {
          try {
            await px.decode(key, mb, l.mask.w, l.mask.h);
            ok = true;
          } catch {
            failed.push(`Maske von „${l.name}“`);
          }
        }
        if (!ok) fillGray(px, key, l.mask.w, l.mask.h, 255);
      }
      if (l.kind !== 'pixel') return;
      let bytes: Uint8Array | null = null;
      try {
        bytes = await b.readImageFile(`${dir}/${layerFile(l.id)}`);
      } catch {
        failed.push(`Ebene „${l.name}“`);
      }
      if (bytes) {
        try {
          await px.decode(l.id, bytes, l.width, l.height);
          return;
        } catch {
          failed.push(`Ebene „${l.name}“`);
        }
      }
      px.create(l.id, l.width, l.height);
    }),
  );
  return failed;
}

const warningFor = (names: string[]) => {
  if (!names.length) return null;
  if (names.length > 1) return `${names.length} Ebenen oder Masken ließen sich nicht lesen und sind zurückgesetzt (leer bzw. ganz sichtbar).`;
  return names[0].startsWith('Maske') ? `Die ${names[0]} ließ sich nicht lesen; die Ebene ist ganz sichtbar.` : `Die ${names[0]} ließ sich nicht lesen und ist leer.`;
};

export const useBild = create<BildStore>()((set, get) => {
  const doFlush = async (): Promise<void> => {
    cancelTimer();
    const { doc, dir } = get();
    const b = backend;
    const px = pixels;
    if (!dirty || !b || !doc || !dir || !px) return;
    dirty = false;
    try {
      // Erst die geänderten Pixelebenen, dann das Dokument: `bild.json` verweist nie auf ein ungeschriebenes PNG einer neuen Ebene.
      for (const l of doc.layers) {
        if (l.kind === 'pixel' && pixelDirty(l.id) && px.has(l.id)) {
          const rev = layerRev.get(l.id) ?? 0;
          const png = await px.encodePng(l.id);
          await b.writeFile(dir, layerFile(l.id), png);
          savedRev.set(l.id, rev);
        }
        const mk = maskKey(l.id);
        if (l.mask && pixelDirty(mk) && px.has(mk)) {
          const rev = layerRev.get(mk) ?? 0;
          const png = await px.encodePng(mk);
          await b.writeFile(dir, maskFile(l.id), png);
          savedRev.set(mk, rev);
        }
      }
      await b.saveBild(dir, doc);
      if (get().dir !== dir) return;
      set({ savedAt: Date.now(), savePending: dirty });
      if (get().saveError) set({ saveError: false });
    } catch {
      dirty = true;
      if (get().dir !== dir) return;
      set({ saveError: true });
      cancelTimer();
      timer = setTimeout(() => void flush(), BILD_SAVE_DEBOUNCE_MS);
    }
  };
  const flush = (): Promise<void> => {
    const run = chain.then(doFlush);
    chain = run.catch(() => undefined);
    return run;
  };
  const scheduleSave = () => {
    dirty = true;
    set({ rev: get().rev + 1, savePending: true });
    cancelTimer();
    timer = setTimeout(() => void flush(), BILD_SAVE_DEBOUNCE_MS);
  };
  /** Stand des Protokolls in den Store spiegeln. */
  const sync = (pixelsChanged: boolean) => {
    if (!history) return;
    set({
      doc: history.present,
      steps: history.steps.map((s) => ({ id: s.id, label: s.label })),
      stepIndex: history.index,
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      selection: history.selection,
      ...(pixelsChanged ? { pixelRev: get().pixelRev + 1 } : {}),
    });
    scheduleSave();
  };

  const reset = () => {
    cancelTimer();
    dirty = false;
    gesture = null;
    history = null;
    layerRev.clear();
    savedRev.clear();
    bildPixels().clear();
  };

  const doOpen = async (p: BildProject, b: Backend, token: number) => {
    reset();
    backend = b;
    set({ ...EMPTY, status: 'loading', project: p, versionedRev: get().rev });
    let dir: string;
    let loaded;
    try {
      dir = await b.projectDir(folderOf(p));
      loaded = await b.loadBild(dir);
    } catch (e) {
      if (token === openToken) set({ status: 'error', loadError: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (token !== openToken) return;
    let doc: BildDoc;
    let created = false;
    if (loaded.value === null) {
      doc = newBildDoc(p.bild, uuid());
      created = true;
    } else {
      const clean = sanitizeBildDoc(loaded.value);
      if (!clean) {
        // Unlesbares Dokument nicht überschreiben.
        set({ status: 'error', loadError: 'Das Bilddokument ist beschädigt.' });
        return;
      }
      doc = clean;
    }
    const px = bildPixels();
    const failed = created ? [] : await loadLayers(b, dir, doc, px);
    if (token !== openToken) return;
    if (created) for (const l of doc.layers) if (l.kind === 'pixel') px.create(l.id, l.width, l.height);
    for (const l of doc.layers) {
      if (l.mask) {
        layerRev.set(maskKey(l.id), 0);
        if (!created) savedRev.set(maskKey(l.id), 0);
      }
      if (l.kind !== 'pixel') continue;
      layerRev.set(l.id, 0);
      // Neu angelegt: beim ersten Sichern schreiben. Nicht lesbare Ebenen bleiben auf der Platte, bis du darauf malst.
      if (!created) savedRev.set(l.id, 0);
    }
    history = new BildHistory(doc);
    set({
      status: 'ready',
      dir,
      doc,
      steps: history.steps.map((s) => ({ id: s.id, label: s.label })),
      stepIndex: 0,
      canUndo: false,
      canRedo: false,
      restoredFromBackup: loaded.restoredFromBackup,
      loadWarning: warningFor(failed),
      pixelRev: get().pixelRev + 1,
    });
    if (created) {
      // Das neue Dokument muss ein sofortiges Neuladen überleben.
      dirty = true;
      await flush();
    }
  };

  /** Wartet auf das laufende Sichern: `true`, wenn danach nichts Ungesichertes bleibt. */
  const persisted = async (): Promise<boolean> => {
    await chain;
    return !dirty && !get().saveError;
  };

  return {
    ...EMPTY,
    pixelRev: 0,
    rev: 0,
    versionedRev: 0,

    open(p, b = getBackend()) {
      const cur = get();
      const key = p.id;
      if (cur.project?.id === key && cur.status === 'ready' && backend === b) {
        if (cur.switchError) set({ switchError: null });
        if (cur.project !== p) set({ project: p });
        return Promise.resolve(true);
      }
      if (inFlight && inFlight.key === key) return inFlight.promise;
      const token = ++openToken;
      const run = async (): Promise<boolean> => {
        if (dirty) {
          await flush();
          if (dirty) {
            if (token === openToken) set({ switchError: BILD_SWITCH_ERROR });
            return false;
          }
        }
        await doOpen(p, b, token);
        return token === openToken;
      };
      const promise = run().finally(() => {
        if (inFlight?.promise === promise) inFlight = null;
      });
      inFlight = { key, promise };
      return promise;
    },

    async close() {
      if (get().status === 'idle' && !get().project) return true;
      if (dirty) {
        await flush();
        if (dirty) {
          set({ switchError: BILD_SWITCH_ERROR });
          return false;
        }
      }
      await chain;
      openToken++;
      reset();
      set({ ...EMPTY });
      return true;
    },

    commit(label, doc, opts = {}) {
      if (!history) return;
      const touched = new Set([...(opts.touched ?? []), ...(opts.patches ?? []).map((p) => p.layerId)]);
      for (const id of touched) markPixels(id);
      if (opts.coalesce && gesture === opts.coalesce && history.canUndo) history.replace(doc, opts.patches, opts.selection);
      else history.push(label, doc, opts.patches, opts.selection);
      gesture = opts.coalesce ?? null;
      collectGarbage();
      sync(touched.size > 0);
    },

    setSelection(label, m) {
      const next = m && !maskEmpty(m) ? m : null;
      if (!history) {
        set({ selection: next });
        return;
      }
      if (history.selection === next) return;
      gesture = null;
      history.push(label, history.present, [], next);
      collectGarbage();
      sync(false);
    },

    paintRect(label, layerId, r, data, doc, prior = []) {
      const px = pixels;
      const cur = get().doc;
      if (!history || !px || !cur || !px.has(layerId)) return false;
      const before = px.read(layerId, r);
      if (!before) return false;
      // Vorher-Stand in Kacheln; unveränderte Kacheln fallen weg.
      const tiles: Tile[] = [];
      const T = TILE;
      for (let ty = 0; ty < r.h; ty += T) {
        for (let tx = 0; tx < r.w; tx += T) {
          const w = Math.min(T, r.w - tx);
          const h = Math.min(T, r.h - ty);
          const t = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) {
            const src = ((ty + y) * r.w + tx) * 4;
            t.set(before.subarray(src, src + w * 4), y * w * 4);
          }
          tiles.push({ x: r.x + tx, y: r.y + ty, w, h, data: t });
        }
      }
      px.write(layerId, r, data);
      const changed = changedTiles(tiles, (t) => px.read(layerId, t));
      if (!changed.length && (!doc || doc === cur) && !prior.length) return false;
      get().commit(label, doc ?? cur, { patches: [...prior, { layerId, tiles: changed }], touched: [layerId] });
      return true;
    },

    select(layerId) {
      const doc = get().doc;
      if (!history || !doc || doc.activeLayerId === layerId) return;
      if (layerId !== null && !doc.layers.some((l) => l.id === layerId)) return;
      const next = { ...doc, activeLayerId: layerId };
      history.amend(next);
      gesture = null;
      set({ doc: next });
      scheduleSave();
    },

    endGesture() {
      gesture = null;
    },

    undo() {
      if (!history?.canUndo || !pixels) return;
      gesture = null;
      const touched = history.undo(pixels);
      for (const id of touched) markPixels(id);
      sync(touched.length > 0);
    },

    redo() {
      if (!history?.canRedo || !pixels) return;
      gesture = null;
      const touched = history.redo(pixels);
      for (const id of touched) markPixels(id);
      sync(touched.length > 0);
    },

    goTo(index) {
      if (!history || !pixels || index === history.index) return;
      gesture = null;
      const touched = history.goTo(index, pixels);
      for (const id of touched) markPixels(id);
      sync(touched.length > 0);
    },

    flush,

    async saveVersion(name) {
      const { dir, doc } = get();
      const b = backend;
      if (!b || !dir || !doc) return false;
      await flush();
      if (get().dir !== dir || !(await persisted())) return false;
      const rev = get().rev;
      try {
        await b.saveBildVersion(dir, name);
      } catch {
        set({ versionError: true });
        return false;
      }
      if (get().dir === dir) set({ versionedRev: rev, versionError: false });
      return true;
    },

    async listVersions() {
      const { dir } = get();
      return backend && dir ? backend.listProjectVersions(dir) : [];
    },

    async restoreVersion(name, backupName) {
      const { dir, doc } = get();
      const b = backend;
      if (!b || !dir || !doc) throw new Error('Es ist kein Bild offen.');
      const token = openToken;
      const stillHere = () => token === openToken && get().dir === dir;
      let version;
      try {
        version = await b.restoreBildVersion(dir, name);
      } catch {
        throw new Error('Diese Version ließ sich nicht lesen. Es wurde nichts verändert.');
      }
      // Ebenen der Version erst in einen eigenen Speicher dekodieren: Scheitert etwas, bleibt der aktuelle Stand unberührt.
      const staged = new Map<string, Uint8Array>();
      for (const l of version.doc.layers) {
        for (const key of [l.kind === 'pixel' ? l.id : null, l.mask ? maskKey(l.id) : null]) {
          const b64 = key ? version.layers[key] : null;
          if (key && b64) {
            try {
              staged.set(key, base64ToBytes(b64));
            } catch {
              throw new Error('Diese Version ist beschädigt. Es wurde nichts verändert.');
            }
          }
        }
      }
      if (!(await get().saveVersion(backupName))) throw new Error('Der aktuelle Stand ließ sich nicht sichern. Es wurde nichts verändert.');
      if (!stillHere()) throw new Error('Das Projekt wurde inzwischen gewechselt. Es wurde nichts verändert.');
      const px = bildPixels();
      gesture = null;
      history = null;
      px.clear();
      layerRev.clear();
      savedRev.clear();
      const failed: string[] = [];
      for (const l of version.doc.layers) {
        if (l.mask) {
          const mk = maskKey(l.id);
          const mb = staged.get(mk);
          let mok = false;
          if (mb) {
            try {
              await px.decode(mk, mb, l.mask.w, l.mask.h);
              mok = true;
            } catch {
              failed.push(`Maske von „${l.name}“`);
            }
          }
          if (!mok) fillGray(px, mk, l.mask.w, l.mask.h, 255);
          markPixels(mk);
        }
        if (l.kind !== 'pixel') continue;
        const bytes = staged.get(l.id);
        let ok = false;
        if (bytes) {
          try {
            await px.decode(l.id, bytes, l.width, l.height);
            ok = true;
          } catch {
            failed.push(`Ebene „${l.name}“`);
          }
        }
        if (!ok) px.create(l.id, l.width, l.height);
        markPixels(l.id);
      }
      history = new BildHistory(version.doc, 'Version geladen');
      set({ loadWarning: warningFor(failed) });
      sync(true);
      await flush();
    },

    dismissRestored() {
      set({ restoredFromBackup: false });
    },
  };
});

/** Nur für Tests: Store, Protokoll, Pixel und Zeitgeber zurücksetzen. */
export function resetBildForTests(): void {
  cancelTimer();
  dirty = false;
  backend = null;
  history = null;
  gesture = null;
  inFlight = null;
  openToken++;
  chain = Promise.resolve();
  layerRev.clear();
  savedRev.clear();
  pixels?.clear();
  pixels = null;
  useBild.setState({ ...EMPTY, pixelRev: 0 });
}
