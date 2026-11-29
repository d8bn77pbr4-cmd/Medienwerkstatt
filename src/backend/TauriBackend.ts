import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Backend } from './Backend';
import { isValidState } from './schema';
import type { AppState, LibraryBackend, LibraryFile, LibraryKind, LoadResult, Measurements, MediaItem, Project, Segment, UrlCheck, VersionInfo } from './types';
import { uuid } from '../domain/uuid';
import type { BildDoc } from '../domain/bild/types';
import type { MotionDoc } from '../domain/motion/types';
import { sanitizeTonDoc } from '../domain/ton/doc';
import type { TonDoc } from '../domain/ton/types';
import { parseMotionVersion, type MotionVersion } from '../domain/motion/version';
import { parseBildVersion, type BildVersion } from '../domain/bild/version';

/** Fehler eines Tauri-Befehls: `code` ist einer von tool_missing, tool_failed, io, parse, invalid_key, rate_limited, offline, invalid_path. */
export class CommandError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'CommandError';
    this.code = code;
  }
}

function toError(e: unknown): Error {
  if (e instanceof Error) return e;
  if (e && typeof e === 'object' && 'message' in e) {
    const o = e as { code?: unknown; message: unknown };
    return new CommandError(typeof o.code === 'string' ? o.code : 'io', String(o.message));
  }
  return new CommandError('io', String(e));
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toError(e);
  }
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Führt `run(jobId)` aus und meldet die Fortschrittsereignisse (`mw://progress`) dieses Auftrags. */
async function withProgress<T>(onProgress: (p: number) => void, run: (jobId: string) => Promise<T>): Promise<T> {
  const jobId = uuid();
  const unlisten = await listen<{ jobId: string; p: number }>('mw://progress', e => {
    if (e.payload.jobId === jobId) onProgress(e.payload.p);
  });
  try {
    return await run(jobId);
  } finally {
    unlisten();
  }
}

