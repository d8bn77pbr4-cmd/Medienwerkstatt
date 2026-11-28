/**
 * Eigene 3D-LUTs im `.cube`-Format (Adobe/Resolve): Einlesen und Prüfen. Fehler sind deutsche Sätze für die Oberfläche.
 * Erlaubt sind `TITLE`, `LUT_3D_SIZE` (2 … 65), `DOMAIN_MIN`/`DOMAIN_MAX`, Kommentare (`#`) und genau N³ Zeilen mit drei Zahlen
 * (R läuft am schnellsten). 1D-LUTs werden abgelehnt.
 */
export type Cube = {
  size: number;
  title: string;
  domMin: [number, number, number];
  domMax: [number, number, number];
  /** N³ × 3 Werte, R läuft am schnellsten, so wie in der Datei. */
  data: Float32Array;
};

export class CubeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CubeError';
  }
}

export const CUBE_MIN_SIZE = 2;
export const CUBE_MAX_SIZE = 65;
/** Werte außerhalb dieses Bereichs gelten als kaputt (echte LUTs liegen bei 0 … 1, HDR-LUTs etwas darüber). */
export const CUBE_VALUE_RANGE = { min: -0.5, max: 4 } as const;
/** Größte Datei, die gelesen wird (65³ Zeilen ≈ 8 MB). */
export const CUBE_MAX_BYTES = 32 * 1024 * 1024;

const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const quote = (s: string): string => `„${s.length > 40 ? `${s.slice(0, 40)}…` : s}“`;
const triple = (parts: string[]): [number, number, number] | null =>
  parts.length === 3 && parts.every((p) => NUM.test(p)) ? [Number(parts[0]), Number(parts[1]), Number(parts[2])] : null;

export function parseCube(text: string): Cube {
  if (text.length > CUBE_MAX_BYTES) throw new CubeError('Die Datei ist zu groß für eine LUT (höchstens 32 MB).');
  if (text.includes('\0')) throw new CubeError('Das ist keine Textdatei im .cube-Format.');
  const lines = text.replace(new RegExp('^\\uFEFF'), '').split(/\r\n|\r|\n/);
  let size = 0;
  let title = '';
  let domMin: [number, number, number] = [0, 0, 0];
  let domMax: [number, number, number] = [1, 1, 1];
  let data: Float32Array | null = null;
  let rows = 0;
  for (let i = 0; i < lines.length; i++) {
    const no = i + 1;
    const line = lines[i].trim();
    if (line === '' || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0];
    if (/^[A-Za-z_]/.test(key)) {
      const rest = parts.slice(1);
      if (key === 'TITLE') {
        title = line.slice(5).trim().replace(/^"|"$/g, '');
      } else if (key === 'LUT_1D_SIZE') {
        throw new CubeError('1D-LUTs (LUT_1D_SIZE) werden nicht unterstützt. Bitte wähle eine 3D-LUT.');
      } else if (key === 'LUT_3D_SIZE') {
        const v = rest.length === 1 && /^\d+$/.test(rest[0]) ? Number(rest[0]) : NaN;
        if (!Number.isFinite(v)) throw new CubeError(`Zeile ${no}: LUT_3D_SIZE braucht eine ganze Zahl (gefunden: ${quote(rest.join(' '))}).`);
        if (v < CUBE_MIN_SIZE || v > CUBE_MAX_SIZE) throw new CubeError(`LUT_3D_SIZE muss zwischen ${CUBE_MIN_SIZE} und ${CUBE_MAX_SIZE} liegen (hier: ${v}).`);
        if (size) throw new CubeError(`Zeile ${no}: LUT_3D_SIZE kommt doppelt vor.`);
        size = v;
        data = new Float32Array(v * v * v * 3);
      } else if (key === 'DOMAIN_MIN' || key === 'DOMAIN_MAX') {
        const t = triple(rest);
        if (!t) throw new CubeError(`Zeile ${no}: ${key} braucht drei Zahlen (gefunden: ${quote(rest.join(' '))}).`);
        if (key === 'DOMAIN_MIN') domMin = t;
        else domMax = t;
      } else if (/^LUT_(?:1D|3D)_INPUT_RANGE$/.test(key)) {
        const lo = rest.length === 2 && rest.every((p) => NUM.test(p)) ? [Number(rest[0]), Number(rest[1])] : null;
        if (!lo) throw new CubeError(`Zeile ${no}: ${key} braucht zwei Zahlen.`);
        domMin = [lo[0], lo[0], lo[0]];
        domMax = [lo[1], lo[1], lo[1]];
      } else {
        throw new CubeError(`Zeile ${no}: unbekannte Angabe ${quote(key)}.`);
      }
      continue;
    }
    if (!data) throw new CubeError(`Zeile ${no}: Zahlen vor LUT_3D_SIZE – die Angabe der Größe muss am Anfang stehen.`);
    const t = triple(parts);
    if (!t) throw new CubeError(`Zeile ${no}: erwartet drei Zahlen, gefunden: ${quote(line)}.`);
    if (rows >= size ** 3) throw new CubeError(`Die Tabelle hat mehr als die erwarteten ${size ** 3} Zeilen (${size}³).`);
    for (let c = 0; c < 3; c++) {
      if (t[c] < CUBE_VALUE_RANGE.min || t[c] > CUBE_VALUE_RANGE.max) {
        throw new CubeError(`Zeile ${no}: Der Wert ${t[c]} liegt außerhalb des gültigen Bereichs (${CUBE_VALUE_RANGE.min} bis ${CUBE_VALUE_RANGE.max}).`);
      }
      data[rows * 3 + c] = t[c];
    }
    rows++;
  }
  if (!size || !data) throw new CubeError('In der Datei fehlt LUT_3D_SIZE – das ist keine 3D-LUT im .cube-Format.');
  for (let c = 0; c < 3; c++) {
    if (!(domMax[c] > domMin[c])) throw new CubeError('DOMAIN_MAX muss in jedem Kanal größer als DOMAIN_MIN sein.');
  }
  if (rows !== size ** 3) throw new CubeError(`Die Tabelle hat ${rows} statt ${size ** 3} Zeilen (${size}³).`);
  return { size, title, domMin, domMax, data };
}

