// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyCube, parseCube } from '../../src/domain/render/cube';
import { buildExport } from '../../src/domain/render/filtergraph';
import { buildCubeLut } from '../../src/domain/render/lut';
import { getPreset, type ExportPreset } from '../../src/domain/render/presets';
import { insertEdit, mapClipColor, setCustomLut } from '../../src/domain/timeline/ops';
import { newSequence } from '../../src/domain/timeline/sequence';
import type { MediaItem, Sequence } from '../../src/domain/timeline/types';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const W = 640;
const H = 360;
const LUT_FILE = resolve(__dirname, '../fixtures/images/e2e-look.cube');

function run(args: string[]) {
  const guarded = args.flatMap((a) => (a === '-i' ? ['-protocol_whitelist', 'file,pipe', a] : [a]));
  return spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-nostats', ...guarded], { encoding: 'utf8' });
}
function centre(file: string, n: number): [number, number, number] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 64 << 20 });
  expect(r.status).toBe(0);
  const o = ((H / 2) * W + W / 2) * 3;
  return [r.stdout[o], r.stdout[o + 1], r.stdout[o + 2]];
}
const preset = (): ExportPreset => ({ ...getPreset('social169'), size: { width: W, height: H } });
const near = (a: number[], b: number[], tol = 14) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} ≈ ${b}`).toBeLessThanOrEqual(tol));

describe.skipIf(!hasFfmpeg)('Eigene LUT im Export (echtes ffmpeg)', () => {
  let dir: string;
  let lutPath: string;
  let red: MediaItem;
  let grey: MediaItem;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mw lut '));
    mkdirSync(join(dir, 'LUTs'));
    lutPath = join(dir, 'LUTs', "Mein Look (2), [a]; 'b'.cube");
    copyFileSync(LUT_FILE, lutPath);
    const make = (name: string, color: string) =>
      expect(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=${W}x${H}:r=25:d=2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(dir, name)]).status).toBe(0);
    make('rot.mp4', 'red');
    make('grau.mp4', '0x808080');
    const mk = (id: string, file: string): MediaItem => ({
      kind: 'video', durationSec: 2, width: W, height: H, fps: 25, hasAudio: false, hdr: false, videoCodec: 'h264', audioCodec: null,
      rotation: 0, id, name: id, path: join(dir, file), proxyPath: null, shotSize: null,
    });
    red = mk('red', 'rot.mp4');
    grey = mk('grey', 'grau.mp4');
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const seqOf = (m: MediaItem): Sequence => insertEdit(newSequence({ width: W, height: H, fps: 25, name: 'L' }, () => 's'), m, 0, 2, 0, { video: 'V1' }, 'overwrite', { idGen: () => 'c' });
  const exportOf = (s: Sequence, m: MediaItem, name: string, assets: { lutPathByClipId?: Record<string, string> } = {}) => {
    const out = join(dir, name);
    const { args } = buildExport(s, [m], preset(), { lutPathByClipId: assets.lutPathByClipId ?? {}, titlePngByClipId: {}, customLutPathByClipId: { c: lutPath } }, out, { h264Encoder: 'libx264' });
    const r = run(args);
    expect(r.stderr.split('\n').filter((l) => /error|invalid|no such|unable/i.test(l)), r.stderr.slice(-500)).toEqual([]);
    expect(r.status).toBe(0);
    return out;
  };

  it('statischer Pfad: Rot wird durch die LUT zu (R/2, 0, B 0,5) – wie applyCube der Vorschau', () => {
    const cube = parseCube(copyText());
    const want = applyCube(cube, [1, 0, 0]).map((v) => v * 255);
    const s = setCustomLut(seqOf(red), ['c'], { name: 'Mein Look', path: 'LUTs/x.cube' });
    near(centre(exportOf(s, red, 'static.mp4'), 10), want, 16);
    // Ohne LUT bleibt Rot Rot.
    const plain = join(dir, 'plain.mp4');
    const { args } = buildExport(seqOf(red), [red], preset(), { lutPathByClipId: {}, titlePngByClipId: {} }, plain, { h264Encoder: 'libx264' });
    expect(run(args).status).toBe(0);
    near(centre(plain, 10), [255, 0, 0], 40);
  });

  it('Bewegung (Skalierung 80 %): die LUT wirkt auch auf dem Weg mit Overlay', () => {
    const s0 = setCustomLut(seqOf(red), ['c'], { name: 'Mein Look', path: 'LUTs/x.cube' });
    const s = { ...s0, clips: s0.clips.map((c) => ({ ...c, motion: { scale: 80, posX: 0, posY: 0, rotation: 0, opacity: 100 } })) };
    near(centre(exportOf(s, red, 'motion.mp4'), 10), applyCube(parseCube(copyText()), [1, 0, 0]).map((v) => v * 255), 16);
  });

  it('Reihenfolge: erst die Farbkorrektur, dann die eigene LUT (nicht umgekehrt)', () => {
    // Grau 0,5, Belichtung −1 → 0,25; danach LUT (R·0,5, G·0,8, B·0,5+0,5) → (0,125, 0,2, 0,625).
    const exposure = { exposure: -1, contrast: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, saturation: 0 };
    let s = mapClipColor(seqOf(grey), ['c'], () => exposure);
    s = setCustomLut(s, ['c'], { name: 'Mein Look', path: 'LUTs/x.cube' });
    const gradeLut = join(dir, 'grade.cube');
    writeFileSync(gradeLut, buildCubeLut(exposure));
    const out = exportOf(s, grey, 'order.mp4', { lutPathByClipId: { c: gradeLut } });
    near(centre(out, 10), [0.125 * 255, 0.2 * 255, 0.625 * 255], 16);
  });
});

function copyText(): string {
  return readFileSync(LUT_FILE, 'utf8');
}
