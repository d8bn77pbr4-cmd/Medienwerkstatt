import type { Backend } from './Backend';
import { isValidState } from './schema';
import type { AppState, LibraryBackend, LibraryFile, LibraryKind, LoadResult, Measurements, MediaItem, Project, Segment, UrlCheck, VersionInfo } from './types';
import { uuid } from '../domain/uuid';
import { sanitizeBildDoc } from '../domain/bild/doc';
import type { BildDoc } from '../domain/bild/types';
import { sanitizeMotionDoc } from '../domain/motion/doc';
import type { MotionDoc } from '../domain/motion/types';
import { sanitizeTonDoc } from '../domain/ton/doc';
import type { TonDoc } from '../domain/ton/types';
import { encodeWav, parseWav } from '../domain/ton/wav';
import { parseMotionVersion, type MotionVersion } from '../domain/motion/version';
import { base64ToBytes, bytesToBase64, parseBildVersion, type BildVersion } from '../domain/bild/version';

/**
 * Browser-/Test-Backend. Spätere Tasks füllen die Methoden mit echtem
 * Verhalten; bis dahin liefern sie einfache Vorgabewerte.
 */
const KEY = 'mw-state';
const BAK1 = 'mw-state.bak1';
const PROJECT_KEY = (dir: string) => `mw-project:${dir}`;
const BILD_KEY = (dir: string) => `mw-bild:${dir}`;
const MOTION_KEY = (dir: string) => `mw-motion:${dir}`;
const TON_KEY = (dir: string) => `mw-ton:${dir}`;
/** Pixelebenen (`…/Ebenen/<id>.png`) überleben im Mock-Modus ein Neuladen der Seite (localStorage, Base64). */
const FILE_KEY = (path: string) => `mw-file:${path}`;
const persistedFile = (path: string) => /\/(Ebenen|Bilder)\/[^/]+\.png$/.test(path);
/** Testmedien des Vite-Dev-Servers (`tests/fixtures/media/` unter `/fixtures/`). */
const FIXTURES = ['/fixtures/e2e-clip.webm', '/fixtures/e2e-clip2.webm'];
/** WebKit spielt kein VP9/Opus-WebM: dort liefert `mediaUrl` die gleichnamigen H.264/AAC-MP4-Testmedien. */
function webmPlayable(): boolean {
  try {
    const v = document.createElement('video');
    // jsdom (Unit-Tests) kann nichts abspielen: dort bleibt es bei den Pfaden wie übergeben.
    return v.canPlayType('video/webm; codecs="vp9, opus"') !== '' || v.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') === '';
  } catch {
    return true;
  }
}
const FRAME_FIXTURE = '/fixtures/frame.png';
/** Testdateien für „LUT importieren …“ und „Sound importieren …“ (Auswahldialog im Mock-Modus). */
const LUT_FIXTURE = '/fixtures/e2e-look.cube';
const SOUND_FIXTURE = '/fixtures/e2e-ton.wav';
const LIBRARY_INDEX_KEY = 'mw-library-index';
const baseName = (p: string): string => p.split('/').pop() || p;
/** Dauer einer WAV-Datei (PCM) aus dem Kopf; sonst 1 s. */
function wavSeconds(b: Uint8Array): number {
  if (b.length < 44) return 1;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const rate = v.getUint32(28, true);
  return rate > 0 ? v.getUint32(40, true) / rate : 1;
}
/** `?dnd=zeiger`: Ziehen in der Seite wie im Tauri-Fenster über Zeiger-Ereignisse statt HTML5 (zum Testen beider Wege). */
function dragModeFromUrl(): 'html5' | 'pointer' {
  try {
    return new URLSearchParams(window.location.search).get('dnd') === 'zeiger' ? 'pointer' : 'html5';
  } catch {
    return 'html5';
  }
}
/** `?medien=mit-bild`: Der Import-Dialog liefert zusätzlich ein Standbild (PNG). */
function withImageFromUrl(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('medien') === 'mit-bild';
  } catch {
    return false;
  }
}
/** Modellliste und Antwort im Mock-Modus (kein Netzwerk, kein echter Schlüssel). */
const MOCK_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-pro'];
const MOCK_GEMINI_RESULT = {
  criteria: [
    { key: 'bildaufbau', verdict: 'Solide Bildgestaltung', reason: 'Die Einstellungen sind ruhig und klar aufgebaut.', shift: 2 },
    { key: 'licht', verdict: 'Ordentlich ausgeleuchtet', reason: 'Lichter und Tiefen bleiben zeichnend.', shift: 1 },
    { key: 'briefing', verdict: 'Briefing getroffen', reason: 'Der Film erfüllt den Auftrag des Kunden.', shift: 3 },
  ],
  summary: 'Sauber gearbeitet; Bildaufbau und Briefing passen.',
};
function limitFromUrl(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('gemini') === 'limit';
  } catch {
    return false;
  }
}
/** `?links=offline`: Die Link-Prüfung findet kein Netz (alle Links `unreachable`). */
function linksOfflineFromUrl(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('links') === 'offline';
  } catch {
    return false;
  }
}
/** Wie `check_urls` in Rust: höchstens so viele Links. */
const MAX_CHECKED_URLS = 6;
/**
 * Link-Prüfung im Mock-Modus (kein Netz): `/404` im Link → `notFound`, Host mit „offline“ → `unreachable`,
 * kein http(s) → `unreachable`, sonst `ok`. `offline`: alles `unreachable`.
 */
