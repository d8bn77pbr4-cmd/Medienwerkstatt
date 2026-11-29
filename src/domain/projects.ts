import { freeProjectFolder } from './assignments/naming';
import { bildSetupOf } from './bild/templates';
import type { BildSetup } from './bild/types';
import { motionSetupOf } from './motion/doc';
import type { MotionSetup } from './motion/types';
import { uuid } from './uuid';

/** Bildformat eines freien Projekts (= Format der ersten Sequenz). */
export type ProjectFormat = { width: number; height: number; fps: number };

/** Programme der Werkstatt (App-Leiste). */
export type AppId = 'schnitt' | 'bild' | 'motion' | 'ton';
/** Programme, in denen sich heute Projekte anlegen lassen. */
export type ProjectApp = 'schnitt' | 'bild' | 'motion' | 'ton';

export const APP_LABELS: Record<AppId, string> = { schnitt: 'Schnitt', bild: 'Bild', motion: 'Motion', ton: 'Ton' };

type FreeProjectBase = {
  /** `p-<uuid>` */
  id: string;
  name: string;
  createdAt: number;
  openedAt: number;
  /**
   * Ordner unter dem Projekt-Stamm, beim Anlegen festgelegt: Umbenennen ändert nur den Anzeigenamen.
   * Fehlt er (ältere Einträge), gilt `freeProjectFolder(p)`.
   */
  folder?: string;
};

/** Eigenes Schnitt-Projekt ohne Auftrag (Spec Phase 1.1 §1). `app` fehlt in älteren Ständen und heißt dann „schnitt“. */
export type SchnittProject = FreeProjectBase & { app?: 'schnitt'; format: ProjectFormat };
/** Eigenes Bild-Projekt (Phase 2, Teil D): Größe, Auflösung und Hintergrund beim Anlegen; das Dokument liegt in `bild.json`. */
export type BildProject = FreeProjectBase & { app: 'bild'; bild: BildSetup };
/** Eigenes Motion-Projekt (Phase 2, Teil H): Komposition beim Anlegen; das Dokument liegt in `motion.json`. */
export type MotionProject = FreeProjectBase & { app: 'motion'; motion: MotionSetup };
/** Eigenes Ton-Projekt (Phase 2, Teil I): nur ein Name; das Dokument liegt in `ton.json`, die Arbeits-WAVs unter `Bearbeitung/`. */
export type TonProject = FreeProjectBase & { app: 'ton' };
export type FreeProject = SchnittProject | BildProject | MotionProject | TonProject;

/** Programm eines freien Projekts (ohne Angabe: Schnitt). Auftragsprojekte sind immer Schnitt. */
export const appOf = (p: FreeProject): ProjectApp => (p.app === 'bild' ? 'bild' : p.app === 'motion' ? 'motion' : p.app === 'ton' ? 'ton' : 'schnitt');
export const isBildProject = (p: FreeProject): p is BildProject => p.app === 'bild';
export const isSchnittProject = (p: FreeProject): p is SchnittProject => p.app !== 'bild' && p.app !== 'motion' && p.app !== 'ton';
export const isMotionProject = (p: FreeProject): p is MotionProject => p.app === 'motion';
export const isTonProject = (p: FreeProject): p is TonProject => p.app === 'ton';

/** Zuletzt geöffnetes Projekt (Start der Werkstatt). */
export type OpenedRef = { kind: 'free' | 'assignment'; id: string };

export type FormatChoice = { id: string; label: string; format: ProjectFormat };

/** Format-Vorlagen für „Neues Projekt“; die erste ist die Voreinstellung. */
export const PROJECT_FORMATS: readonly FormatChoice[] = [
  { id: 'hd25', label: '16:9 · 1920×1080 · 25p', format: { width: 1920, height: 1080, fps: 25 } },
  { id: 'hd30', label: '16:9 · 1920×1080 · 30p', format: { width: 1920, height: 1080, fps: 30 } },
  { id: 'hoch30', label: '9:16 · 1080×1920 · 30p', format: { width: 1080, height: 1920, fps: 30 } },
  { id: 'quadrat30', label: '1:1 · 1080×1080 · 30p', format: { width: 1080, height: 1080, fps: 30 } },
  { id: 'uhd25', label: '4K · 3840×2160 · 25p', format: { width: 3840, height: 2160, fps: 25 } },
];

