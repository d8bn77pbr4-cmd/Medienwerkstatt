import { describe, expect, it } from 'vitest';
import { ROOM_PEAK, SFX, SFX_PEAK, SFX_RATE, encodeWav16 } from '../../src/domain/render/sfx';

/** FNV-1a über die Bytes. */
function fnv(b: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const x of b) {
    h ^= x;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
const db = (x: number) => 20 * Math.log10(x);

describe('Soundeffekte (berechnet)', () => {
  const rendered = SFX.map((d) => ({ d, s: d.render() }));
  it('acht Effekte, eindeutige Namen und Dateien', () => {
    expect(SFX.map((d) => d.name)).toEqual(['Whoosh', 'Swoosh', 'Klick', 'Pop', 'Impact', 'Riser', 'Ding', 'Raumton']);
    expect(new Set(SFX.map((d) => d.file)).size).toBe(8);
  });
  for (const { d, s } of rendered) {
    it(`${d.name}: Länge, Spitze, keine NaN, Stereo`, () => {
      expect(s.left.length).toBe(Math.round(d.seconds * SFX_RATE));
      expect(s.right.length).toBe(s.left.length);
      let max = 0;
      let energy = 0;
      for (const ch of [s.left, s.right]) {
        for (const v of ch) {
          expect(Number.isFinite(v)).toBe(true);
          max = Math.max(max, Math.abs(v));
          energy += v * v;
        }
      }
      expect(max).toBeLessThanOrEqual(d.peak + 1e-6);
      expect(max).toBeGreaterThan(d.peak * 0.98);
      expect(energy).toBeGreaterThan(0);
      // Beginnt und endet bei Null (kein Knacken).
      expect(Math.abs(s.left[0])).toBe(0);
      expect(Math.abs(s.left[s.left.length - 1])).toBeLessThan(1e-3);
    });
    it(`${d.name}: Rendern ist deterministisch`, () => {
      expect(fnv(encodeWav16(d.render()))).toBe(fnv(encodeWav16(s)));
    });
  }
  it('Spitzen: Effekte bei höchstens −3 dBFS, der Raumton sehr leise', () => {
    for (const { d, s } of rendered) {
      let max = 0;
      for (const ch of [s.left, s.right]) for (const v of ch) max = Math.max(max, Math.abs(v));
      expect(db(max), d.name).toBeLessThanOrEqual(-3);
    }
    expect(db(SFX_PEAK)).toBeLessThan(-3);
    expect(db(ROOM_PEAK)).toBeLessThan(-30);
    // Auch als 16-Bit-Wert (WAV) bleibt die Spitze unter −3 dBFS.
    const wav = encodeWav16(rendered[0].s);
    const v = new DataView(wav.buffer);
    let peak = 0;
    for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(v.getInt16(i, true)));
    expect(db(peak / 32768)).toBeLessThan(-3);
  });
  it('Klänge sind verschieden (Hash je Effekt festgehalten)', () => {
    const hashes = Object.fromEntries(rendered.map(({ d, s }) => [d.id, fnv(encodeWav16(s))]));
    expect(new Set(Object.values(hashes)).size).toBe(8);
    expect(hashes).toMatchSnapshot();
  });
  it('WAV: Kopf, Größe, Abtastrate', () => {
    const s = rendered[2].s;
    const w = encodeWav16(s);
    const v = new DataView(w.buffer);
    expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...w.slice(8, 16))).toBe('WAVEfmt ');
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(s.left.length * 4);
    expect(w.length).toBe(44 + s.left.length * 4);
    expect(v.getUint32(4, true)).toBe(w.length - 8);
  });
});
