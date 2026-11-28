import { EXPOSURE_PRESETS, LOOKS, type ExposurePreset, type Look } from '../../domain/render/looks';
import { SFX, type SfxDef } from '../../domain/render/sfx';
import { STYLE_LABEL, VIDEO_STYLES, type VideoStyle } from '../../domain/timeline/transitionStyles';
import type { LibraryEntry } from './library';

/**
 * Inhalt des Bedienfelds „Effekte“ (Premiere: Effekte-Bedienfeld): alles eigene, freie Voreinstellungen plus die
 * importierten LUTs und Sounds des Nutzers. Jeder Eintrag hat eine stabile Kennung; beim Ziehen wird `fx:<Kennung>` übergeben.
 */
export type FolderId = 'transitions' | 'looks' | 'exposure' | 'sounds' | 'own';

export type Effect =
  | { id: string; kind: 'transition'; folder: 'transitions'; name: string; hint: string; style: VideoStyle }
  | { id: string; kind: 'look'; folder: 'looks'; name: string; hint: string; look: Look }
  | { id: string; kind: 'exposure'; folder: 'exposure'; name: string; hint: string; preset: ExposurePreset }
  | { id: string; kind: 'sound'; folder: 'sounds'; name: string; hint: string; sfx: SfxDef }
  | { id: string; kind: 'lut'; folder: 'own'; name: string; hint: string; entry: LibraryEntry }
  | { id: string; kind: 'usersound'; folder: 'own'; name: string; hint: string; entry: LibraryEntry };

export const FOLDERS: { id: FolderId; label: string }[] = [
  { id: 'transitions', label: 'Videoübergänge' },
  { id: 'looks', label: 'Looks' },
  { id: 'exposure', label: 'Belichtung' },
  { id: 'sounds', label: 'Soundeffekte' },
  { id: 'own', label: 'Eigene (Importiert)' },
];

const TRANSITION_HINT: Record<VideoStyle, string> = {
  dissolve: 'Standardübergang: Das rechte Bild blendet über das linke',
  dipBlack: 'Das linke Bild wird schwarz, dann kommt das rechte aus Schwarz',
  dipWhite: 'Das linke Bild wird weiß, dann kommt das rechte aus Weiß',
  wipeLeft: 'Das rechte Bild schiebt sich von rechts nach links auf',
  wipeRight: 'Das rechte Bild schiebt sich von links nach rechts auf',
  wipeUp: 'Das rechte Bild schiebt sich von unten nach oben auf',
  wipeDown: 'Das rechte Bild schiebt sich von oben nach unten auf',
  pushLeft: 'Beide Bilder wandern nach links',
  pushRight: 'Beide Bilder wandern nach rechts',
  circleOpen: 'Das rechte Bild öffnet sich als Kreis aus der Mitte',
  circleClose: 'Das linke Bild schließt sich als Kreis zur Mitte',
  noise: 'Das rechte Bild löst sich Block für Block ein',
};

export const effectsFor = (entries: readonly LibraryEntry[]): Effect[] => [
  ...VIDEO_STYLES.map((style): Effect => ({ id: `tr:${style}`, kind: 'transition', folder: 'transitions', name: STYLE_LABEL[style], hint: TRANSITION_HINT[style], style })),
  ...LOOKS.map((look): Effect => ({ id: `look:${look.id}`, kind: 'look', folder: 'looks', name: look.name, hint: look.hint, look })),
  ...EXPOSURE_PRESETS.map((preset): Effect => ({ id: `exp:${preset.id}`, kind: 'exposure', folder: 'exposure', name: preset.name, hint: preset.hint, preset })),
  ...SFX.map((sfx): Effect => ({ id: `sfx:${sfx.id}`, kind: 'sound', folder: 'sounds', name: sfx.name, hint: sfx.hint, sfx })),
  ...entries.map((entry): Effect =>
    entry.kind === 'lut'
      ? { id: `lut:${entry.id}`, kind: 'lut', folder: 'own', name: entry.name, hint: 'Eigene 3D-LUT: wirkt nach der Farbkorrektur des Clips', entry }
      : { id: `snd:${entry.id}`, kind: 'usersound', folder: 'own', name: entry.name, hint: 'Eigener Sound', entry },
  ),
];

/** Klein, ohne Akzente: „Überblendung“ findet „uberblendung“, „Schwarz“ findet „SCHWARZ“. */
export const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');

/** Treffer der Suche: jedes Wort muss im Namen, im Hinweis oder im Ordnernamen vorkommen. */
export function matches(e: Effect, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(`${e.name} ${e.hint} ${FOLDERS.find((f) => f.id === e.folder)?.label ?? ''}`);
  return words.every((w) => hay.includes(w));
}

// ---------------------------------------------------------------- Ziehen

export const FX_PREFIX = 'fx:';
export const isEffectId = (dragId: string): boolean => dragId.startsWith(FX_PREFIX);
export const dragIdOf = (e: Pick<Effect, 'id'>): string => `${FX_PREFIX}${e.id}`;
export const effectIdOf = (dragId: string): string => dragId.slice(FX_PREFIX.length);
