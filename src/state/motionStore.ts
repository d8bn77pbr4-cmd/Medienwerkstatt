import { create } from 'zustand';
import { getBackend } from '../backend';
import type { Backend } from '../backend/Backend';
import type { VersionInfo } from '../backend/types';
import { newMotionDoc, sanitizeMotionDoc } from '../domain/motion/doc';
import { base64ToBytes } from '../domain/bild/version';
import type { MotionDoc } from '../domain/motion/types';
import type { MotionVersion } from '../domain/motion/version';
import { folderOf, type MotionProject } from '../domain/projects';

export const MOTION_SAVE_DEBOUNCE_MS = 2000;
export const MOTION_SWITCH_ERROR = 'Wechsel nicht möglich – Motion-Projekt konnte nicht gespeichert werden';
const HISTORY_MAX = 200;

export type MotionStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface MotionStore {
  status: MotionStatus;
  project: MotionProject | null;
  dir: string | null;
  doc: MotionDoc | null;
  canUndo: boolean;
  canRedo: boolean;
  saveError: boolean;
  savePending: boolean;
  savedAt: number | null;
  versionError: boolean;
  /** Zählt jede Änderung hoch; der Sicherungstakt vergleicht damit. */
  rev: number;
  versionedRev: number;
  loadError: string | null;
  restoredFromBackup: boolean;
  switchError: string | null;
  open(p: MotionProject, backend?: Backend): Promise<boolean>;
  close(): Promise<boolean>;
  /** Neuer Stand des Dokuments als Schritt; gleicher `coalesce`-Schlüssel hintereinander (Ziehen, Tippen) bleibt ein Schritt. */
  commit(doc: MotionDoc, coalesce?: string): void;
  endGesture(): void;
  undo(): void;
  redo(): void;
  flush(): Promise<void>;
  saveVersion(name: string): Promise<boolean>;
  listVersions(): Promise<VersionInfo[]>;
  restoreVersion(name: string, backupName: string): Promise<void>;
  dismissRestored(): void;
}

let backend: Backend | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
let past: MotionDoc[] = [];
let future: MotionDoc[] = [];
let gesture: string | null = null;
let openToken = 0;
let inFlight: { key: string; promise: Promise<boolean> } | null = null;
let chain: Promise<void> = Promise.resolve();

const cancelTimer = () => {
  if (timer !== null) clearTimeout(timer);
  timer = null;
};

const EMPTY = {
  status: 'idle' as MotionStatus,
  project: null,
  dir: null,
  doc: null,
  canUndo: false,
  canRedo: false,
  saveError: false,
  savePending: false,
  savedAt: null as number | null,
  versionError: false,
  loadError: null,
  restoredFromBackup: false,
  switchError: null,
};

