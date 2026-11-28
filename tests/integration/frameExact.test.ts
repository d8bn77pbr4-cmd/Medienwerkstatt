// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildExport } from '../../src/domain/render/filtergraph';
import { getPreset, type ExportPreset } from '../../src/domain/render/presets';
import { insertEdit } from '../../src/domain/timeline/ops';
import { newSequence } from '../../src/domain/timeline/sequence';
import type { MediaItem } from '../../src/domain/timeline/types';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const W = 640;
const H = 360;

/** Wie der Rust-Läufer: Protokoll-Whitelist vor jedem `-i`. */
function run(args: string[]) {
  const guarded = args.flatMap((a) => (a === '-i' ? ['-protocol_whitelist', 'file,pipe', a] : [a]));
  return spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-nostats', ...guarded], { encoding: 'utf8' });
}
/** Farbe in der Bildmitte von Bild `n`. */
function centre(file: string, n: number): [number, number, number] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 64 << 20 });
  expect(r.status).toBe(0);
  const o = ((H / 2) * W + W / 2) * 3;
  return [r.stdout[o], r.stdout[o + 1], r.stdout[o + 2]];
}
const isRed = (c: number[]) => c[0] > 180 && c[1] < 70 && c[2] < 70;
const isBlack = (c: number[]) => c.every((v) => v < 30);
const preset = (): ExportPreset => ({ ...getPreset('social169'), size: { width: W, height: H } });

describe.skipIf(!hasFfmpeg)('Clip-Anfang bildgenau (echtes ffmpeg)', () => {
  let dir: string;
  let red30: MediaItem;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mw bildgenau '));
    expect(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=red:s=${W}x${H}:r=30:d=4`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '5', join(dir, 'rot30.mp4')]).status).toBe(0);
    red30 = {
      kind: 'video', durationSec: 4, width: W, height: H, fps: 30, hasAudio: false, hdr: false, videoCodec: 'h264', audioCodec: null,
      rotation: 0, id: 'red30', name: 'red30', path: join(dir, 'rot30.mp4'), proxyPath: null, shotSize: null,
    };
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /**
   * Regression: Die statische Spur setzte den Anfang als `+<Sekunden mit 6 Nachkommastellen>/TB`; Bild 31 bei 30 fps
   * (1,033333 s) landete so auf Bild 30, weil `setpts` abschneidet. Jetzt eine ganze Zahl in Bildern.
   */
  it('ein Clip ab Bild 31 bei 30 fps erscheint genau auf Bild 31 – und andere „krumme“ Anfänge ebenso', () => {
    for (const at of [31, 7, 13, 61, 97]) {
      let s = newSequence({ width: W, height: H, fps: 30, name: 'F' }, () => 's');
      s = insertEdit(s, red30, 0, 1, at, { video: 'V1' }, 'overwrite', { idGen: () => 'c' });
      const out = join(dir, `at${at}.mp4`);
      const { args } = buildExport(s, [red30], preset(), { lutPathByClipId: {}, titlePngByClipId: {} }, out, { h264Encoder: 'libx264' });
      const r = run(args);
      expect(r.status, r.stderr.slice(-400)).toBe(0);
      expect(isBlack(centre(out, at - 1)), `Bild ${at - 1} noch schwarz`).toBe(true);
      expect(isRed(centre(out, at)), `Bild ${at} erstes Bild des Clips`).toBe(true);
    }
  }, 120_000);
});
