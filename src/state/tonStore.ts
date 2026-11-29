import { create } from 'zustand';
import { getBackend } from '../backend';
import type { Backend } from '../backend/Backend';
import type { VersionInfo } from '../backend/types';
import { canRedo, canUndo, redoStep, sanitizeTonDoc, undoStep } from '../domain/ton/doc';
import type { TonDoc } from '../domain/ton/types';
import { folderOf, type TonProject } from '../domain/projects';

export const TON_SAVE_DEBOUNCE_MS = 2000;
export const TON_SWITCH_ERROR = 'Wechsel nicht möglich – Ton-Projekt konnte nicht gespeichert werden';

export type TonStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface TonStore {
  status: TonStatus;
  project: TonProject | null;
  dir: string | null;
  /** `null`, solange noch keine Datei geöffnet wurde. */
  doc: TonDoc | null;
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
  open(p: TonProject, backend?: Backend): Promise<boolean>;
  close(): Promise<boolean>;
  /** Neuer Stand des Dokuments (der Verlauf lebt im Dokument: `pushStep`, `undoStep`, `redoStep`). */
  commit(doc: TonDoc): void;
  /** Schritt zurück oder vor im Verlauf der WAVs. */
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
let openToken = 0;
let inFlight: { key: string; promise: Promise<boolean> } | null = null;
let chain: Promise<void> = Promise.resolve();

const cancelTimer = () => {
  if (timer !== null) clearTimeout(timer);
  timer = null;
};

const EMPTY = {
  status: 'idle' as TonStatus,
  project: null,
  dir: null,
  doc: null,
  saveError: false,
  savePending: false,
  savedAt: null as number | null,
  versionError: false,
  loadError: null,
  restoredFromBackup: false,
  switchError: null,
};

export const useTon = create<TonStore>()((set, get) => {
  const doFlush = async (): Promise<void> => {
    cancelTimer();
    const { doc, dir } = get();
    const b = backend;
    if (!dirty || !b || !doc || !dir) return;
    dirty = false;
    try {
      await b.saveTon(dir, doc);
      if (get().dir !== dir) return;
      set({ savedAt: Date.now(), savePending: dirty, ...(get().saveError ? { saveError: false } : {}) });
    } catch {
      dirty = true;
      if (get().dir !== dir) return;
      set({ saveError: true });
      cancelTimer();
      timer = setTimeout(() => void flush(), TON_SAVE_DEBOUNCE_MS);
    }
  };
  const flush = (): Promise<void> => {
    const run = chain.then(doFlush);
    chain = run.catch(() => undefined);
    return run;
  };
  const changed = () => {
    dirty = true;
    set({ rev: get().rev + 1, savePending: true });
    cancelTimer();
    timer = setTimeout(() => void flush(), TON_SAVE_DEBOUNCE_MS);
  };
  const reset = () => {
    cancelTimer();
    dirty = false;
  };

  const doOpen = async (p: TonProject, b: Backend, token: number) => {
    reset();
    backend = b;
    set({ ...EMPTY, status: 'loading', project: p, versionedRev: get().rev });
    let dir: string;
    let loaded;
    try {
      dir = await b.projectDir(folderOf(p));
      loaded = await b.loadTon(dir);
    } catch (e) {
      if (token === openToken) set({ status: 'error', loadError: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (token !== openToken) return;
    let doc: TonDoc | null = null;
    if (loaded.value !== null) {
      doc = sanitizeTonDoc(loaded.value);
      if (!doc) {
        // Unlesbares Dokument nicht überschreiben.
        set({ status: 'error', loadError: 'Das Ton-Dokument ist beschädigt.' });
        return;
      }
    }
    set({ status: 'ready', dir, doc, restoredFromBackup: loaded.restoredFromBackup });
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
            if (token === openToken) set({ switchError: TON_SWITCH_ERROR });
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
          set({ switchError: TON_SWITCH_ERROR });
          return false;
        }
      }
      await chain;
      openToken++;
      reset();
      set({ ...EMPTY });
      return true;
    },

    commit(doc) {
      if (get().doc === doc) return;
      set({ doc });
      changed();
    },

    undo() {
      const d = get().doc;
      if (d && canUndo(d)) get().commit(undoStep(d));
    },

    redo() {
      const d = get().doc;
      if (d && canRedo(d)) get().commit(redoStep(d));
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
        await b.saveTonVersion(dir, name);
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
      if (!b || !dir || !doc) throw new Error('Es ist kein Ton-Projekt mit Datei offen.');
      const token = openToken;
      let version: TonDoc;
      try {
        version = await b.restoreTonVersion(dir, name);
      } catch {
        throw new Error('Diese Version ließ sich nicht lesen. Es wurde nichts verändert.');
      }
      if (!(await get().saveVersion(backupName))) throw new Error('Der aktuelle Stand ließ sich nicht sichern. Es wurde nichts verändert.');
      if (token !== openToken || get().dir !== dir) throw new Error('Das Projekt wurde inzwischen gewechselt. Es wurde nichts verändert.');
      set({ doc: version });
      changed();
      await flush();
    },

    dismissRestored() {
      set({ restoredFromBackup: false });
    },
  };
});

/** Nur für Tests: Store und Zeitgeber zurücksetzen. */
export function resetTonForTests(): void {
  cancelTimer();
  dirty = false;
  backend = null;
  inFlight = null;
  openToken++;
  chain = Promise.resolve();
  useTon.setState({ ...EMPTY });
}
