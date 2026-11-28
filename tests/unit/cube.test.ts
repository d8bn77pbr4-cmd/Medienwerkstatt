import { describe, expect, it } from 'vitest';
import { applyColor } from '../../src/domain/render/color';
import { CubeError, applyCube, cubeToRgba8, isProjectLutPath, parseCube, safeLutFile } from '../../src/domain/render/cube';
import { buildCubeLut } from '../../src/domain/render/lut';

const identity = (n: number, head = ''): string => {
  const rows: string[] = [];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) rows.push(`${r / (n - 1)} ${g / (n - 1)} ${b / (n - 1)}`);
  return `${head}LUT_3D_SIZE ${n}\n${rows.join('\n')}\n`;
};
const fails = (text: string, re: RegExp) => {
  try {
    parseCube(text);
  } catch (e) {
    expect(e).toBeInstanceOf(CubeError);
    expect((e as Error).message).toMatch(re);
    return;
  }
  throw new Error('kein Fehler');
};

describe('parseCube', () => {
  it('liest eine Identitäts-LUT mit Titel, Kommentaren und Domäne', () => {
    const c = parseCube(`# von Hand\nTITLE "Mein Look"\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n\n${identity(3)}`);
    expect(c.size).toBe(3);
    expect(c.title).toBe('Mein Look');
    expect(c.data).toHaveLength(81);
    expect(Array.from(c.data.slice(3, 6))).toEqual([0.5, 0, 0]);
    for (const rgb of [[0.2, 0.7, 0.4], [0, 0, 1], [1, 1, 1]] as [number, number, number][]) {
      applyCube(c, rgb).forEach((v, k) => expect(v).toBeCloseTo(rgb[k], 9));
    }
  });
  it('liest Windows-Zeilenenden und Byte-Order-Mark', () => {
    expect(parseCube(`${String.fromCharCode(0xfeff)}${identity(2)}`.replace(/\n/g, '\r\n')).size).toBe(2);
  });
  it('liest unsere eigenen Exporte (33³) und gibt die Farbkorrektur wieder', () => {
    const p = { exposure: 0.3, contrast: 10, highlights: 0, shadows: 0, temperature: 20, tint: 0, saturation: -10 };
    const c = parseCube(buildCubeLut(p));
    expect(c.size).toBe(33);
    const got = applyCube(c, [0.4, 0.5, 0.6]);
    applyColor(p, [0.4, 0.5, 0.6]).forEach((v, k) => expect(got[k]).toBeCloseTo(v, 2));
  });
  it('Domäne ≠ 0…1: Eingang wird darauf abgebildet', () => {
    const c = parseCube(`DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n${identity(2)}`);
    // Die Tabelle ist die Identität auf 0…1; Eingang 1 liegt in der Mitte der Domäne.
    expect(applyCube(c, [1, 1, 1])).toEqual([0.5, 0.5, 0.5]);
  });
  it('RGBA8 für die Textur', () => {
    const a = cubeToRgba8(parseCube(identity(2)));
    expect(a).toHaveLength(32);
    expect(Array.from(a.slice(4, 8))).toEqual([255, 0, 0, 255]);
  });
  it('klare deutsche Fehler', () => {
    fails('', /fehlt LUT_3D_SIZE/);
    fails('LUT_1D_SIZE 16\n0 0 0\n', /1D-LUTs/);
    fails('LUT_3D_SIZE 1\n', /zwischen 2 und 65 liegen \(hier: 1\)/);
    fails('LUT_3D_SIZE 66\n', /zwischen 2 und 65 liegen \(hier: 66\)/);
    fails('LUT_3D_SIZE abc\n', /ganze Zahl/);
    fails('0 0 0\nLUT_3D_SIZE 2\n', /vor LUT_3D_SIZE/);
    fails(`DOMAIN_MIN 0 0\n${identity(2)}`, /DOMAIN_MIN braucht drei Zahlen/);
    fails(`DOMAIN_MIN 1 1 1\nDOMAIN_MAX 1 1 1\n${identity(2)}`, /DOMAIN_MAX muss/);
    fails(identity(2).split('\n').slice(0, 5).join('\n'), /hat 4 statt 8 Zeilen/);
    fails(`${identity(2)}0 0 0\n`, /mehr als die erwarteten 8 Zeilen/);
    fails(identity(2).replace('1 0 0', '1 0'), /Zeile 3: erwartet drei Zahlen/);
    fails(identity(2).replace('1 0 0', '1 x 0'), /Zeile 3: erwartet drei Zahlen, gefunden: „1 x 0“/);
    fails(identity(2).replace('1 0 0', '9 0 0'), /Zeile 3: Der Wert 9 liegt außerhalb/);
    fails(`FOO 1\n${identity(2)}`, /unbekannte Angabe „FOO“/);
    fails(`LUT_3D_SIZE 2\n${identity(2)}`, /doppelt/);
    fails('bin\0är', /keine Textdatei/);
  });
  it('Größen 2 und 65 sind erlaubt', () => {
    expect(parseCube(identity(2)).size).toBe(2);
    expect(parseCube(identity(65)).size).toBe(65);
  });
});

describe('Pfade', () => {
  it('Dateiname in LUTs/ ist sicher', () => {
    expect(safeLutFile('/Users/x/Downloads/Mein Look (v2).cube')).toBe('Mein Look (v2).cube');
    expect(safeLutFile('../../etc/pass:wd;[x].CUBE')).toBe('pass_wd__x_.cube');
    expect(safeLutFile('.cube')).toBe('LUT.cube');
    expect(isProjectLutPath(safeLutFile("a'b,c;[d].cube").replace(/^/, 'LUTs/'))).toBe(true);
  });
  it('nur LUTs/<Name>.cube zählt als Projekt-LUT', () => {
    expect(isProjectLutPath('LUTs/Warm.cube')).toBe(true);
    for (const bad of ['../LUTs/a.cube', 'LUTs/../a.cube', '/abs/a.cube', 'LUTs/a.txt', 'LUTs/a/b.cube', 'Medien/a.cube', "LUTs/a'b.cube", 'LUTs/a:b.cube', 'LUTs/a,b.cube', '']) {
      expect(isProjectLutPath(bad), bad).toBe(false);
    }
  });
});
