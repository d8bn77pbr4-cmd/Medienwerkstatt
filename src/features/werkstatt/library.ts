import { create } from 'zustand';
import { getBackend } from '../../backend';
import type { LibraryFile } from '../../backend/types';
import { CubeError, lutDisplayName, parseCube, safeLutFile } from '../../domain/render/cube';
import { uuid } from '../../domain/uuid';

/**
 * „Eigene (Importiert)“: LUTs (`.cube`) und Sounds des Nutzers in der Effekt-Bibliothek (Ordner unter dem Projekt-Stamm).
 * Das Verzeichnis liegt als `index.json` daneben. Entfernen löscht Datei und Eintrag der Bibliothek; Kopien in Projekten bleiben.
 */
export type LibraryEntry = { id: string; kind: 'lut' | 'sound'; name: string; /** relativ zur Bibliothek */ rel: string; /** absolut, zum Importieren in ein Projekt */ path: string };

const INDEX = 'index.json';

const isEntry = (e: unknown): e is LibraryEntry => {
  const o = e as Partial<LibraryEntry> | null;
  return !!o && typeof o.id === 'string' && (o.kind === 'lut' || o.kind === 'sound') && typeof o.name === 'string' && typeof o.rel === 'string' && typeof o.path === 'string';
};

export function parseIndex(text: string | null): LibraryEntry[] {
  if (!text) return [];
  try {
    const v = JSON.parse(text) as { entries?: unknown };
    return Array.isArray(v.entries) ? v.entries.filter(isEntry) : [];
  } catch {
    return [];
  }
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface LibraryStore {
  entries: LibraryEntry[];
  loaded: boolean;
  /** Letzte Fehlermeldung (deutsch), z. B. eine kaputte `.cube`-Datei. */
  error: string | null;
  load(): Promise<void>;
  importLut(): Promise<LibraryEntry | null>;
  importSound(): Promise<LibraryEntry | null>;
  remove(id: string): Promise<void>;
  clearError(): void;
}

let loading: Promise<void> | null = null;

export const useLibrary = create<LibraryStore>()((set, get) => {
  const save = async (entries: LibraryEntry[]): Promise<void> => {
    set({ entries });
    await getBackend().library.write(INDEX, new TextEncoder().encode(JSON.stringify({ version: 1, entries }, null, 2)));
  };
  const add = async (kind: 'lut' | 'sound', file: LibraryFile): Promise<LibraryEntry> => {
    const entry: LibraryEntry = { id: uuid(), kind, name: kind === 'lut' ? lutDisplayName(file.name) : file.name.replace(/\.[^.]+$/, ''), rel: file.rel, path: file.path };
    await save([...get().entries, entry]);
    return entry;
  };
  return {
    entries: [],
    loaded: false,
    error: null,
    load() {
      if (get().loaded) return Promise.resolve();
      loading ??= getBackend()
        .library.readText(INDEX)
        .then((t) => set({ entries: parseIndex(t), loaded: true }))
        .catch(() => set({ loaded: true }))
        .finally(() => {
          loading = null;
        });
      return loading;
    },
    async importLut() {
      const b = getBackend().library;
      let file: LibraryFile | null = null;
      try {
        const src = await b.pick('lut');
        if (!src) return null;
        file = await b.importFile('lut', src);
        const text = await b.readText(file.rel);
        if (text === null) throw new CubeError('Die Datei ließ sich nicht lesen.');
        parseCube(text);
        set({ error: null });
        return await add('lut', file);
      } catch (e) {
        if (file) await b.remove(file.rel).catch(() => undefined);
        set({ error: e instanceof CubeError ? `Diese LUT lässt sich nicht verwenden: ${e.message}` : `LUT importieren fehlgeschlagen: ${message(e)}` });
        return null;
      }
    },
    async importSound() {
      const b = getBackend().library;
      try {
        const src = await b.pick('sound');
        if (!src) return null;
        const file = await b.importFile('sound', src);
        set({ error: null });
        return await add('sound', file);
      } catch (e) {
        set({ error: `Sound importieren fehlgeschlagen: ${message(e)}` });
        return null;
      }
    },
    async remove(id) {
      const entry = get().entries.find((e) => e.id === id);
      if (!entry) return;
      try {
        await getBackend().library.remove(entry.rel);
        await save(get().entries.filter((e) => e.id !== id));
        set({ error: null });
      } catch (e) {
        set({ error: `Entfernen fehlgeschlagen: ${message(e)}` });
      }
    },
    clearError: () => (get().error ? set({ error: null }) : undefined),
  };
});

export { safeLutFile };
