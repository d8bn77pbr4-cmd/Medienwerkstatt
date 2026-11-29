/** Effekte des Ton-Programms als ffmpeg-Filter. Alle Filter stehen in `src-tauri/ffmpeg-options.json` (Positivliste). */
export type EqBand = { freq: number; gain: number; q: number };
export type ReverbPreset = 'raum' | 'halle' | 'kirche';
export type LoudTarget = 'online' | 'broadcast';

export type EffectSpec =
  | { kind: 'eq'; lowCut: number | null; highCut: number | null; bands: [EqBand, EqBand, EqBand] }
  | { kind: 'compressor'; thresholdDb: number; ratio: number; attackMs: number; releaseMs: number; makeupDb: number }
  | { kind: 'denoise'; strength: number }
  | { kind: 'deesser'; intensity: number; frequency: number }
  | { kind: 'reverb'; preset: ReverbPreset }
  | { kind: 'loudness'; target: LoudTarget };

export type EffectKind = EffectSpec['kind'];
export const EFFECT_LABELS: Record<EffectKind, string> = {
  eq: 'Parametrischer EQ',
  compressor: 'Kompressor',
  denoise: 'Rauschminderung',
  deesser: 'DeEsser',
  reverb: 'Hall',
  loudness: 'Lautheit anpassen',
};
export const REVERB_LABELS: Record<ReverbPreset, string> = { raum: 'Raum', halle: 'Halle', kirche: 'Kirche' };
/** Zielwerte der Lautheit: −14 LUFS (Online) oder −23 LUFS (Rundfunk), True Peak jeweils höchstens −1 dBTP. */
export const LOUD_TARGETS: Record<LoudTarget, { lufs: number; label: string }> = {
  online: { lufs: -14, label: 'Online (−14 LUFS)' },
  broadcast: { lufs: -23, label: 'Rundfunk (−23 LUFS)' },
};
export const TRUE_PEAK_DB = -1;

export const defaultEffect = (kind: EffectKind): EffectSpec => {
  switch (kind) {
    case 'eq':
      return { kind, lowCut: 80, highCut: null, bands: [{ freq: 120, gain: 0, q: 1 }, { freq: 1000, gain: 0, q: 1 }, { freq: 6000, gain: 0, q: 1 }] };
    case 'compressor':
      return { kind, thresholdDb: -18, ratio: 3, attackMs: 20, releaseMs: 250, makeupDb: 3 };
    case 'denoise':
      return { kind, strength: 40 };
    case 'deesser':
      return { kind, intensity: 0.5, frequency: 0.5 };
    case 'reverb':
      return { kind, preset: 'raum' };
    case 'loudness':
      return { kind, target: 'online' };
  }
};

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
const num = (v: number) => String(Math.round(v * 1000) / 1000);
const lin = (db: number) => 10 ** (db / 20);

/** Hall-Voreinstellungen: `aecho=in_gain:out_gain:delays(ms):decays`. */
const ECHO: Record<ReverbPreset, string> = {
  raum: 'aecho=0.8:0.88:60:0.4',
  halle: 'aecho=0.8:0.9:200|400:0.4|0.3',
  kirche: 'aecho=0.8:0.9:500|900|1400:0.45|0.35|0.25',
};

/** Messwerte des ersten Durchgangs (aus der ebur128-Analyse). */
export type LoudMeasure = { integratedLufs: number; truePeakDbtp: number };

/**
 * Filterkette eines Effekts. `loudness` braucht die Messung des ersten Durchgangs: zweiter Durchgang von `loudnorm` im linearen Modus
 * (`measured_*`, `linear=true`). Die Bereichs- und Gate-Werte folgen der üblichen Beziehung (Gate ≈ I − 10 LU, LRA unter dem Ziel).
 */
