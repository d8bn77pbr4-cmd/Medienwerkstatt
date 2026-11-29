import { describe, expect, it } from 'vitest';
import { FIELD_IDS } from '../../src/domain/assignments/fields';
import { fieldAtPointer, polar, sectorPath, SEGMENT_DEG, SPIN_MS, targetRotation } from '../../src/features/chefbuero/wheelGeometry';

describe('Rad-Geometrie', () => {
  it('16 Segmente zu je 22,5 Grad, Dauer der Drehung 3–5 s', () => {
    expect(SEGMENT_DEG).toBe(22.5);
    expect(SPIN_MS).toBeGreaterThanOrEqual(3000);
    expect(SPIN_MS).toBeLessThanOrEqual(5000);
  });
  it('das Rad landet für jedes Feld und viele Slots unter dem Zeiger auf dem richtigen Segment', () => {
    for (const field of FIELD_IDS) {
      for (let k = 0; k < 40; k++) {
        const r = targetRotation(k * 123.4, field, `2026-11-${k}`);
        expect(fieldAtPointer(r), `${field} ${k}`).toBe(field);
      }
    }
  });
  it('dreht immer mindestens fünf volle Runden vorwärts und liegt nicht an der Segmentkante', () => {
    for (const field of FIELD_IDS) {
      const from = 1000;
      const r = targetRotation(from, field, '2026-12-03');
      expect(r - from).toBeGreaterThanOrEqual(5 * 360);
      expect(r - from).toBeLessThan(6 * 360 + 1);
      const inSeg = (((-r % 360) + 360) % 360) % SEGMENT_DEG;
      expect(inSeg).toBeGreaterThan(SEGMENT_DEG * 0.15);
      expect(inSeg).toBeLessThan(SEGMENT_DEG * 0.85);
    }
  });
  it('deterministisch: gleicher Slot, gleiche Lage; anderer Slot, andere Lage im Segment', () => {
    expect(targetRotation(0, 'sport', '2026-12-03')).toBe(targetRotation(0, 'sport', '2026-12-03'));
    expect(targetRotation(0, 'sport', '2026-12-03')).not.toBe(targetRotation(0, 'sport', '2026-12-07'));
    expect(() => targetRotation(0, 'x' as never, 'a')).toThrow();
  });
  it('polar: 0° oben, 90° rechts; Sektorpfad ist geschlossen', () => {
    expect(polar(100, 100, 50, 0)).toMatchObject({ x: 100, y: 50 });
    const r = polar(100, 100, 50, 90);
    expect(Math.round(r.x)).toBe(150);
    expect(Math.round(r.y)).toBe(100);
    expect(sectorPath(100, 100, 10, 50, 0, 22.5)).toMatch(/^M .* Z$/);
  });
});