export const PROJECT_NAME_MAX = 60;

/** „16:9 · 1920×1080 · 25p“; unbekannte Formate als „W×H · fps p“. */
export function formatLabel(f: ProjectFormat): string {
  const known = PROJECT_FORMATS.find((c) => c.format.width === f.width && c.format.height === f.height && c.format.fps === f.fps);
  return known ? known.label : `${f.width}×${f.height} · ${f.fps}p`;
}

/** Name prüfen: getrimmt, 1–60 Zeichen. Gibt den bereinigten Namen oder einen Fehlertext zurück. */
export function checkProjectName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim();
  if (name === '') return { ok: false, error: 'Gib deinem Projekt einen Namen.' };
  if (name.length > PROJECT_NAME_MAX) return { ok: false, error: `Höchstens ${PROJECT_NAME_MAX} Zeichen.` };
  return { ok: true, name };
}

export function newFreeProject(name: string, format: ProjectFormat, now: number, id = `p-${uuid()}`): SchnittProject {
  const base = { id, name, createdAt: now, openedAt: now, format: { ...format } };
  return { ...base, folder: freeProjectFolder(base) };
}

export function newBildProject(name: string, setup: BildSetup, now: number, id = `p-${uuid()}`): BildProject {
  const base = { id, name, createdAt: now, openedAt: now, app: 'bild' as const, bild: { ...setup } };
  return { ...base, folder: freeProjectFolder(base) };
}

export function newMotionProject(name: string, setup: MotionSetup, now: number, id = `p-${uuid()}`): MotionProject {
  const base = { id, name, createdAt: now, openedAt: now, app: 'motion' as const, motion: { ...setup } };
  return { ...base, folder: freeProjectFolder(base) };
}

export function newTonProject(name: string, now: number, id = `p-${uuid()}`): TonProject {
  const base = { id, name, createdAt: now, openedAt: now, app: 'ton' as const };
  return { ...base, folder: freeProjectFolder(base) };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Gespeicherte Liste bereinigen: fehlt sie (ältere Stände), gibt es keine freien Projekte; Einträge ohne
 * ID, Namen oder gültiges Format (Schnitt) bzw. gültige Bildgröße (Bild) fallen weg, fehlende Zeiten werden aufgefüllt.
 * Ohne `app` ist es ein Schnitt-Projekt (Stand vor Phase 2); Programme, die es hier noch nicht gibt, fallen weg.
 */
export function freeProjectsOf(raw: unknown): FreeProject[] {
  if (!Array.isArray(raw)) return [];
  const out: FreeProject[] = [];
  for (const item of raw as unknown[]) {
    const x = item as (Omit<Partial<SchnittProject>, 'app'> & { app?: unknown; bild?: unknown; motion?: unknown }) | null;
    if (!x || typeof x.id !== 'string' || x.id === '' || typeof x.name !== 'string') continue;
    const createdAt = typeof x.createdAt === 'number' ? x.createdAt : 0;
    const times = { id: x.id, name: x.name, createdAt, openedAt: typeof x.openedAt === 'number' ? x.openedAt : createdAt };
    if (x.app === 'bild') {
      const bild = bildSetupOf(x.bild);
      if (!bild) continue;
      out.push({ ...(x as object), ...times, app: 'bild', bild } as BildProject);
      continue;
    }
    if (x.app === 'motion') {
      const motion = motionSetupOf(x.motion);
      if (!motion) continue;
      out.push({ ...(x as object), ...times, app: 'motion', motion } as MotionProject);
      continue;
    }
    if (x.app === 'ton') {
      out.push({ ...(x as object), ...times, app: 'ton' } as TonProject);
      continue;
    }
    if (x.app !== undefined && x.app !== 'schnitt') continue;
    const f = x.format;
    if (!f || !isNum(f.width) || !isNum(f.height) || !isNum(f.fps)) continue;
    out.push({ ...x, ...times, format: f } as SchnittProject);
  }
  return out;
}

/** Ordner des freien Projekts (gespeichert, sonst aus Name und ID). */
export function folderOf(p: FreeProject): string {
  return p.folder && p.folder.trim() !== '' ? p.folder : freeProjectFolder(p);
}
