import { rng } from '../rng';

/**
 * Eigene Soundeffekte, rein berechnet (kein Fremdmaterial, keine Lizenz): deterministisches PCM, 48 kHz Stereo, Spitzen bei
 * −3 dBFS (der „Raumton“ bewusst viel leiser). Zufall kommt nur aus `rng` mit festem Seed, also ist jedes Rendern gleich.
 */
export const SFX_RATE = 48000;
/** Spitzenpegel der Effekte: 0,7 ≈ −3,1 dBFS (also unter −3 dBFS, auch nach dem Runden auf 16 Bit). */
export const SFX_PEAK = 0.7;
/** Der Raumton ist ein Hintergrund: Spitze bei 0,03 ≈ −30,5 dBFS. */
export const ROOM_PEAK = 0.03;

export type Stereo = { left: Float32Array; right: Float32Array };
export type SfxId = 'whoosh' | 'swoosh' | 'klick' | 'pop' | 'impact' | 'riser' | 'ding' | 'raumton';
export type SfxDef = { id: SfxId; name: string; file: string; seconds: number; hint: string; peak: number; render(): Stereo };

const TAU = Math.PI * 2;
const frames = (sec: number): number => Math.round(sec * SFX_RATE);
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Weißes Rauschen −1 … 1 aus einem Seed. */
const noiseOf = (seed: string): (() => number) => {
  const r = rng(`sfx:${seed}`);
  return () => r() * 2 - 1;
};

/** Zustandsvariablen-Filter (Chamberlin): Bandpass mit zeitlich veränderlicher Mittenfrequenz. */
class Svf {
  private low = 0;
  private band = 0;
  band_(x: number, hz: number, q: number): number {
    const f = 2 * Math.sin(Math.PI * Math.min(hz, SFX_RATE * 0.2) / SFX_RATE);
    this.low += f * this.band;
    const high = x - this.low - this.band / q;
    this.band += f * high;
    return this.band;
  }
}

/** Gleichleistungs-Panorama: pan −1 (links) … 1 (rechts). */
const pan = (p: number): [number, number] => {
  const a = ((clamp01((p + 1) / 2)) * Math.PI) / 2;
  return [Math.cos(a), Math.sin(a)];
};

/** An den Rändern 2 ms ein-/ausblenden (kein Knacken), danach auf den Spitzenpegel `peak` skalieren. */
function finish(s: Stereo, peak: number): Stereo {
  const n = s.left.length;
  const ramp = Math.min(frames(0.002), n >> 1);
  let max = 0;
  for (const ch of [s.left, s.right]) {
    for (let i = 0; i < n; i++) {
      if (i < ramp) ch[i] *= i / ramp;
      else if (i >= n - ramp) ch[i] *= (n - 1 - i) / ramp;
      max = Math.max(max, Math.abs(ch[i]));
    }
  }
  const k = max > 0 ? peak / max : 0;
  for (const ch of [s.left, s.right]) for (let i = 0; i < n; i++) ch[i] *= k;
  return s;
}
const blank = (sec: number): Stereo => ({ left: new Float32Array(frames(sec)), right: new Float32Array(frames(sec)) });

/** Rauschen durch einen Bandpass, dessen Mitte `hz(t01)` folgt, mal Hüllkurve `env(t01)`, mit wanderndem Panorama. */
function sweep(seed: string, sec: number, hz: (t: number) => number, q: number, env: (t: number) => number, panAt: (t: number) => number): Stereo {
  const out = blank(sec);
  const n = out.left.length;
  const [nl, nr] = [noiseOf(`${seed}:l`), noiseOf(`${seed}:r`)];
  const [fl, fr] = [new Svf(), new Svf()];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const e = env(t);
    const [gl, gr] = pan(panAt(t));
    out.left[i] = fl.band_(nl(), hz(t), q) * e * gl * 1.4;
    out.right[i] = fr.band_(nr(), hz(t), q) * e * gr * 1.4;
  }
  return out;
}

const whoosh = (): Stereo => finish(
  sweep('whoosh', 1.2, (t) => 260 * (14 ** Math.sin(Math.PI * t)), 1.6, (t) => Math.sin(Math.PI * t) ** 2 * (1 - 0.3 * t), (t) => -0.8 + 1.6 * t),
  SFX_PEAK,
);
const swoosh = (): Stereo => finish(
  sweep('swoosh', 0.7, (t) => 1400 * (5 ** t), 2.2, (t) => (1 - Math.exp(-t * 14)) * Math.exp(-t * 3.2), (t) => 0.7 - 1.4 * t),
  SFX_PEAK,
);

function klick(): Stereo {
  const out = blank(0.08);
  const n = noiseOf('klick');
  for (let i = 0; i < out.left.length; i++) {
    const t = i / SFX_RATE;
    const v = Math.sin(TAU * 2600 * t) * Math.exp(-t / 0.004) + n() * Math.exp(-t / 0.0015) * 0.6;
    out.left[i] = v;
    out.right[i] = v;
  }
  return finish(out, SFX_PEAK);
}

function pop(): Stereo {
  const out = blank(0.2);
  let phase = 0;
  for (let i = 0; i < out.left.length; i++) {
    const t = i / SFX_RATE;
    const hz = 140 + 800 * Math.exp(-t / 0.018);
    phase += (TAU * hz) / SFX_RATE;
    const v = Math.sin(phase) * Math.exp(-t / 0.045);
    out.left[i] = v;
    out.right[i] = v;
  }
  return finish(out, SFX_PEAK);
}

