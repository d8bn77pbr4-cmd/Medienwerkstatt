import { getBackend } from '../../backend';
import { buildPeaks, type PeakLevel } from '../../domain/ton/pcm';
import { parseWav, seconds, type Pcm } from '../../domain/ton/wav';
import type { PlaybackEngine } from '../werkstatt/playback';

type AudioCtxCtor = typeof AudioContext;
const Ctor = (): AudioCtxCtor | undefined => (typeof window === 'undefined' ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtxCtor }).webkitAudioContext));

/** `decodeAudioData` in beiden Formen: Safari 15 kennt nur die Rückruf-Form (kein Promise). */
export function decodeAudio(ctx: BaseAudioContext, bytes: Uint8Array): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const p = ctx.decodeAudioData(copy, resolve, reject) as Promise<AudioBuffer> | undefined;
    if (p && typeof p.catch === 'function') p.catch(reject);
  });
}

/** WAV-Bytes → PCM. Eigener Leser zuerst (exakte Abtastrate und Werte); sonst `decodeAudioData` (andere Formate, z. B. wenn ffmpeg etwas Besonderes liefert). */
export async function bytesToPcm(bytes: Uint8Array): Promise<Pcm> {
  const own = parseWav(bytes);
  if (own) return own;
  const C = Ctor();
  if (!C) throw new Error('Die Datei ist kein lesbares WAV.');
  const ctx = new C();
  try {
    const buf = await decodeAudio(ctx, bytes);
    return { sampleRate: buf.sampleRate, channels: Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).slice()) };
  } finally {
    void ctx.close?.();
  }
}

/** Liest eine WAV im Projekt (über die Medien-URL; nie aus dem Browser-Cache, Zwischendateien werden überschrieben). */
export async function readPcm(dir: string, rel: string): Promise<Pcm> {
  const res = await fetch(getBackend().mediaUrl(`${dir}/${rel}`), { cache: 'no-store' });
  if (!res.ok) throw new Error('Die Audiodatei ließ sich nicht lesen.');
  return bytesToPcm(new Uint8Array(await res.arrayBuffer()));
}

/** Geladene aktuelle WAV mit Spitzen-Pyramide (einmal je Datei berechnet). */
export type Loaded = { key: string; pcm: Pcm; peaks: PeakLevel[]; duration: number };
let cache: Loaded | null = null;

export const loaded = (): Loaded | null => cache;
export function setLoaded(key: string, pcm: Pcm): Loaded {
  cache = { key, pcm, peaks: buildPeaks(pcm), duration: seconds(pcm) };
  return cache;
}
export async function ensureLoaded(dir: string, rel: string): Promise<Loaded> {
  const key = `${dir}/${rel}`;
  if (cache?.key === key) return cache;
  return setLoaded(key, await readPcm(dir, rel));
}
export const clearLoaded = (): void => {
  cache = null;
};

/**
 * Wiedergabe mit Web Audio: spielt einen Bereich einer PCM, meldet die Position. `analyser` und `isPlaying` genügen dem LevelMeter
 * (gleiche Pegelanzeige wie im Schnitt).
 */
export class TonPlayer implements Pick<PlaybackEngine, 'analyser' | 'isPlaying'> {
  private ctx: AudioContext | null = null;
  private node: AnalyserNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  private t0 = 0;
  private from = 0;
  private to = 0;
  private playing = false;
  private onEnd: (() => void) | null = null;
  private bufFor: { pcm: Pcm; buf: AudioBuffer } | null = null;

  get analyser(): AnalyserNode | null {
    return this.node;
  }
  get isPlaying(): boolean {
    return this.playing;
  }
  /** Abspielposition in Sekunden (der Pcm). */
  position(): number {
    if (!this.playing || !this.ctx) return this.from;
    return Math.min(this.to, this.from + (this.ctx.currentTime - this.t0));
  }
  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const C = Ctor();
    if (!C) return null;
    this.ctx = new C();
    this.node = this.ctx.createAnalyser();
    this.node.fftSize = 2048;
    this.node.connect(this.ctx.destination);
    return this.ctx;
  }
  /** Startet `[from, to)`; `onEnd` kommt, wenn der Bereich zu Ende gespielt ist (nicht bei `stop`). */
  play(pcm: Pcm, from: number, to: number, onEnd: () => void): boolean {
    this.stop();
    const ctx = this.ensure();
    if (!ctx || !this.node || to <= from) return false;
    void ctx.resume?.();
    if (this.bufFor?.pcm !== pcm) {
      const buf = ctx.createBuffer(pcm.channels.length, pcm.channels[0].length, pcm.sampleRate);
      pcm.channels.forEach((c, i) => buf.getChannelData(i).set(c));
      this.bufFor = { pcm, buf };
    }
    const src = ctx.createBufferSource();
    src.buffer = this.bufFor.buf;
    src.connect(this.node);
    this.src = src;
    this.from = from;
    this.to = to;
    this.t0 = ctx.currentTime;
    this.playing = true;
    this.onEnd = onEnd;
    src.onended = () => {
      if (this.src !== src) return;
      this.finish(true);
    };
    src.start(0, from, to - from);
    return true;
  }
  private finish(natural: boolean) {
    const cb = this.onEnd;
    const pos = natural ? this.to : this.position();
    this.playing = false;
    this.src = null;
    this.onEnd = null;
    this.from = pos;
    if (natural) cb?.();
  }
  /** Hält an; gibt die Position zurück. */
  stop(): number {
    const src = this.src;
    const pos = this.position();
    if (src) {
      this.src = null;
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* schon beendet */
      }
    }
    this.playing = false;
    this.onEnd = null;
    this.from = pos;
    return pos;
  }
}

export const player = new TonPlayer();