export function mockUrlCheck(url: string, offline: boolean): UrlCheck['result'] {
  let host: string;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'unreachable';
    host = u.hostname;
  } catch {
    return 'unreachable';
  }
  if (offline || host.includes('offline')) return 'unreachable';
  return url.includes('/404') ? 'notFound' : 'ok';
}

/** Wie in Rust: `^\d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.json$`, die neuesten 20 bleiben. */
const VERSION_NAME = /^\d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.json$/;
const KEEP_VERSIONS = 20;
type StoredVersion = { savedAt: number; json: string };
function checkVersionName(name: string): void {
  if (!VERSION_NAME.test(name)) throw { code: 'invalid_path', message: `Ungültiger Versionsname: ${name}` };
}
/** Legt die Version ab und kürzt auf die neuesten `KEEP_VERSIONS` (nach Name). */
function putVersion(map: Map<string, StoredVersion>, name: string, json: string): void {
  map.set(name, { savedAt: Date.now(), json });
  for (const old of [...map.keys()].sort().reverse().slice(KEEP_VERSIONS)) map.delete(old);
}
function versionList(map: Map<string, StoredVersion> | undefined): VersionInfo[] {
  return [...(map ?? [])].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([name, v]) => ({ name, savedAt: v.savedAt, bytes: v.json.length }));
}

const PROXY_STEPS = [0.25, 0.5, 0.75, 1];
const PROXY_STEP_MS = 40;
/** Export im Mock-Modus: Fortschritt über etwa 1 s. */
const EXPORT_STEPS = [0.2, 0.4, 0.6, 0.8, 1];
const EXPORT_STEP_MS = 200;

/** Fixture-Messwerte im Mock-Modus: `?messung=perfekt|zu-laut` (Standard: perfekt). */
export type MockMeasurement = 'perfekt' | 'zu-laut';
function measurementFromUrl(): MockMeasurement {
  try {
    return new URLSearchParams(window.location.search).get('messung') === 'zu-laut' ? 'zu-laut' : 'perfekt';
  } catch {
    return 'perfekt';
  }
}

function readItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
function parseState(raw: string | null): AppState | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (isValidState(v)) return v;
  } catch {
    /* defekt */
  }
  return null;
}

export class MockBackend implements Backend {
  constructor() {
    // Nur Browser-/Testmodus: E2E-Tests prüfen darüber geschriebene Dateien (z. B. Export).
    if (typeof window !== 'undefined') (window as unknown as { __mwMock?: MockBackend }).__mwMock = this;
  }

