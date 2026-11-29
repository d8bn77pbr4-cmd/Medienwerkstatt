/** WAV lesen (PCM 8/16/24/32 Bit, Float 32/64, auch WAVE_FORMAT_EXTENSIBLE) und schreiben (Float 32 oder PCM 24 Bit). */
export type Pcm = { sampleRate: number; channels: Float32Array[] };

export const frames = (p: Pcm): number => p.channels[0]?.length ?? 0;
export const seconds = (p: Pcm): number => frames(p) / p.sampleRate;

const tag = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

/** `null`, wenn die Datei kein lesbares WAV ist. */
export function parseWav(bytes: Uint8Array): Pcm | null {
  if (bytes.length < 44) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tag(v, 0) !== 'RIFF' || tag(v, 8) !== 'WAVE') return null;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let o = 12;
  while (o + 8 <= bytes.length) {
    const id = tag(v, o);
    let size = v.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ' && size >= 16) {
      let format = v.getUint16(body, true);
      if (format === 0xfffe && size >= 26) format = v.getUint16(body + 24, true);
      fmt = { format, channels: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    } else if (id === 'data') {
      if (!fmt || fmt.channels < 1 || fmt.channels > 8 || fmt.rate < 1) return null;
      // Streaming-Dateien tragen 0 oder 0xFFFFFFFF: bis zum Dateiende lesen.
      if (size === 0 || body + size > bytes.length) size = bytes.length - body;
      const bytesPer = fmt.bits / 8;
      if (!Number.isInteger(bytesPer) || bytesPer < 1) return null;
      const n = Math.floor(size / (bytesPer * fmt.channels));
      const read = reader(v, fmt.format, fmt.bits);
      if (!read) return null;
      const channels = Array.from({ length: fmt.channels }, () => new Float32Array(n));
      for (let i = 0; i < n; i++) for (let c = 0; c < fmt.channels; c++) channels[c][i] = read(body + (i * fmt.channels + c) * bytesPer);
      return { sampleRate: fmt.rate, channels };
    }
    o = body + size + (size % 2);
  }
  return null;
}

function reader(v: DataView, format: number, bits: number): ((o: number) => number) | null {
  if (format === 3 && bits === 32) return (o) => v.getFloat32(o, true);
  if (format === 3 && bits === 64) return (o) => v.getFloat64(o, true);
  if (format !== 1) return null;
  if (bits === 8) return (o) => (v.getUint8(o) - 128) / 128;
  if (bits === 16) return (o) => v.getInt16(o, true) / 32768;
  if (bits === 24) return (o) => ((v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getInt8(o + 2) << 16)) / 8388608);
  if (bits === 32) return (o) => v.getInt32(o, true) / 2147483648;
  return null;
}

/** WAV-Bytes: `float32` (Arbeitsformat der Schritte) oder `pcm24`. Werte außerhalb ±1 werden bei PCM begrenzt. */
export function encodeWav(p: Pcm, format: 'float32' | 'pcm24' = 'float32'): Uint8Array {
  const ch = p.channels.length;
  const n = frames(p);
  const bytesPer = format === 'float32' ? 4 : 3;
  const dataSize = n * ch * bytesPer;
  const out = new Uint8Array(44 + dataSize);
  const v = new DataView(out.buffer);
  const put = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  put(0, 'RIFF');
  v.setUint32(4, 36 + dataSize, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, format === 'float32' ? 3 : 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, p.sampleRate, true);
  v.setUint32(28, p.sampleRate * ch * bytesPer, true);
  v.setUint16(32, ch * bytesPer, true);
  v.setUint16(34, bytesPer * 8, true);
  put(36, 'data');
  v.setUint32(40, dataSize, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = p.channels[c][i];
      if (format === 'float32') v.setFloat32(o, s, true);
      else {
        const q = Math.round(Math.max(-1, Math.min(1, s)) * 8388607);
        v.setUint8(o, q & 0xff);
        v.setUint8(o + 1, (q >> 8) & 0xff);
        v.setUint8(o + 2, (q >> 16) & 0xff);
      }
      o += bytesPer;
    }
  }
  return out;
}
