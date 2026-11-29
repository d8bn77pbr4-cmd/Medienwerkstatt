// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyAnimColor } from '../../src/domain/render/color';
import { buildExport } from '../../src/domain/render/filtergraph';
import { getPreset } from '../../src/domain/render/presets';
import { valueAt } from '../../src/domain/timeline/keyframes';
import { insertEdit, setParamKeys } from '../../src/domain/timeline/ops';
import { resolveFrame } from '../../src/domain/timeline/resolve';
import { newSequence } from '../../src/domain/timeline/sequence';
import type { Ease, Keyframe, MediaItem, Sequence } from '../../src/domain/timeline/types';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const W = 640;
const H = 360;
const FPS = 25;
const k = (t: number, v: number, ease: Ease = 'linear'): Keyframe => ({ t, v, ease });

/** Wie der Rust-Läufer: Protokoll-Whitelist vor jedem `-i`. */
function run(args: string[]): { status: number | null; stderr: string } {
  const guarded = args.flatMap((a) => (a === '-i' ? ['-protocol_whitelist', 'file,pipe', a] : [a]));
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-nostats', ...guarded], { encoding: 'utf8' });
  return { status: r.status, stderr: r.stderr };
}
/** Bild `n` der Datei als Graustufen (Y in 0…255, volle Auflösung). */
function lumaFrame(file: string, n: number): Buffer {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 64 << 20 });
  expect(r.status).toBe(0);
  return r.stdout;
}
/** RGB (0…1) in der Bildmitte von Bild `n` (Mittel über 6×6 Pixel). */
function rgbAtCentre(file: string, n: number): [number, number, number] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 64 << 20 });
  expect(r.status).toBe(0);
  const out = [0, 0, 0];
  for (let dy = -3; dy < 3; dy++) for (let dx = -3; dx < 3; dx++) for (let c = 0; c < 3; c++) out[c] += r.stdout[((H / 2 + dy) * W + W / 2 + dx) * 3 + c];
  return out.map((v) => v / 36 / 255) as [number, number, number];
}
/** Mittelwert eines 6×6-Felds um (x, y). */
const at = (buf: Buffer, x: number, y: number): number => {
  let s = 0;
  for (let dy = -3; dy < 3; dy++) for (let dx = -3; dx < 3; dx++) s += buf[(Math.round(y) + dy) * W + Math.round(x) + dx];
  return s / 36;
};
/** Grauwert 0…1 in `gray` (ffmpeg dehnt dafür den begrenzten Bereich auf 0…255). */
const yCode = (v: number) => 255 * v;

const mk = (id: string, path: string, over: Partial<MediaItem> = {}): MediaItem => ({
  kind: 'video', durationSec: 3, width: W, height: H, fps: FPS, hasAudio: true, hdr: false, videoCodec: 'h264', audioCodec: 'aac',
  rotation: 0, id, name: id, path, proxyPath: null, shotSize: null, ...over,
});