  /** Nur Rückfall, wenn localStorage nicht zur Verfügung steht. */
  private memory: AppState | null = null;
  private projects = new Map<string, Project>();
  /** Sicherungsversionen im Speicher (Projekt je Ordner, App-Zustand). */
  private projectVersions = new Map<string, Map<string, StoredVersion>>();
  private stateVersions = new Map<string, StoredVersion>();
  private geminiKey: string | null = null;
  /** Einmal beim Start gelesen: Navigation in der App verliert den Suchparameter. */
  private messung: MockMeasurement = measurementFromUrl();
  /** `?gemini=limit`: Gemini antwortet mit „Limit erreicht“. */
  private geminiLimit = limitFromUrl();
  /** `?links=offline` oder `setLinksOffline(true)`: Die Link-Prüfung läuft wie ohne Netz. */
  private linksOffline = linksOfflineFromUrl();
  private withImage = withImageFromUrl();
  readonly inPageDrag = dragModeFromUrl();
  /** Dateien, die `writeFile`, die Bibliothek und der Import im Speicher ablegen (Pfad → Bytes). */
  private files = new Map<string, Uint8Array>();
  private bilder = new Map<string, BildDoc>();
  private motions = new Map<string, MotionDoc>();
  private tons = new Map<string, TonDoc>();
  /** Alle `runFfmpeg`-Aufrufe (Argumente) – E2E-Tests prüfen darüber das Rendern. */
  ffmpegCalls: string[][] = [];
  private blobUrls = new Map<string, string>();

  setMeasurement(m: MockMeasurement): void {
    this.messung = m;
  }
  /** Schalter „alles offline“ für die Link-Prüfung. */
  setLinksOffline(on: boolean): void {
    this.linksOffline = on;
  }

