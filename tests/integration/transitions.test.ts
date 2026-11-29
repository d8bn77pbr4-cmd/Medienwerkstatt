// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildExport } from '../../src/domain/render/filtergraph';
import { getPreset, type ExportPreset } from '../../src/domain/render/presets';
import { rng } from '../../src/domain/rng';
import { addTransition, insertEdit } from '../../src/domain/timeline/ops';
import { resolveFrame } from '../../src/domain/timeline/resolve';
import { newSequence } from '../../src/domain/timeline/sequence';
import { maskValue, VIDEO_STYLES, type MaskStyle, type VideoStyle } from '../../src/domain/timeline/transitionStyles';
import type { MediaItem, Sequence } from '../../src/domain/timeline/types';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const W = 640;
const H = 360;

/** Wie der Rust-Läufer: Protokoll-Whitelist vor jedem `-i`. */
function run(args: string[]): { status: number | null; stderr: string } {
  const guarded = args.flatMap((a) => (a === '-i' ? ['-protocol_whitelist', 'file,pipe', a] : [a]));
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-nostats', ...guarded], { encoding: 'utf8' });
  return { status: r.status, stderr: r.stderr };
}
/** Bild `n` der Datei als RGB24 (volle Auflösung). */
function rgbFrame(file: string, n: number): Buffer {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 64 << 20 });
  expect(r.status).toBe(0);
  return r.stdout;
}
function grayFrame(file: string, n: number): Buffer {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 64 << 20 });
  expect(r.status).toBe(0);
  return r.stdout;
}
type RGB = [number, number, number];
/** Mittel über 4×4 Pixel um (x, y). */
const px = (buf: Buffer, x: number, y: number): RGB => {
  const out: RGB = [0, 0, 0];
  for (let dy = -2; dy < 2; dy++) for (let dx = -2; dx < 2; dx++) for (let c = 0; c < 3; c++) out[c] += buf[((Math.round(y) + dy) * W + Math.round(x) + dx) * 3 + c];
  return out.map((v) => v / 16) as RGB;
};
const isRed = (c: RGB) => c[0] > 180 && c[1] < 70 && c[2] < 70;
const isBlue = (c: RGB) => c[2] > 140 && c[0] < 80 && c[1] < 80;
const isBlack = (c: RGB) => c[0] < 30 && c[1] < 30 && c[2] < 30;

const mk = (id: string, path: string, over: Partial<MediaItem> = {}): MediaItem => ({
  kind: 'video', durationSec: 4, width: W, height: H, fps: 25, hasAudio: false, hdr: false, videoCodec: 'h264', audioCodec: null,
  rotation: 0, id, name: id, path, proxyPath: null, shotSize: null, ...over,
});
const preset = (): ExportPreset => ({ ...getPreset('social169'), size: { width: W, height: H } });
let ids = 0;
const idGen = () => `id${++ids}`;

