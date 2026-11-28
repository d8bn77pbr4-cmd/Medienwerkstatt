import type { MediaItem } from '../../domain/timeline/types';

/**
 * Beschriftungen für Medienart, Container und Codecs (Medienbibliothek und „Medien-Info“). Rein, ohne React.
 * Rohwerte von ffprobe bleiben sichtbar daneben stehen, damit sich die Angaben mit `ffprobe` im Terminal vergleichen lassen.
 */

export const KIND_LABEL: Record<MediaItem['kind'], string> = { video: 'Video', image: 'Bild', audio: 'Ton' };

/** Standbilder haben keine eigene Länge: ohne Ausmarke werden sie so lange eingefügt. */
export const IMAGE_SEC = 5;

export const fmtFps = (fps: number): string => (Number.isInteger(fps) ? String(fps) : fps.toFixed(2).replace('.', ','));

/** „0:05“, „12:03“, „1:02:03“. */
export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

const extOf = (path: string): string => {
  const name = path.split(/[\\/]/).pop() ?? '';
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
};

const BY_EXT: Record<string, string> = {
  mov: 'QuickTime (MOV)',
  mp4: 'MPEG-4 (MP4)',
  m4v: 'MPEG-4 (M4V)',
  m4a: 'MPEG-4 Audio (M4A)',
  webm: 'WebM',
  mkv: 'Matroska (MKV)',
  avi: 'AVI',
  mts: 'AVCHD (MTS)',
  ts: 'MPEG-TS',
  mxf: 'MXF',
  wav: 'WAV',
  aif: 'AIFF',
  aiff: 'AIFF',
  mp3: 'MP3',
  flac: 'FLAC',
  png: 'PNG',
  jpg: 'JPEG',
  jpeg: 'JPEG',
  heic: 'HEIC',
  tif: 'TIFF',
  tiff: 'TIFF',
  gif: 'GIF',
  webp: 'WebP',
};

/** ffprobe-Formatnamen, die nicht schon über die Dateiendung eindeutig sind. */
const BY_FORMAT: [RegExp, string][] = [
  [/^matroska/, 'Matroska/WebM'],
  [/^avi$/, 'AVI'],
  [/^mpegts$/, 'MPEG-TS'],
  [/^mxf/, 'MXF'],
  [/^wav$/, 'WAV'],
  [/^aiff$/, 'AIFF'],
  [/^mp3$/, 'MP3'],
  [/^flac$/, 'FLAC'],
  [/^ogg$/, 'Ogg'],
  [/^gif$/, 'GIF'],
  [/^(image2|[a-z0-9]+_pipe)$/, 'Einzelbild'],
];

/**
 * Container: Name und ffprobe-Rohwert. `mov,mp4,…` gilt für MOV, MP4 und M4A gleichermaßen, dort entscheidet die Dateiendung.
 * Ältere Projekte kennen den Container nicht: dann nur nach Dateiendung (`raw` ist `null`).
 */
export function containerInfo(m: Pick<MediaItem, 'container' | 'path'>): { label: string; raw: string | null } {
  const ext = BY_EXT[extOf(m.path)];
  const raw = m.container ?? null;
  if (!raw) return { label: ext ? `${ext} (laut Dateiendung)` : 'unbekannt', raw: null };
  if (raw.startsWith('mov,mp4')) return { label: ext ?? 'QuickTime/MP4', raw };
  const hit = BY_FORMAT.find(([re]) => re.test(raw));
  return { label: hit ? (hit[1] === 'Einzelbild' && ext ? `Einzelbild (${ext})` : hit[1]) : (ext ?? raw), raw };
}

const CODECS: Record<string, string> = {
  h264: 'H.264 (AVC)',
  hevc: 'HEVC (H.265)',
  prores: 'Apple ProRes',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
  mpeg4: 'MPEG-4 Part 2',
  mpeg2video: 'MPEG-2',
  dnxhd: 'Avid DNxHD/DNxHR',
  png: 'PNG',
  gif: 'GIF',
  webp: 'WebP',
  tiff: 'TIFF',
  aac: 'AAC',
  mp3: 'MP3',
  opus: 'Opus',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  alac: 'Apple Lossless (ALAC)',
  ac3: 'Dolby Digital (AC-3)',
  eac3: 'Dolby Digital Plus (E-AC-3)',
  pcm_s16le: 'PCM 16 bit',
  pcm_s16be: 'PCM 16 bit',
  pcm_s24le: 'PCM 24 bit',
  pcm_s24be: 'PCM 24 bit',
  pcm_s32le: 'PCM 32 bit',
  pcm_f32le: 'PCM 32 bit Gleitkomma',
};

/** Codec-Name zum ffprobe-Kürzel; `mjpeg` ist bei Bildern schlicht JPEG. */
export function codecLabel(codec: string | null, kind: MediaItem['kind']): string | null {
  if (!codec) return null;
  if (codec === 'mjpeg') return kind === 'image' ? 'JPEG' : 'Motion-JPEG';
  return CODECS[codec] ?? codec;
}

/** Dauer für die Info: Bilder sind Standbilder, sonst „1:23 (83,4 s)“. */
export function durationLabel(m: Pick<MediaItem, 'kind' | 'durationSec'>): string {
  if (m.kind === 'image') return `Standbild (wird mit ${IMAGE_SEC} s eingefügt)`;
  const sec = m.durationSec.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  return `${fmtDuration(m.durationSec)} (${sec} s)`;
}

export const rotationLabel = (rotation: number): string => (rotation ? `${rotation}°` : 'keine');