  async loadState(): Promise<LoadResult<AppState>> {
    const raw = readItem(KEY);
    const current = parseState(raw);
    if (current) return { value: current, restoredFromBackup: false };
    const backup = parseState(readItem(BAK1));
    if (backup) return { value: backup, restoredFromBackup: true };
    if (raw === null && this.memory) return { value: this.memory, restoredFromBackup: false };
    return { value: null, restoredFromBackup: false };
  }
  async saveState(s: AppState): Promise<void> {
    this.memory = s;
    const previous = readItem(KEY);
    // Nur eine gültige Vorgängerversion wird zur Sicherung; ein defekter Stand überschreibt sie nicht.
    if (previous !== null && parseState(previous)) writeItem(BAK1, previous);
    writeItem(KEY, JSON.stringify(s));
  }
  async projectDir(folder: string): Promise<string> {
    return `/mock/Medienwerkstatt/${folder}`;
  }
  async loadProject(dir: string): Promise<LoadResult<Project>> {
    const raw = readItem(PROJECT_KEY(dir));
    if (raw !== null) {
      try {
        return { value: JSON.parse(raw) as Project, restoredFromBackup: false };
      } catch {
        /* defekt: wie ohne Projekt */
      }
    }
    return { value: this.projects.get(dir) ?? null, restoredFromBackup: false };
  }
  async saveProject(dir: string, p: Project): Promise<void> {
    // Synchron vor dem ersten await: Sichern beim Verlassen der Seite (pagehide) greift sofort.
    this.projects.set(dir, p);
    writeItem(PROJECT_KEY(dir), JSON.stringify(p));
  }
  async saveProjectVersion(dir: string, name: string): Promise<void> {
    checkVersionName(name);
    const cur = this.projects.get(dir);
    if (!cur) throw { code: 'io', message: 'Kein gespeichertes Projekt' };
    const map = this.projectVersions.get(dir) ?? new Map<string, StoredVersion>();
    this.projectVersions.set(dir, map);
    putVersion(map, name, JSON.stringify(cur));
  }
  async listProjectVersions(dir: string): Promise<VersionInfo[]> {
    return versionList(this.projectVersions.get(dir));
  }
  async restoreProjectVersion(dir: string, name: string): Promise<Project> {
    checkVersionName(name);
    const v = this.projectVersions.get(dir)?.get(name);
    if (!v) throw { code: 'io', message: 'Version nicht gefunden' };
    return JSON.parse(v.json) as Project;
  }
  async saveStateVersion(name: string): Promise<void> {
    checkVersionName(name);
    const cur = this.memory ?? parseState(readItem(KEY));
    if (!cur) throw { code: 'io', message: 'Kein gespeicherter Zustand' };
    putVersion(this.stateVersions, name, JSON.stringify(cur));
  }
  async loadBild(dir: string): Promise<LoadResult<BildDoc>> {
    const raw = readItem(BILD_KEY(dir));
    if (raw !== null) {
      try {
        // Wie `loadProject`: der Store prüft und bereinigt das Dokument.
        return { value: JSON.parse(raw) as BildDoc, restoredFromBackup: false };
      } catch {
        /* defekt: wie ohne Dokument */
      }
    }
    return { value: this.bilder.get(dir) ?? null, restoredFromBackup: false };
  }
  async saveBild(dir: string, doc: BildDoc): Promise<void> {
    if (!sanitizeBildDoc(doc)) throw { code: 'parse', message: 'Das Bilddokument ist nicht gültig' };
    this.bilder.set(dir, doc);
    writeItem(BILD_KEY(dir), JSON.stringify(doc));
  }
  async loadMotion(dir: string): Promise<LoadResult<MotionDoc>> {
    const raw = readItem(MOTION_KEY(dir));
    if (raw !== null) {
      try {
        return { value: JSON.parse(raw) as MotionDoc, restoredFromBackup: false };
      } catch {
        /* defekt: wie ohne Dokument */
      }
    }
    return { value: this.motions.get(dir) ?? null, restoredFromBackup: false };
  }
  async saveMotion(dir: string, doc: MotionDoc): Promise<void> {
    if (!sanitizeMotionDoc(doc)) throw { code: 'parse', message: 'Das Motion-Dokument ist nicht gültig' };
    this.motions.set(dir, doc);
    writeItem(MOTION_KEY(dir), JSON.stringify(doc));
  }
  async saveMotionVersion(dir: string, name: string): Promise<void> {
    checkVersionName(name);
    const doc = this.motions.get(dir);
    if (!doc) throw { code: 'io', message: 'Kein gespeichertes Motion-Dokument' };
    const map = this.projectVersions.get(dir) ?? new Map<string, StoredVersion>();
    this.projectVersions.set(dir, map);
    // Wie im echten Backend: Dokument samt den Bildern der Bildebenen.
    const images: Record<string, string> = {};
    for (const l of doc.layers) {
      const bytes = l.kind === 'image' ? this.files.get(`${dir}/${l.file}`) : undefined;
      if (l.kind === 'image' && bytes) images[l.file] = bytesToBase64(bytes);
    }
    putVersion(map, name, JSON.stringify({ motionVersion: 1, doc, images }));
  }
  async restoreMotionVersion(dir: string, name: string): Promise<MotionVersion> {
    checkVersionName(name);
    const v = this.projectVersions.get(dir)?.get(name);
    const version = v ? parseMotionVersion(JSON.parse(v.json)) : null;
    if (!version) throw { code: 'parse', message: v ? 'Diese Version ist beschädigt' : 'Version nicht gefunden' };
    return version;
  }
  async loadTon(dir: string): Promise<LoadResult<TonDoc>> {
    const raw = readItem(TON_KEY(dir));
    if (raw !== null) {
      try {
        return { value: JSON.parse(raw) as TonDoc, restoredFromBackup: false };
      } catch {
        /* defekt: wie ohne Dokument */
      }
    }
    return { value: this.tons.get(dir) ?? null, restoredFromBackup: false };
  }
  async saveTon(dir: string, doc: TonDoc): Promise<void> {
    if (!sanitizeTonDoc(doc)) throw { code: 'parse', message: 'Das Ton-Dokument ist nicht gültig' };
    this.tons.set(dir, doc);
    writeItem(TON_KEY(dir), JSON.stringify(doc));
  }
  async saveTonVersion(dir: string, name: string): Promise<void> {
    checkVersionName(name);
    const doc = this.tons.get(dir);
    if (!doc) throw { code: 'io', message: 'Kein gespeichertes Ton-Dokument' };
    const map = this.projectVersions.get(dir) ?? new Map<string, StoredVersion>();
    this.projectVersions.set(dir, map);
    putVersion(map, name, JSON.stringify(doc));
  }
  async restoreTonVersion(dir: string, name: string): Promise<TonDoc> {
    checkVersionName(name);
    const v = this.projectVersions.get(dir)?.get(name);
    const doc = v ? sanitizeTonDoc(JSON.parse(v.json)) : null;
    if (!doc) throw { code: 'parse', message: v ? 'Diese Version ist beschädigt' : 'Version nicht gefunden' };
    return doc;
  }
  async clearRenderFrames(dir: string): Promise<void> {
    for (const path of [...this.files.keys()]) if (path.startsWith(`${dir}/Render/frames/`)) this.files.delete(path);
  }
  async saveBildVersion(dir: string, name: string): Promise<void> {
    checkVersionName(name);
    const doc = this.bilder.get(dir) ?? (await this.loadBild(dir)).value;
    if (!doc) throw { code: 'io', message: 'Kein gespeichertes Bild' };
    const layers: Record<string, string> = {};
    for (const l of doc.layers) {
      if (l.kind === 'pixel') {
        const bytes = this.fileBytes(`${dir}/Ebenen/${l.id}.png`);
        if (bytes) layers[l.id] = bytesToBase64(bytes);
      }
      // Masken liegen unter `<id>.mask`, wie in der Versionsdatei des Backends.
      const mask = l.mask ? this.fileBytes(`${dir}/Ebenen/${l.id}.mask.png`) : null;
      if (mask) layers[`${l.id}.mask`] = bytesToBase64(mask);
    }
    const map = this.projectVersions.get(dir) ?? new Map<string, StoredVersion>();
    this.projectVersions.set(dir, map);
    putVersion(map, name, JSON.stringify({ bildVersion: 1, doc, layers }));
  }
  async restoreBildVersion(dir: string, name: string): Promise<BildVersion> {
    checkVersionName(name);
    const v = this.projectVersions.get(dir)?.get(name);
    if (!v) throw { code: 'io', message: 'Version nicht gefunden' };
    const parsed = parseBildVersion(JSON.parse(v.json));
    if (!parsed) throw { code: 'parse', message: 'Diese Version ist beschädigt' };
    return parsed;
  }
  async readImageFile(path: string): Promise<Uint8Array | null> {
    const have = this.fileBytes(path);
    if (have) return have;
    // Testbilder des Dev-Servers (`/fixtures/…`), z. B. für „Bild platzieren …“.
    if (path.startsWith('/fixtures/')) {
      try {
        const res = await fetch(path);
        return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
  async pickImageFiles(): Promise<string[]> {
    return [FRAME_FIXTURE];
  }
  /** Geschriebene Datei (Speicher, für Pixelebenen auch localStorage) oder `null`. Auch für E2E-Prüfungen. */
  fileBytes(path: string): Uint8Array | null {
    const mem = this.files.get(path);
    if (mem) return mem;
    if (!persistedFile(path)) return null;
    const stored = readItem(FILE_KEY(path));
    if (stored === null) return null;
    try {
      const bytes = base64ToBytes(stored);
      this.files.set(path, bytes);
      return bytes;
    } catch {
      return null;
    }
  }
  /** Nur Tests: Pfade geschriebener Dateien, die auf `suffix` enden. */
  filesEndingWith(suffix: string): string[] {
    return [...this.files.keys()].filter((p) => p.endsWith(suffix));
  }
  /** Nur Tests: Versionen des App-Zustands (neueste zuerst). */
  listStateVersions(): VersionInfo[] {
    return versionList(this.stateVersions);
  }
  async pickMediaFiles(): Promise<string[]> {
    return this.withImage ? [...FIXTURES, FRAME_FIXTURE] : [...FIXTURES];
  }
  async importMedia(_dir: string, paths: string[]): Promise<MediaItem[]> {
    // Pfade bleiben unverändert (der Dev-Server liefert sie aus); Probe-Daten wie die WebM-Fixtures bzw. das PNG-Standbild.
    return paths.map((path) => {
      const base = { id: uuid(), name: path.split('/').pop() || path, path, proxyPath: null, shotSize: null, rotation: 0, hdr: false };
      if (/\.(png|jpe?g)$/i.test(path)) {
        return { ...base, kind: 'image', durationSec: 0, width: 64, height: 36, fps: null, hasAudio: false, videoCodec: 'png', audioCodec: null, container: 'png_pipe' };
      }
      if (/\.(wav|mp3|m4a)$/i.test(path)) {
        const bytes = this.files.get(path);
        return { ...base, kind: 'audio', durationSec: bytes ? wavSeconds(bytes) : 1, width: 0, height: 0, fps: null, hasAudio: true, videoCodec: null, audioCodec: 'pcm_s16le', container: 'wav' };
      }
      return { ...base, kind: 'video', durationSec: 5, width: 1280, height: 720, fps: 25, hasAudio: true, videoCodec: 'vp9', audioCodec: 'opus', container: 'matroska,webm' };
    });
  }
  async createProxy(_dir: string, m: MediaItem, onProgress: (p: number) => void): Promise<string> {
    for (const p of PROXY_STEPS) {
      await new Promise((r) => setTimeout(r, PROXY_STEP_MS));
      onProgress(p);
    }
    return m.path;
  }
  mediaUrl(path: string): string {
    // Pfade unter /fixtures/ (Testmedien des Vite-Dev-Servers) bleiben unverändert, außer die
    // E2E-WebM-Clips in Browsern ohne VP9/Opus (WebKit): dort ihre MP4-Zwillinge.
    if (/^\/fixtures\/e2e-clip2?\.webm$/.test(path) && !webmPlayable()) return path.replace(/\.webm$/, '.mp4');
    // Im Speicher abgelegte Töne (erzeugte Soundeffekte) als Blob, damit die Vorschau sie wirklich abspielen kann.
    const bytes = this.files.get(path);
    if (bytes && /\.wav$/i.test(path)) {
      let url = this.blobUrls.get(path);
      if (!url) {
        url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/wav' }));
        this.blobUrls.set(path, url);
      }
      return url;
    }
    return path;
  }
  async writeFile(dir: string, rel: string, bytes?: Uint8Array): Promise<string> {
    const path = `${dir}/${rel}`;
    if (bytes) {
      this.files.set(path, bytes);
      // Kein Platz mehr im localStorage: bleibt im Speicher (nur dieser Lauf).
      if (persistedFile(path)) writeItem(FILE_KEY(path), bytesToBase64(bytes));
    }
    return path;
  }
  async readProjectText(dir: string, rel: string): Promise<string | null> {
    const bytes = this.files.get(`${dir}/${rel}`);
    return bytes ? new TextDecoder().decode(bytes) : null;
  }
  readonly library: LibraryBackend = {
    pick: async (kind: LibraryKind): Promise<string | null> => (kind === 'lut' ? LUT_FIXTURE : SOUND_FIXTURE),
    importFile: async (kind: LibraryKind, src: string): Promise<LibraryFile> => {
      const dir = kind === 'lut' ? 'LUTs' : 'Sounds';
      let name = baseName(src);
      const rel = (n: string) => `${dir}/${n}`;
      for (let i = 2; this.files.has(`/mock/Bibliothek/${rel(name)}`); i++) name = baseName(src).replace(/(\.[^.]*)?$/, ` (${i})$1`);
      const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
      const path = `/mock/Bibliothek/${rel(name)}`;
      this.files.set(path, bytes);
      return { rel: rel(name), path, name };
    },
    write: async (rel: string, bytes: Uint8Array): Promise<string> => {
      const path = `/mock/Bibliothek/${rel}`;
      this.files.set(path, bytes);
      if (rel === 'index.json') writeItem(LIBRARY_INDEX_KEY, new TextDecoder().decode(bytes));
      return path;
    },
    readText: async (rel: string): Promise<string | null> => {
      if (rel === 'index.json') return readItem(LIBRARY_INDEX_KEY);
      const bytes = this.files.get(`/mock/Bibliothek/${rel}`);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    remove: async (rel: string): Promise<void> => {
      this.files.delete(`/mock/Bibliothek/${rel}`);
    },
  };
  async runFfmpeg(args: string[], _durationSec: number, onProgress: (p: number) => void): Promise<void> {
    this.ffmpegCalls.push([...args]);
    this.fakeWavOutput(args);
    for (const p of EXPORT_STEPS) {
      await new Promise((r) => setTimeout(r, EXPORT_STEP_MS));
      onProgress(p);
    }
  }
  /**
   * Ton-Tests: Endet die Ausgabe auf `.wav`, legt der Mock sie an – eine Kopie der WAV-Eingabe, sonst ein 2-s-Sinuston (440 Hz, Stereo, 48 kHz).
   * Der Wiedergabe-Cache der alten Datei wird verworfen (Zwischenschritte werden überschrieben).
   */
  private fakeWavOutput(args: string[]): void {
    const out = args[args.length - 1];
    if (!/\.wav$/i.test(out ?? '')) return;
    const iIn = args.indexOf('-i');
    const src = iIn >= 0 ? this.files.get(args[iIn + 1]) : undefined;
    let bytes = src && parseWav(src) ? src : null;
    if (!bytes) {
      const n = 96000;
      const tone = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000));
      bytes = encodeWav({ sampleRate: 48000, channels: [tone, tone] });
    }
    this.files.set(out, bytes);
    const url = this.blobUrls.get(out);
    if (url) URL.revokeObjectURL(url);
    this.blobUrls.delete(out);
  }
  /**
   * Fixture statt Messung: 1920×1080, 25 fps, H.264/AAC, Länge = Ende der letzten Einstellung, Belichtung neutral.
   * „perfekt“: −14 LUFS, True Peak −2 dBTP; „zu-laut“: −9,0 LUFS, True Peak −0,5 dBTP.
   */
  async analyze(_path: string, segments: Segment[] = []): Promise<Measurements> {
    const loud = this.messung === 'zu-laut';
    return {
      format: { width: 1920, height: 1080, fps: 25, durationSec: Math.max(0, ...segments.map((s) => s.end)), videoCodec: 'h264', audioCodec: 'aac' },
      audio: { integratedLufs: loud ? -9.0 : -14.0, truePeakDbtp: loud ? -0.5 : -2.0, clippedSamples: 0, silences: [] },
      video: {
        black: [],
        freeze: [],
        detectedCuts: segments.slice(1).map((s) => s.start),
        segments: segments.map((s) => ({ start: s.start, end: s.end, meanLuma: 0.45, highlightsPct: 1, shadowsPct: 1, meanU: 0, meanV: 0 })),
      },
    };
  }
  /** Platzhalterbilder aus den Testdateien (`/fixtures/…`), eins je Zeit. */
  async extractFrames(_path: string, times: number[] = []): Promise<string[]> {
    return times.map(() => FRAME_FIXTURE);
  }
  gemini = {
    hasKey: async (): Promise<boolean> => this.geminiKey !== null,
    setKey: async (k: string | null): Promise<void> => {
      this.geminiKey = k;
    },
    listModels: async (): Promise<string[]> => [...MOCK_MODELS],
    generate: async (): Promise<string> => {
      if (this.geminiLimit) throw { code: 'rate_limited', message: 'Limit erreicht' };
      return JSON.stringify(MOCK_GEMINI_RESULT);
    },
  };
  async checkUrls(urls: string[]): Promise<UrlCheck[]> {
    return urls.slice(0, MAX_CHECKED_URLS).map((url) => ({ url, result: mockUrlCheck(url, this.linksOffline) }));
  }
  async revealInFinder(): Promise<void> {}
  onFileDrop(): () => void {
    return () => {};
  }
}