export const useMotion = create<MotionStore>()((set, get) => {
  const doFlush = async (): Promise<void> => {
    cancelTimer();
    const { doc, dir } = get();
    const b = backend;
    if (!dirty || !b || !doc || !dir) return;
    dirty = false;
    try {
      await b.saveMotion(dir, doc);
      if (get().dir !== dir) return;
      set({ savedAt: Date.now(), savePending: dirty, ...(get().saveError ? { saveError: false } : {}) });
    } catch {
      dirty = true;
      if (get().dir !== dir) return;
      set({ saveError: true });
      cancelTimer();
      timer = setTimeout(() => void flush(), MOTION_SAVE_DEBOUNCE_MS);
    }
  };
  const flush = (): Promise<void> => {
    const run = chain.then(doFlush);
    chain = run.catch(() => undefined);
    return run;
  };
  const changed = () => {
    dirty = true;
    set({ rev: get().rev + 1, savePending: true, canUndo: past.length > 0, canRedo: future.length > 0 });
    cancelTimer();
    timer = setTimeout(() => void flush(), MOTION_SAVE_DEBOUNCE_MS);
  };
  const reset = () => {
    cancelTimer();
    dirty = false;
    gesture = null;
    past = [];
    future = [];
  };

  const doOpen = async (p: MotionProject, b: Backend, token: number) => {
    reset();
    backend = b;
    set({ ...EMPTY, status: 'loading', project: p, versionedRev: get().rev });
    let dir: string;
    let loaded;
    try {
      dir = await b.projectDir(folderOf(p));
      loaded = await b.loadMotion(dir);
    } catch (e) {
      if (token === openToken) set({ status: 'error', loadError: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (token !== openToken) return;
    let doc: MotionDoc;
    const created = loaded.value === null;
    if (loaded.value === null) doc = newMotionDoc(p.motion);
    else {
      const clean = sanitizeMotionDoc(loaded.value);
      if (!clean) {
        // Unlesbares Dokument nicht überschreiben.
        set({ status: 'error', loadError: 'Das Motion-Dokument ist beschädigt.' });
        return;
      }
      doc = clean;
    }
    set({ status: 'ready', dir, doc, restoredFromBackup: loaded.restoredFromBackup });
    if (created) {
      // Das neue Dokument muss ein sofortiges Neuladen überleben.
      dirty = true;
      await flush();
    }
  };

  const persisted = async (): Promise<boolean> => {
    await chain;
    return !dirty && !get().saveError;
  };

  return {
    ...EMPTY,
    rev: 0,
    versionedRev: 0,

    open(p, b = getBackend()) {
      const cur = get();
      if (cur.project?.id === p.id && cur.status === 'ready' && backend === b) {
        if (cur.switchError) set({ switchError: null });
        if (cur.project !== p) set({ project: p });
        return Promise.resolve(true);
      }
      if (inFlight && inFlight.key === p.id) return inFlight.promise;
      const token = ++openToken;
      const run = async (): Promise<boolean> => {
        if (dirty) {
          await flush();
          if (dirty) {
            if (token === openToken) set({ switchError: MOTION_SWITCH_ERROR });
            return false;
          }
        }
        await doOpen(p, b, token);
        return token === openToken;
      };
      const promise = run().finally(() => {
        if (inFlight?.promise === promise) inFlight = null;
      });
      inFlight = { key: p.id, promise };
      return promise;
    },

    async close() {
      if (get().status === 'idle' && !get().project) return true;
      if (dirty) {
        await flush();
        if (dirty) {
          set({ switchError: MOTION_SWITCH_ERROR });
          return false;
        }
      }
      await chain;
      openToken++;
      reset();
      set({ ...EMPTY });
      return true;
    },

    commit(doc, coalesce) {
      const cur = get().doc;
      if (!cur || doc === cur) return;
      if (!(coalesce && gesture === coalesce && past.length)) {
        past.push(cur);
        if (past.length > HISTORY_MAX) past.shift();
      }
      future = [];
      gesture = coalesce ?? null;
      set({ doc });
      changed();
    },

    endGesture() {
      gesture = null;
    },

    undo() {
      const cur = get().doc;
      const prev = past.pop();
      if (!cur || !prev) return;
      future.push(cur);
      gesture = null;
      set({ doc: prev });
      changed();
    },

    redo() {
      const cur = get().doc;
      const next = future.pop();
      if (!cur || !next) return;
      past.push(cur);
      gesture = null;
      set({ doc: next });
      changed();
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
        await b.saveMotionVersion(dir, name);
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
      if (!b || !dir || !doc) throw new Error('Es ist kein Motion-Projekt offen.');
      const token = openToken;
      let version: MotionVersion;
      try {
        version = await b.restoreMotionVersion(dir, name);
      } catch {
        throw new Error('Diese Version ließ sich nicht lesen. Es wurde nichts verändert.');
      }
      // Bilder der Version in den Projektordner zurückschreiben (gleiche Dateinamen, gleicher Inhalt); fehlt eins dort, ist es wieder da.
      let imageBytes: [string, Uint8Array][];
      try {
        imageBytes = Object.entries(version.images).map(([file, b64]) => [file, base64ToBytes(b64)]);
      } catch {
        throw new Error('Diese Version ist beschädigt. Es wurde nichts verändert.');
      }
      if (!(await get().saveVersion(backupName))) throw new Error('Der aktuelle Stand ließ sich nicht sichern. Es wurde nichts verändert.');
      if (token !== openToken || get().dir !== dir) throw new Error('Das Projekt wurde inzwischen gewechselt. Es wurde nichts verändert.');
      for (const [file, bytes] of imageBytes) await b.writeFile(dir, file, bytes).catch(() => undefined);
      past = [];
      future = [];
      gesture = null;
      set({ doc: version.doc });
      changed();
      await flush();
    },

    dismissRestored() {
      set({ restoredFromBackup: false });
    },
  };
});

/** Nur für Tests: Store und Zeitgeber zurücksetzen. */
export function resetMotionForTests(): void {
  cancelTimer();
  dirty = false;
  backend = null;
  past = [];
  future = [];
  gesture = null;
  inFlight = null;
  openToken++;
  chain = Promise.resolve();
  useMotion.setState({ ...EMPTY });
}