/** Echtes Backend im Tauri-Fenster: jede Methode ist genau ein Rust-Befehl. */
export class TauriBackend implements Backend {
  async loadState(): Promise<LoadResult<AppState>> {
    const r = await call<LoadResult<unknown>>('load_state');
    if (r.value !== null && isValidState(r.value)) return { value: r.value, restoredFromBackup: r.restoredFromBackup };
    return { value: null, restoredFromBackup: false };
  }
  saveState(s: AppState): Promise<void> {
    return call('save_state', { state: s });
  }
  projectDir(folder: string): Promise<string> {
    return call('project_dir', { folder });
  }
  loadProject(dir: string): Promise<LoadResult<Project>> {
    return call('load_project', { dir });
  }
  saveProject(dir: string, p: Project): Promise<void> {
    return call('save_project', { dir, project: p });
  }
  saveProjectVersion(dir: string, name: string): Promise<void> {
    return call('save_project_version', { dir, name });
  }
  listProjectVersions(dir: string): Promise<VersionInfo[]> {
    return call('list_project_versions', { dir });
  }
  restoreProjectVersion(dir: string, name: string): Promise<Project> {
    return call('restore_project_version', { dir, name });
  }
  saveStateVersion(name: string): Promise<void> {
    return call('save_state_version', { name });
  }
  loadBild(dir: string): Promise<LoadResult<BildDoc>> {
    return call('load_bild', { dir });
  }
  saveBild(dir: string, doc: BildDoc): Promise<void> {
    return call('save_bild', { dir, doc });
  }
  saveBildVersion(dir: string, name: string): Promise<void> {
    return call('save_bild_version', { dir, name });
  }
  async restoreBildVersion(dir: string, name: string): Promise<BildVersion> {
    const v = parseBildVersion(await call<unknown>('restore_bild_version', { dir, name }));
    if (!v) throw new CommandError('parse', 'Diese Version ist beschädigt');
    return v;
  }
  loadMotion(dir: string): Promise<LoadResult<MotionDoc>> {
    return call('load_motion', { dir });
  }
  saveMotion(dir: string, doc: MotionDoc): Promise<void> {
    return call('save_motion', { dir, doc });
  }
  saveMotionVersion(dir: string, name: string): Promise<void> {
    return call('save_motion_version', { dir, name });
  }
  async restoreMotionVersion(dir: string, name: string): Promise<MotionVersion> {
    const v = parseMotionVersion(await call<unknown>('restore_motion_version', { dir, name }));
    if (!v) throw new CommandError('parse', 'Diese Version ist beschädigt');
    return v;
  }
  loadTon(dir: string): Promise<LoadResult<TonDoc>> {
    return call('load_ton', { dir });
  }
  saveTon(dir: string, doc: TonDoc): Promise<void> {
    return call('save_ton', { dir, doc });
  }
  saveTonVersion(dir: string, name: string): Promise<void> {
    return call('save_ton_version', { dir, name });
  }
  async restoreTonVersion(dir: string, name: string): Promise<TonDoc> {
    const doc = sanitizeTonDoc(await call<unknown>('restore_ton_version', { dir, name }));
    if (!doc) throw new CommandError('parse', 'Diese Version ist beschädigt');
    return doc;
  }
  clearRenderFrames(dir: string): Promise<void> {
    return call('clear_render_frames', { dir });
  }
  async readImageFile(path: string): Promise<Uint8Array | null> {
    const buf = await call<ArrayBuffer | number[]>('read_image_file', { path });
    const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : Uint8Array.from(buf);
    return bytes.length > 0 ? bytes : null;
  }
  pickImageFiles(): Promise<string[]> {
    return call('pick_image_files');
  }
  pickMediaFiles(): Promise<string[]> {
    return call('pick_media_files');
  }
  importMedia(dir: string, paths: string[], mode: 'copy' | 'link'): Promise<MediaItem[]> {
    return call('import_media', { dir, paths, mode });
  }
  createProxy(dir: string, m: MediaItem, onProgress: (p: number) => void): Promise<string> {
    return withProgress(onProgress, jobId => call<string>('create_proxy', { dir, mediaId: m.id, path: m.path, jobId }));
  }
  mediaUrl(path: string): string {
    return convertFileSrc(path);
  }
  writeFile(dir: string, rel: string, bytes: Uint8Array): Promise<string> {
    return call('write_file', { dir, rel, bytes: toBase64(bytes) });
  }
  readProjectText(dir: string, rel: string): Promise<string | null> {
    return call('read_project_text', { dir, rel });
  }
  readonly library: LibraryBackend = {
    pick: (kind: LibraryKind): Promise<string | null> => call('pick_library_file', { kind }),
    importFile: (kind: LibraryKind, src: string): Promise<LibraryFile> => call('import_library_file', { kind, src }),
    write: (rel: string, bytes: Uint8Array): Promise<string> => call('write_library_file', { rel, bytes: toBase64(bytes) }),
    readText: (rel: string): Promise<string | null> => call('read_library_text', { rel }),
    remove: (rel: string): Promise<void> => call('remove_library_file', { rel }),
  };
  runFfmpeg(args: string[], durationSec: number, onProgress: (p: number) => void): Promise<void> {
    return withProgress(onProgress, jobId => call<void>('run_ffmpeg', { args, durationSec, jobId }));
  }
  analyze(path: string, segments: Segment[]): Promise<Measurements> {
    return call('analyze', { path, segments });
  }
  extractFrames(path: string, times: number[], maxWidth: number): Promise<string[]> {
    return call('extract_frames', { path, times, maxWidth });
  }
  gemini = {
    hasKey: (): Promise<boolean> => call('has_gemini_key'),
    setKey: (k: string | null): Promise<void> => call('set_gemini_key', { key: k }),
    listModels: (): Promise<string[]> => call('gemini_list_models'),
    generate: (model: string, prompt: string, imagePaths: string[], schema: object): Promise<string> =>
      call('gemini_generate', { model, prompt, imagePaths, schema }),
  };
  checkUrls(urls: string[]): Promise<UrlCheck[]> {
    return call('check_urls', { urls });
  }
  revealInFinder(path: string): Promise<void> {
    return call('reveal_in_finder', { path });
  }
  readonly inPageDrag = 'pointer' as const;
  /**
   * Tauri v2: `getCurrentWebview().onDragDropEvent` (Ereignisse `tauri://drag-enter|over|drop|leave`), braucht
   * `dragDropEnabled: true` am Fenster. Ohne Pfade (Ziehen innerhalb der Seite, markierter Text) ist es kein Datei-Drop:
   * keine Import-Fläche, kein Import.
   */
  onFileDrop(h: { over(on: boolean): void; drop(paths: string[]): void }): () => void {
    let off: (() => void) | null = null;
    let closed = false;
    let files = false;
    void import('@tauri-apps/api/webview')
      .then(({ getCurrentWebview }) =>
        getCurrentWebview().onDragDropEvent((e) => {
          const p = e.payload;
          if (p.type === 'enter') {
            files = p.paths.length > 0;
            h.over(files);
          } else if (p.type === 'over') {
            if (files) h.over(true);
          } else if (p.type === 'leave') {
            files = false;
            h.over(false);
          } else {
            files = false;
            h.over(false);
            if (p.paths.length) h.drop(p.paths);
          }
        }),
      )
      .then((unlisten) => {
        if (closed) unlisten();
        else off = unlisten;
      })
      .catch(() => undefined);
    return () => {
      closed = true;
      off?.();
    };
  }
}