export function effectFilter(spec: EffectSpec, measure?: LoudMeasure): string {
  switch (spec.kind) {
    case 'eq': {
      const parts: string[] = [];
      if (spec.lowCut !== null) parts.push(`highpass=f=${num(clamp(spec.lowCut, 20, 2000))}`);
      if (spec.highCut !== null) parts.push(`lowpass=f=${num(clamp(spec.highCut, 2000, 20000))}`);
      for (const b of spec.bands) if (Math.abs(b.gain) >= 0.05) parts.push(`equalizer=f=${num(clamp(b.freq, 20, 20000))}:t=q:w=${num(clamp(b.q, 0.1, 10))}:g=${num(clamp(b.gain, -24, 24))}`);
      return parts.length ? parts.join(',') : 'anull';
    }
    case 'compressor':
      return `acompressor=threshold=${num(clamp(lin(clamp(spec.thresholdDb, -60, 0)), 0.001, 1))}:ratio=${num(clamp(spec.ratio, 1, 20))}:attack=${num(clamp(spec.attackMs, 0.01, 2000))}:release=${num(clamp(spec.releaseMs, 0.01, 9000))}:makeup=${num(clamp(lin(clamp(spec.makeupDb, 0, 36)), 1, 64))}`;
    case 'denoise':
      return `afftdn=nr=${num(6 + clamp(spec.strength, 0, 100) * 0.2)}:nf=-50`;
    case 'deesser':
      return `deesser=i=${num(clamp(spec.intensity, 0, 1))}:m=0.5:f=${num(clamp(spec.frequency, 0, 1))}:s=o`;
    case 'reverb':
      return ECHO[spec.preset];
    case 'loudness': {
      if (!measure) throw new Error('Lautheit braucht die Messung des ersten Durchgangs.');
      const t = LOUD_TARGETS[spec.target].lufs;
      const i = clamp(measure.integratedLufs, -70, 5);
      return `loudnorm=I=${t}:TP=${TRUE_PEAK_DB}:LRA=11:measured_I=${num(i)}:measured_TP=${num(clamp(measure.truePeakDbtp, -99, 99))}:measured_LRA=7:measured_thresh=${num(i - 10)}:offset=0:linear=true`;
    }
  }
}

/** Ausgabe der Zwischenschritte: 32-Bit-Float-WAV in der Abtastrate des Dokuments (`loudnorm` rechnet sonst mit 192 kHz). */
export const WORK_CODEC = ['-c:a', 'pcm_f32le'] as const;

export type RangeSec = { start: number; end: number };

/** ffmpeg-Argumente: `input` durch `filter` nach `output` (optional nur der Bereich `range`). */
export function filterArgs(input: string, output: string, filter: string, sampleRate: number, range?: RangeSec): string[] {
  const cut = range ? ['-ss', num(range.start), '-t', num(Math.max(0.001, range.end - range.start))] : [];
  return ['-y', ...cut, '-i', input, '-vn', '-af', filter, '-ar', String(sampleRate), ...WORK_CODEC, output];
}

/** Bereich ohne Filter in eine WAV schreiben (Eingabe für Vorschau und Messung). */
export const rangeArgs = (input: string, output: string, sampleRate: number, range: RangeSec): string[] => filterArgs(input, output, 'anull', sampleRate, range);

/** Vorschau: höchstens 5 Sekunden ab dem Anfang der Auswahl (ohne Auswahl: ab dem Anfang). */
export const PREVIEW_SECONDS = 5;
export function previewRange(selection: RangeSec | undefined, total: number): RangeSec {
  const start = selection?.start ?? 0;
  return { start, end: Math.min(total, selection?.end ?? total, start + PREVIEW_SECONDS) };
}

/** Audio aus einer Datei (auch Video) als Arbeits-WAV ziehen. */
export const extractArgs = (input: string, output: string): string[] => ['-y', '-i', input, '-vn', '-map', '0:a:0', ...WORK_CODEC, output];

export type ExportFormat = 'wav24' | 'm4a';
export const EXPORT_LABELS: Record<ExportFormat, string> = { wav24: 'WAV (24 Bit)', m4a: 'AAC / M4A (256 kbit/s)' };
export const exportExt = (f: ExportFormat) => (f === 'wav24' ? 'wav' : 'm4a');
export const exportArgs = (input: string, output: string, f: ExportFormat): string[] =>
  f === 'wav24' ? ['-y', '-i', input, '-vn', '-c:a', 'pcm_s24le', output] : ['-y', '-i', input, '-vn', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', output];