describe.skipIf(!hasFfmpeg)('Keyframes im Export (echtes ffmpeg)', () => {
  let dir: string;
  let box: MediaItem;
  let grey: MediaItem;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mw keyframes '));
    // Schwarz mit weißem Rechteck in der Mitte (halbe Breite und Höhe), dazu ein Sinuston.
    const make = (name: string, vf: string) => {
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=black:s=${W}x${H}:r=${FPS}:d=3,${vf}`, '-f', 'lavfi', '-i', 'sine=f=440:d=3',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', join(dir, name)]);
      expect(r.status).toBe(0);
    };
    make('box.mp4', `drawbox=x=${W / 4}:y=${H / 4}:w=${W / 2}:h=${H / 2}:color=white:t=fill`);
    make('grey.mp4', 'drawbox=x=0:y=0:w=iw:h=ih:color=0x996633:t=fill');
    box = mk('box', join(dir, 'box.mp4'));
    grey = mk('grey', join(dir, 'grey.mp4'));
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const seqWith = (m: MediaItem): Sequence => {
    let s = newSequence({ width: W, height: H, fps: FPS, name: 'K' }, (() => { let i = 0; return () => `id${++i}`; })());
    s = insertEdit(s, m, 0, 3, 0, { video: 'V1', audio: 'A1' }, 'overwrite', { idGen: () => `c${Math.random()}` });
    return s;
  };
  const exportOf = (s: Sequence, media: MediaItem[], name: string): string => {
    const out = join(dir, name);
    const { args } = buildExport(s, media, getPreset('social169'), { lutPathByClipId: {}, titlePngByClipId: {} }, out, { h264Encoder: 'libx264' });
    const r = run(args.map((a) => (a === '1920x1080' ? `${W}x${H}` : a)));
    expect(r.stderr.split('\n').filter((l) => /error|invalid|no such/i.test(l))).toEqual([]);
    expect(r.status).toBe(0);
    return out;
  };

  it('Skalierung 100 → 150 % und Deckkraft 100 → 0 %: sichtbar wie in der Vorschau', () => {
    let s = seqWith(box);
    const v = s.clips.find((c) => c.trackId === 'V1')!;
    s = setParamKeys(s, v.id, 'scale', [k(0, 100), k(50, 150)]);
    s = setParamKeys(s, v.id, 'opacity', [k(50, 100), k(74, 0)]);
    const out = exportOf({ ...s, width: W, height: H }, [box], 'zoom.mp4');
    const P = { x: W * 0.2, y: H / 2 }; // außerhalb des Rechtecks bei 100 %, innerhalb bei 150 %
    const clip = s.clips.find((c) => c.id === v.id)!;
    for (const f of [0, 25, 50, 62, 74]) {
      const buf = lumaFrame(out, f);
      const layer = resolveFrame(s, [box], f).layers[0];
      const scale = valueAt(clip.keyframes!.scale, f, 100) / 100;
      const inside = Math.abs(P.x - W / 2) < (W / 4) * scale - 4;
      // Vorschau-Modell: weiße Fläche × Deckkraft über Schwarz.
      expect(at(buf, W / 2, H / 2), `Mitte @${f}`).toBeCloseTo(yCode(layer.alpha), -1);
      expect(at(buf, P.x, P.y) > 60, `P @${f}`).toBe(inside && layer.alpha > 0.3);
    }
    expect(at(lumaFrame(out, 0), P.x, P.y)).toBeLessThan(30);
    expect(at(lumaFrame(out, 50), P.x, P.y)).toBeGreaterThan(200);
    expect(at(lumaFrame(out, 74), W / 2, H / 2)).toBeLessThan(30);
  }, 120_000);

  it('Drehung 0 → 90° und Position: das Rechteck steht danach hochkant und versetzt', () => {
    let s = seqWith(box);
    const v = s.clips.find((c) => c.trackId === 'V1')!;
    s = setParamKeys(s, v.id, 'rotation', [k(0, 0), k(25, 90, 'easeInOut')]);
    s = setParamKeys(s, v.id, 'posX', [k(25, 0), k(50, 100, 'hold'), k(60, 100)]);
    const out = exportOf(s, [box], 'dreh.mp4');
    // Bei 0°: (Mitte, 0,3·H) liegt im Rechteck (Höhe ±0,25·H), (Mitte + 0,4·W) außerhalb.
    const f0 = lumaFrame(out, 0);
    expect(at(f0, W / 2 + W * 0.2, H / 2)).toBeGreaterThan(200);
    // Bei 90°: das Rechteck ist H/2 breit und W/2 hoch – (Mitte + 0,2·W) liegt jetzt außerhalb.
    const f25 = lumaFrame(out, 25);
    expect(at(f25, W / 2 + W * 0.2, H / 2)).toBeLessThan(40);
    expect(at(f25, W / 2, H / 2 - H * 0.35)).toBeGreaterThan(200);
    // Ab Bild 50 um 100 px nach rechts: links der neuen Mitte wird es dunkel, rechts hell.
    const f55 = lumaFrame(out, 55);
    expect(at(f55, W / 2 - H / 4 - 20, H / 2)).toBeLessThan(40);
    expect(at(f55, W / 2 + 100 + H / 4 - 20, H / 2)).toBeGreaterThan(200);
  }, 120_000);

  it('Belichtung, Kontrast und Sättigung animiert (Hald-CLUT je Bild) = applyAnimColor der Vorschau', () => {
    let s = seqWith(grey);
    const v = s.clips.find((c) => c.trackId === 'V1')!;
    // Statische Korrektur bleibt in der LUT (hier keine Datei: nur die animierten Parameter wirken).
    s = setParamKeys(s, v.id, 'exposure', [k(0, 0), k(50, 0.6)]);
    s = setParamKeys(s, v.id, 'contrast', [k(0, 0), k(50, -40, 'hold'), k(60, 30)]);
    s = setParamKeys(s, v.id, 'saturation', [k(10, 0, 'easeInOut'), k(40, 80)]);
    const out = exportOf(s, [grey], 'farbe.mp4');
    const base = rgbAtCentre(out, 0);
    expect(base[0]).toBeCloseTo(0.6, 1);
    let worst = 0;
    for (const f of [0, 20, 35, 50, 55, 65]) {
      const a = resolveFrame(s, [grey], f).layers[0].anim!;
      const want = applyAnimColor(a, base);
      const got = rgbAtCentre(out, f);
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(got[c] - want[c]) * 255);
    }
    // 8-Bit-CLUT, YUV 4:2:0 im Export und Kodierung: wenige Stufen Abweichung.
    expect(worst).toBeLessThan(6);
  }, 120_000);

  it('Lautstärke 0 → −40 dB (volume mit eval=frame): hinten deutlich leiser', () => {
    let s = seqWith(box);
    const a = s.clips.find((c) => c.trackId === 'A1')!;
    s = setParamKeys(s, a.id, 'volume', [k(0, 0), k(25, 0), k(50, -40)]);
    const out = exportOf(s, [box], 'leise.mp4');
    const mean = (ss: number) => {
      const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(ss), '-t', '0.5', '-i', out, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
      return Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr)![1]);
    };
    expect(mean(0.2) - mean(2.2)).toBeGreaterThan(35);
  }, 120_000);
});