function impact(): Stereo {
  const out = blank(1.8);
  const [nl, nr] = [noiseOf('impact:l'), noiseOf('impact:r')];
  let phase = 0;
  let lpl = 0;
  let lpr = 0;
  for (let i = 0; i < out.left.length; i++) {
    const t = i / SFX_RATE;
    const hz = 38 + 90 * Math.exp(-t / 0.11);
    phase += (TAU * hz) / SFX_RATE;
    const body = Math.sin(phase) * Math.exp(-t / 0.55);
    // Rauschstoß, tiefpassgefiltert (Einpol), klingt in 0,2 s ab.
    lpl += 0.12 * (nl() - lpl);
    lpr += 0.12 * (nr() - lpr);
    const burst = Math.exp(-t / 0.07) * 1.6;
    out.left[i] = body + lpl * burst;
    out.right[i] = body + lpr * burst;
  }
  return finish(out, SFX_PEAK);
}

function riser(): Stereo {
  const sec = 2;
  const s = sweep('riser', sec, (t) => 200 * (30 ** t), 1.2, (t) => t ** 2.2, (t) => Math.sin(TAU * t * 2) * 0.35);
  let phase = 0;
  for (let i = 0; i < s.left.length; i++) {
    const t = i / s.left.length;
    phase += (TAU * 220 * (4 ** t)) / SFX_RATE;
    const tone = Math.sin(phase) * t ** 2 * 0.35;
    s.left[i] += tone;
    s.right[i] += tone;
  }
  return finish(s, SFX_PEAK);
}

function ding(): Stereo {
  const out = blank(1.5);
  const partials: [number, number, number][] = [[1, 1, 0.9], [2.0, 0.45, 0.5], [3.01, 0.22, 0.28], [4.17, 0.1, 0.16], [5.43, 0.05, 0.1]];
  for (let i = 0; i < out.left.length; i++) {
    const t = i / SFX_RATE;
    let v = 0;
    for (const [m, a, tau] of partials) v += Math.sin(TAU * 880 * m * t) * a * Math.exp(-t / tau);
    v *= 1 - Math.exp(-t / 0.002);
    out.left[i] = v;
    out.right[i] = v * 0.97;
  }
  return finish(out, SFX_PEAK);
}

/** Rosa Rauschen (Paul Kellet, 3 Pole), sehr leise, an den Enden 0,3 s weich. */
function raumton(): Stereo {
  const out = blank(10);
  for (const [ch, seed] of [[out.left, 'raum:l'], [out.right, 'raum:r']] as const) {
    const n = noiseOf(seed);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < ch.length; i++) {
      const w = n();
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      ch[i] = b0 + b1 + b2 + w * 0.1848;
    }
  }
  const soft = frames(0.3);
  for (const ch of [out.left, out.right]) {
    for (let i = 0; i < soft; i++) {
      const g = i / soft;
      ch[i] *= g;
      ch[ch.length - 1 - i] *= g;
    }
  }
  return finish(out, ROOM_PEAK);
}

const def = (id: SfxId, name: string, file: string, seconds: number, hint: string, render: () => Stereo, peak = SFX_PEAK): SfxDef => ({ id, name, file, seconds, hint, peak, render });

export const SFX: readonly SfxDef[] = [
  def('whoosh', 'Whoosh', 'Whoosh.wav', 1.2, 'Gefiltertes Rauschen, das von links nach rechts vorbeizieht', whoosh),
  def('swoosh', 'Swoosh', 'Swoosh.wav', 0.7, 'Kurzer, heller Luftzug', swoosh),
  def('klick', 'Klick', 'Klick.wav', 0.08, 'Trockener, kurzer Klick', klick),
  def('pop', 'Pop', 'Pop.wav', 0.2, 'Sinus mit schnellem Tonhöhenabfall', pop),
  def('impact', 'Impact', 'Impact.wav', 1.8, 'Tiefer Schlag: Sinus mit Tonhöhenabfall und Rauschstoß', impact),
  def('riser', 'Riser', 'Riser.wav', 2, 'Anschwellendes Rauschen mit steigendem Ton, 2 s', riser),
  def('ding', 'Ding', 'Ding.wav', 1.5, 'Heller Ton mit Obertönen und langem Ausklang', ding),
  def('raumton', 'Raumton', 'Raumton.wav', 10, 'Sehr leises rosa Rauschen, 10 s (Hintergrund)', raumton, ROOM_PEAK),
];

/** 16-Bit-PCM-WAV (Stereo, `SFX_RATE`) aus zwei Kanälen mit Werten −1 … 1. */
export function encodeWav16(s: Stereo, rate = SFX_RATE): Uint8Array {
  const n = s.left.length;
  const bytes = new Uint8Array(44 + n * 4);
  const v = new DataView(bytes.buffer);
  const tag = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  v.setUint32(4, 36 + n * 4, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 2, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, n * 4, true);
  const q = (x: number) => Math.round(Math.min(1, Math.max(-1, x)) * 32767);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, q(s.left[i]), true);
    v.setInt16(46 + i * 4, q(s.right[i]), true);
  }
  return bytes;
}

export const sfxById = (id: string): SfxDef | undefined => SFX.find((x) => x.id === id);
