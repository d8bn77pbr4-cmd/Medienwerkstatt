// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { effectFilter, filterArgs, type LoudTarget } from '../../src/domain/ton/effects';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const ff = (args: string[]) => spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-nostats', ...args], { encoding: 'utf8' });

/** Wie `analyze` (ebur128): integrierte Lautheit und True Peak einer Datei. */
function measure(file: string): { lufs: number; tp: number } {
  const r = ff(['-i', file, '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-']);
  const sum = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1]);
  const tp = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(sum)?.[1]);
  expect(Number.isFinite(lufs) && Number.isFinite(tp), r.stderr.slice(-300)).toBe(true);
  return { lufs, tp };
}

describe.skipIf(!hasFfmpeg)('Lautheit anpassen: zwei Durchgänge mit echtem ffmpeg', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mw ton '));
    // 6 s Sinuston, 440 Hz, leise (≈ −30 dBFS), Stereo, 48 kHz
    expect(ff(['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6:sample_rate=48000', '-af', 'volume=-30dB,aformat=channel_layouts=stereo', '-c:a', 'pcm_f32le', join(dir, 'ton.wav')]).status).toBe(0);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each<[LoudTarget, number]>([['online', -14], ['broadcast', -23]])('%s erreicht %i LUFS ± 1', (target, lufs) => {
    const src = join(dir, 'ton.wav');
    const first = measure(src); // erster Durchgang
    expect(first.lufs).toBeLessThan(-25);
    const out = join(dir, `${target}.wav`);
    const filter = effectFilter({ kind: 'loudness', target }, { integratedLufs: first.lufs, truePeakDbtp: first.tp });
    const r = ff(filterArgs(src, out, filter, 48000)); // zweiter Durchgang
    expect(r.status, r.stderr.slice(-400)).toBe(0);
    const after = measure(out);
    expect(Math.abs(after.lufs - lufs), `${after.lufs} LUFS`).toBeLessThanOrEqual(1);
    expect(after.tp).toBeLessThanOrEqual(-0.9);
  });
});