describe.skipIf(!hasFfmpeg)('Videoübergänge im Export (echtes ffmpeg)', () => {
  let dir: string;
  let red: MediaItem;
  let blue: MediaItem;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mw uebergaenge '));
    const make = (name: string, color: string, fps: number, frames: number) => {
      // Jedes Bild trägt seine Nummer in der Helligkeit des linken oberen Blocks (Rot-Kanal bleibt die Farbe): nur Farbe zählt hier.
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=${W}x${H}:r=${fps}:d=${frames / fps}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '5', join(dir, name)]);
      expect(r.status).toBe(0);
    };
    make('rot.mp4', 'red', 25, 100);
    make('blau.mp4', 'blue', 25, 100);
    red = mk('red', join(dir, 'rot.mp4'));
    blue = mk('blue', join(dir, 'blau.mp4'));
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** Rot 0–50, Blau 50–100, Überblendung (20 Bilder, Fenster 40–60) im Stil `style`; beide Clips haben je 1 s Überhang. */
  function twoClips(style?: VideoStyle): Sequence {
    let s = newSequence({ width: W, height: H, fps: 25, name: 'Ü' }, idGen);
    s = insertEdit(s, red, 1, 3, 0, { video: 'V1' }, 'overwrite', { idGen });
    s = insertEdit(s, blue, 1, 3, 50, { video: 'V1' }, 'overwrite', { idGen });
    const [a, b] = s.clips.filter((c) => c.trackId === 'V1').sort((x, y) => x.start - y.start);
    return addTransition(s, [red, blue], a.id, b.id, 20, { idGen }, style).seq;
  }
  const exportOf = (s: Sequence, media: MediaItem[], name: string): string => {
    const out = join(dir, name);
    const { args } = buildExport(s, media, preset(), { lutPathByClipId: {}, titlePngByClipId: {} }, out, { h264Encoder: 'libx264' });
    const r = run(args);
    expect(r.stderr.split('\n').filter((l) => /error|invalid|no such|unable/i.test(l)), r.stderr.slice(-600)).toEqual([]);
    expect(r.status).toBe(0);
    return out;
  };

  it('Wischen links: in der Mitte der Blende links Rot, rechts Blau; vorher ganz Rot, nachher ganz Blau', () => {
    const out = exportOf(twoClips('wipeLeft'), [red, blue], 'wipe.mp4');
    const mid = rgbFrame(out, 50);
    expect(isRed(px(mid, W * 0.25, H / 2))).toBe(true);
    expect(isBlue(px(mid, W * 0.75, H / 2))).toBe(true);
    expect(isRed(px(rgbFrame(out, 38), W * 0.9, H / 2))).toBe(true);
    expect(isBlue(px(rgbFrame(out, 62), W * 0.1, H / 2))).toBe(true);
    // Die Kante wandert von rechts nach links: bei Bild 45 (p = ¼) ist nur das rechte Viertel blau.
    const q = rgbFrame(out, 45);
    expect(isRed(px(q, W * 0.5, H / 2))).toBe(true);
    expect(isBlue(px(q, W * 0.9, H / 2))).toBe(true);
  }, 120_000);

  it('Kreis auf: in der Mitte der Blende innen Blau, in den Ecken Rot; Kreis zu: umgekehrt', () => {
    const open = rgbFrame(exportOf(twoClips('circleOpen'), [red, blue], 'kreis-auf.mp4'), 50);
    expect(isBlue(px(open, W / 2, H / 2))).toBe(true);
    expect(isRed(px(open, 12, 12))).toBe(true);
    expect(isRed(px(open, W - 12, H - 12))).toBe(true);
    const close = rgbFrame(exportOf(twoClips('circleClose'), [red, blue], 'kreis-zu.mp4'), 50);
    expect(isRed(px(close, W / 2, H / 2))).toBe(true);
    expect(isBlue(px(close, 12, 12))).toBe(true);
  }, 120_000);

  it('Blende über Schwarz: Mitte schwarz, davor abgedunkeltes Rot, danach abgedunkeltes Blau', () => {
    const out = exportOf(twoClips('dipBlack'), [red, blue], 'dip.mp4');
    expect(isBlack(px(rgbFrame(out, 50), W / 2, H / 2))).toBe(true);
    const before = px(rgbFrame(out, 45), W / 2, H / 2);
    expect(before[0]).toBeGreaterThan(60);
    expect(before[0]).toBeLessThan(200);
    expect(before[2]).toBeLessThan(40);
    const after = px(rgbFrame(out, 55), W / 2, H / 2);
    expect(after[2]).toBeGreaterThan(40);
    expect(after[0]).toBeLessThan(40);
    expect(isRed(px(rgbFrame(out, 38), W / 2, H / 2))).toBe(true);
    expect(isBlue(px(rgbFrame(out, 62), W / 2, H / 2))).toBe(true);
  }, 120_000);

  it('Blende über Weiß: Mitte weiß', () => {
    const c = px(rgbFrame(exportOf(twoClips('dipWhite'), [red, blue], 'dip-weiss.mp4'), 50), W / 2, H / 2);
    expect(c.every((v) => v > 225)).toBe(true);
  }, 120_000);

  it('Schieben links: in der Mitte links Rot (nach links geschoben), rechts Blau', () => {
    const out = exportOf(twoClips('pushLeft'), [red, blue], 'push.mp4');
    const mid = rgbFrame(out, 50);
    expect(isRed(px(mid, W * 0.25, H / 2))).toBe(true);
    expect(isBlue(px(mid, W * 0.75, H / 2))).toBe(true);
    expect(isRed(px(rgbFrame(out, 38), W * 0.5, H / 2))).toBe(true);
    expect(isBlue(px(rgbFrame(out, 62), W * 0.5, H / 2))).toBe(true);
  }, 120_000);

  it('Auflösen: etwa die Hälfte der Blöcke ist in der Mitte schon Blau', () => {
    // Nur die Helligkeit (volle Auflösung): Rot ≈ 54, Blau ≈ 18 – die Farbart ist bei 2,7-px-Blöcken unterabgetastet.
    const mid = grayFrame(exportOf(twoClips('noise'), [red, blue], 'noise.mp4'), 50);
    let blueN = 0;
    const n = 1500;
    const r = rng('aufloesen');
    for (let i = 0; i < n; i++) {
      // Ein Pixel an zufälliger Stelle; die Blöcke sind bei 640 px nur ~2,7 px breit, Chroma-Unterabtastung mischt an den Rändern.
      const o = Math.floor(8 + r() * (H - 16)) * W + Math.floor(8 + r() * (W - 16));
      if (mid[o] < 36) blueN++;
    }
    expect(blueN / n).toBeGreaterThan(0.35);
    expect(blueN / n).toBeLessThan(0.65);
  }, 120_000);

  it('Export = Vorschau: Maske von resolveFrame/maskValue stimmt mit dem Bild überein (Wischen rechts, Kreis auf, Auflösen)', () => {
    for (const style of ['wipeRight', 'circleOpen', 'noise'] as MaskStyle[]) {
      const s = twoClips(style);
      const out = exportOf(s, [red, blue], `ref-${style}.mp4`);
      for (const f of [43, 47, 53, 57]) {
        const fx = resolveFrame(s, [red, blue], f).layers.find((l) => l.mediaId === 'blue')?.fx;
        expect(fx?.kind).toBe('mask');
        if (fx?.kind !== 'mask') continue;
        const buf = rgbFrame(out, f);
        let agree = 0;
        let total = 0;
        for (let y = 10; y < H - 10; y += 23) {
          for (let x = 10; x < W - 10; x += 29) {
            const expected = maskValue(style, fx.p, (x + 0.5) / W, (y + 0.5) / H, W / H);
            const c = px(buf, x, y);
            if (!isRed(c) && !isBlue(c)) continue; // Kante: Unterabtastung der Farbe
            total++;
            if (isBlue(c) === (expected === 1)) agree++;
          }
        }
        expect(total, `${style} @${f}`).toBeGreaterThan(40);
        expect(agree / total, `${style} @${f}`).toBeGreaterThan(style === 'noise' ? 0.85 : 0.97);
      }
    }
  }, 240_000);

  it('Übergänge auch bei Clips mit Bewegung (Skalierung 80 %): Maske im Bildraum des Clips, Schieben und Blenden', () => {
    const scaled = (style: VideoStyle): Sequence => {
      const s = twoClips(style);
      return { ...s, clips: s.clips.map((c) => (c.mediaId === 'blue' ? { ...c, motion: { scale: 80, posX: 0, posY: 0, rotation: 0, opacity: 100 } } : c)) };
    };
    const wipe = rgbFrame(exportOf(scaled('wipeLeft'), [red, blue], 'sk-wipe.mp4'), 50);
    expect(isRed(px(wipe, W * 0.25, H / 2))).toBe(true);
    expect(isBlue(px(wipe, W * 0.75, H / 2))).toBe(true);
    // Das skalierte Blau lässt den Rand frei: links/rechts außen bleibt Rot sichtbar (Rot liegt darunter).
    expect(isRed(px(wipe, W * 0.97, H / 2))).toBe(true);
    const push = rgbFrame(exportOf(scaled('pushLeft'), [red, blue], 'sk-push.mp4'), 50);
    expect(isRed(px(push, W * 0.2, H / 2))).toBe(true);
    expect(isBlue(px(push, W * 0.8, H / 2))).toBe(true);
    expect(isBlack(px(rgbFrame(exportOf(scaled('dipBlack'), [red, blue], 'sk-dip.mp4'), 50), W / 2, H / 2))).toBe(true);
  }, 180_000);

  it('Alle Stile exportieren ohne Fehler und mit voller Länge', () => {
    for (const style of VIDEO_STYLES) {
      const out = exportOf(twoClips(style), [red, blue], `alle-${style}.mp4`);
      const r = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out], { encoding: 'utf8' });
      expect(Number(r.stdout.trim()), style).toBe(100);
    }
  }, 300_000);
});
