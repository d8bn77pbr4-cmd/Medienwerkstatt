import type { BildDoc } from '../domain/bild/types';
import type { BildVersion } from '../domain/bild/version';
import type { MotionDoc } from '../domain/motion/types';
import type { MotionVersion } from '../domain/motion/version';
import type { TonDoc } from '../domain/ton/types';
import type { AppState, LibraryBackend, LoadResult, Measurements, MediaItem, Project, Segment, UrlCheck, VersionInfo } from './types';

export interface Backend {
  loadState(): Promise<LoadResult<AppState>>;
  saveState(s: AppState): Promise<void>;
  /** Projektordner `folder` unter dem Projekt-Stamm (wird bei Bedarf angelegt); gibt den Pfad zurück. */
  projectDir(folder: string): Promise<string>;
  loadProject(dir: string): Promise<LoadResult<Project>>;
  saveProject(dir: string, p: Project): Promise<void>;
  /** Kopiert das gespeicherte Projekt nach `Auto-Save/<name>` (Name `JJJJ-MM-TT HH-MM-SS.json`, Ortszeit); die neuesten 20 bleiben. */
  saveProjectVersion(dir: string, name: string): Promise<void>;
  /** Versionen des Projekts, neueste zuerst. */
  listProjectVersions(dir: string): Promise<VersionInfo[]>;
  /** Liest eine Version (schreibt nichts). */
  restoreProjectVersion(dir: string, name: string): Promise<Project>;
  /** Wie `saveProjectVersion` für den App-Zustand (Ordner `Auto-Save/` neben der Zustandsdatei). */
  saveStateVersion(name: string): Promise<void>;
  /** Bild-Projekt: `bild.json` im Projektordner lesen (mit Rückfall auf die Sicherungskopie); fehlt sie, `value: null`. */
  loadBild(dir: string): Promise<LoadResult<BildDoc>>;
  /** `bild.json` atomar sichern; Rust lehnt ein ungültiges Dokument ab. Pixelebenen schreibt `writeFile` (`Ebenen/<id>.png`). */
  saveBild(dir: string, doc: BildDoc): Promise<void>;
  /**
   * Sicherungsversion eines Bild-Projekts: Dokument und PNGs aller Pixelebenen in einer Datei `Auto-Save/<name>` (gleiche Namen,
   * gleiche Liste `listProjectVersions`, die neuesten 20 bleiben).
   */
  saveBildVersion(dir: string, name: string): Promise<void>;
  /** Liest eine Bild-Version (schreibt nichts). */
  restoreBildVersion(dir: string, name: string): Promise<BildVersion>;
  /** Motion-Projekt: `motion.json` im Projektordner lesen (mit Rückfall auf die Sicherungskopie); fehlt sie, `value: null`. */
  loadMotion(dir: string): Promise<LoadResult<MotionDoc>>;
  /** `motion.json` atomar sichern; Rust lehnt ein ungültiges Dokument ab. Bilder schreibt `writeFile` (`Bilder/<id>.png`). */
  saveMotion(dir: string, doc: MotionDoc): Promise<void>;
  /** Sicherungsversion: gespeichertes `motion.json` samt Bildern der Bildebenen in `Auto-Save/<name>` (gleiche Liste `listProjectVersions`). */
  saveMotionVersion(dir: string, name: string): Promise<void>;
  /** Liest eine Motion-Version (Dokument und Bilder; schreibt nichts); unlesbar: Fehler. */
  restoreMotionVersion(dir: string, name: string): Promise<MotionVersion>;
  /** Ton-Projekt: `ton.json` im Projektordner lesen (mit Rückfall auf die Sicherungskopie); fehlt sie, `value: null`. */
  loadTon(dir: string): Promise<LoadResult<TonDoc>>;
  /** `ton.json` atomar sichern; Rust lehnt ein ungültiges Dokument ab. WAVs schreibt `writeFile` (`Bearbeitung/<Name>.wav`). */
  saveTon(dir: string, doc: TonDoc): Promise<void>;
  /** Sicherungsversion: Kopie des gespeicherten `ton.json` in `Auto-Save/<name>` (die WAVs des Verlaufs bleiben in `Bearbeitung/`). */
  saveTonVersion(dir: string, name: string): Promise<void>;
  /** Liest eine Ton-Version (schreibt nichts); unlesbar: Fehler. */
  restoreTonVersion(dir: string, name: string): Promise<TonDoc>;
  /** Löscht die Zwischenbilder `Render/frames/` des Projekts (fehlt der Ordner: nichts). */
  clearRenderFrames(dir: string): Promise<void>;
  /** Bytes einer PNG-/JPG-Datei unter dem Projekt-Stamm (Pixelebenen, platzierte Bilder); fehlt sie, `null`. */
  readImageFile(path: string): Promise<Uint8Array | null>;
  /** Auswahldialog „Bild platzieren …“ (PNG, JPG); abgebrochen = leere Liste. */
  pickImageFiles(): Promise<string[]>;
  pickMediaFiles(): Promise<string[]>;
  importMedia(dir: string, paths: string[], mode: 'copy' | 'link'): Promise<MediaItem[]>;
  createProxy(dir: string, m: MediaItem, onProgress: (p: number) => void): Promise<string>;
  mediaUrl(path: string): string;
  writeFile(dir: string, rel: string, bytes: Uint8Array): Promise<string>;
  /** Liest `LUTs/<Name>.cube` im Projektordner (Vorschau der eigenen LUT eines Clips); fehlt sie, `null`. */
  readProjectText(dir: string, rel: string): Promise<string | null>;
  /** Effekt-Bibliothek: eigene LUTs und Sounds, erzeugte Soundeffekte (Ordner unter dem Projekt-Stamm, in den ffmpeg und Import lesen dürfen). */
  readonly library: LibraryBackend;
  runFfmpeg(args: string[], durationSec: number, onProgress: (p: number) => void): Promise<void>;
  analyze(path: string, segments: Segment[]): Promise<Measurements>;
  extractFrames(path: string, times: number[], maxWidth: number): Promise<string[]>;
  gemini: {
    hasKey(): Promise<boolean>;
    setKey(k: string | null): Promise<void>;
    listModels(): Promise<string[]>;
    generate(model: string, prompt: string, imagePaths: string[], schema: object): Promise<string>;
  };
  /**
   * Prüft Recherche-Links online (nur beim Abgeben): nur http(s), höchstens 6 (der Rest fällt weg), keine privaten
   * oder lokalen Adressen. Reihenfolge wie übergeben. Kein Netz: alle `unreachable`.
   */
  checkUrls(urls: string[]): Promise<UrlCheck[]>;
  revealInFinder(path: string): Promise<void>;
  /**
   * Dateien per Drag & Drop aufs Fenster (nur im Tauri-Fenster; im Browser nie). `over` nur, solange wirklich Dateien
   * gezogen werden. Gibt den Abmelder zurück.
   */
  onFileDrop(h: { over(on: boolean): void; drop(paths: string[]): void }): () => void;
  /**
   * Wie Ziehen innerhalb der Seite (Medienbibliothek → Timeline, Quell-Monitor) laufen muss: `html5` im Browser,
   * `pointer` im Tauri-Fenster. Dort fängt der Datei-Drop des Fensters (`dragDropEnabled`) unter macOS alle
   * Ziel-Ereignisse des WKWebView ab; HTML5-`dragover`/`drop` erreichten die Seite nie.
   */
  readonly inPageDrag: 'html5' | 'pointer';
}