/** Die LUT als RGBA8 (R am schnellsten, Alpha 255) für die 3D-Textur der Vorschau; Werte auf 0 … 1 geklemmt. */
export function cubeToRgba8(c: Cube): Uint8Array {
  const n = c.size ** 3;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(Math.min(1, Math.max(0, c.data[i * 3 + k])) * 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Ein Pixel durch die LUT (trilinear, wie ffmpeg `lut3d`/die Vorschau): Referenz für Tests. */
export function applyCube(c: Cube, rgb: [number, number, number]): [number, number, number] {
  const n = c.size;
  const pos = rgb.map((v, k) => Math.min(1, Math.max(0, (v - c.domMin[k]) / (c.domMax[k] - c.domMin[k]))) * (n - 1));
  const lo = pos.map((p) => Math.min(n - 2, Math.floor(p)));
  const f = pos.map((p, k) => p - lo[k]);
  const at = (r: number, g: number, b: number, k: number) => c.data[((b * n + g) * n + r) * 3 + k];
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    let sum = 0;
    for (let dr = 0; dr < 2; dr++) {
      for (let dg = 0; dg < 2; dg++) {
        for (let db = 0; db < 2; db++) {
          const w = (dr ? f[0] : 1 - f[0]) * (dg ? f[1] : 1 - f[1]) * (db ? f[2] : 1 - f[2]);
          sum += w * at(lo[0] + dr, lo[1] + dg, lo[2] + db, k);
        }
      }
    }
    out[k] = sum;
  }
  return out;
}

/** Name für die Anzeige und den Dateinamen in `LUTs/`: ohne Pfad, Endung und Sonderzeichen. */
export function lutDisplayName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base.replace(/\.cube$/i, '').trim() || 'LUT';
}

/** Dateiname in `LUTs/`: Buchstaben, Ziffern, Leerzeichen, `-`, `_`, `.`, `(`, `)`; alles andere wird zu `_`. */
export function safeLutFile(name: string): string {
  const stem = lutDisplayName(name).replace(/[^\p{L}\p{N} _.()-]/gu, '_').replace(/^\.+/, '_').slice(0, 80).trim() || 'LUT';
  return `${stem}.cube`;
}

/** Relativer Pfad einer Projekt-LUT: genau `LUTs/<Name>.cube`, ohne `..`, ohne Steuerzeichen und ohne Filter-Sonderzeichen außer den erlaubten. */
export function isProjectLutPath(p: string): boolean {
  return /^LUTs\/[\p{L}\p{N} _.()-]{1,84}\.cube$/u.test(p) && !p.includes('..');
}
