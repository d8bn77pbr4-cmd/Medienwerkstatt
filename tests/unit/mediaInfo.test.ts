import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COMMANDS, type CommandCtx } from '../../src/features/werkstatt/commands';
import { KIND_LABEL, codecLabel, containerInfo, durationLabel, fmtDuration, rotationLabel } from '../../src/features/werkstatt/mediaInfo';
import { matchKey } from '../../src/features/werkstatt/keymap';
import { resetWerkstattForTests, useWerkstatt } from '../../src/features/werkstatt/uiStore';
import { resetProjectForTests, useProject } from '../../src/state/projectStore';
import type { MediaItem, Project } from '../../src/domain/timeline/types';

const item = (o: Partial<MediaItem> = {}): MediaItem => ({
  id: 'm1', name: 'IMG_0042.MOV', path: '/p/Medien/IMG_0042.MOV', proxyPath: null, shotSize: null,
  kind: 'video', durationSec: 83.4, width: 1080, height: 1920, fps: 29.97, hasAudio: true, hdr: true,
  videoCodec: 'hevc', audioCodec: 'aac', rotation: -90, container: 'mov,mp4,m4a,3gp,3g2,mj2', ...o,
});

describe('Medien-Info: Beschriftungen', () => {
  it('Art als Text: Video, Bild, Ton', () => {
    expect(KIND_LABEL).toEqual({ video: 'Video', image: 'Bild', audio: 'Ton' });
  });

  it('Container: mov,mp4,… nach Dateiendung, sonst nach Formatname; ältere Projekte nur nach Endung', () => {
    expect(containerInfo(item())).toEqual({ label: 'QuickTime (MOV)', raw: 'mov,mp4,m4a,3gp,3g2,mj2' });
    expect(containerInfo(item({ path: '/x/a.mp4' })).label).toBe('MPEG-4 (MP4)');
    expect(containerInfo(item({ path: '/x/a.webm', container: 'matroska,webm' })).label).toBe('Matroska/WebM');
    expect(containerInfo(item({ path: '/x/b.png', container: 'png_pipe' })).label).toBe('Einzelbild (PNG)');
    expect(containerInfo(item({ path: '/x/b.jpg', container: 'image2' })).label).toBe('Einzelbild (JPEG)');
    expect(containerInfo(item({ container: undefined }))).toEqual({ label: 'QuickTime (MOV) (laut Dateiendung)', raw: null });
    expect(containerInfo(item({ container: undefined, path: '/x/ohne' })).label).toBe('unbekannt');
    expect(containerInfo(item({ container: 'exotisch', path: '/x/ohne' })).label).toBe('exotisch');
  });

  it('Codecs mit verständlichem Namen; JPEG-Bilder heißen JPEG; Unbekanntes bleibt roh', () => {
    expect(codecLabel('hevc', 'video')).toBe('HEVC (H.265)');
    expect(codecLabel('h264', 'video')).toBe('H.264 (AVC)');
    expect(codecLabel('mjpeg', 'image')).toBe('JPEG');
    expect(codecLabel('mjpeg', 'video')).toBe('Motion-JPEG');
    expect(codecLabel('pcm_s24le', 'audio')).toBe('PCM 24 bit');
    expect(codecLabel('cfhd', 'video')).toBe('cfhd');
    expect(codecLabel(null, 'video')).toBeNull();
  });

  it('Dauer: Bilder sind Standbilder, sonst m:ss mit Sekunden; Drehung', () => {
    expect(durationLabel(item())).toBe('1:23 (83,4 s)');
    expect(durationLabel(item({ kind: 'image', durationSec: 0 }))).toBe('Standbild (wird mit 5 s eingefügt)');
    expect(fmtDuration(0)).toBe('0:00');
    expect(fmtDuration(3723)).toBe('1:02:03');
    expect(rotationLabel(-90)).toBe('-90°');
    expect(rotationLabel(0)).toBe('keine');
  });
});

describe('⌘I öffnet die Medien-Info', () => {
  const ctx = (sourceId: string | null): CommandCtx => ({
    program: null,
    source: sourceId ? ({ item: { id: sourceId } } as never) : null,
    active: () => 'program',
  });
  beforeEach(() => {
    resetProjectForTests();
    resetWerkstattForTests();
    const project: Project = { version: 1, media: [item(), item({ id: 'm2', name: 'b.mov' })], sequences: [], activeSequenceId: 's', exports: [] };
    useProject.setState({ project });
  });
  afterEach(() => {
    resetProjectForTests();
    resetWerkstattForTests();
  });

  it('⌘I ist belegt (und nicht mit I = Eingang verwechselt)', () => {
    expect(matchKey({ key: 'i', metaKey: true, shiftKey: false, altKey: false, ctrlKey: false })?.command).toBe('media.info');
    expect(matchKey({ key: 'i', metaKey: false, shiftKey: false, altKey: false, ctrlKey: false })?.command).toBe('mark.in');
  });

  it('nimmt das gewählte Medium der Bibliothek, sonst das im Quell-Monitor, sonst nichts', () => {
    COMMANDS['media.info'](ctx(null));
    expect(useWerkstatt.getState().mediaInfoId).toBeNull();
    COMMANDS['media.info'](ctx('m2'));
    expect(useWerkstatt.getState().mediaInfoId).toBe('m2');
    useWerkstatt.getState().openMediaInfo(null);
    useWerkstatt.getState().selectMedia('m1');
    COMMANDS['media.info'](ctx('m2'));
    expect(useWerkstatt.getState().mediaInfoId).toBe('m1');
  });

  it('neues Projekt: Auswahl und offene Info sind weg', () => {
    useWerkstatt.getState().openMediaInfo('m1');
    expect(useWerkstatt.getState().binSelection).toBe('m1');
    useWerkstatt.getState().resetForProject();
    expect(useWerkstatt.getState().mediaInfoId).toBeNull();
    expect(useWerkstatt.getState().binSelection).toBeNull();
  });
});
