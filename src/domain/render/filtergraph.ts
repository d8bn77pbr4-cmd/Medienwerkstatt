import type { Clip, MediaItem, Sequence } from '../timeline/types';
import { hasColorAnimation, hasGeometry, isAnimated, staticValue, toFfmpegExpr, type ExprTime } from '../timeline/keyframes';
import { NO_OVERHANG as NO_EXT, transitionOverhangs, type Overhang } from '../timeline/transitions';
import { isDipStyle, isMaskStyle, isPushStyle, maskFfExpr, pushDir, transitionWindows, type MaskStyle, type Win } from '../timeline/transitionStyles';
import type { ExportPreset } from './presets';

export type ExportAssets = {
  /** Pfad der `.cube`-Datei je Clip (nur Clips mit Farbkorrektur; fehlt der Eintrag, bleibt der Clip unverändert). */
  lutPathByClipId: Record<string, string>;
  /** Titel-PNG je Titel-Clip, in Ausgabegröße (`exportSize`) gerendert, mit Transparenz. */
  titlePngByClipId: Record<string, string>;
  /** Eigene LUT je Clip (absoluter Pfad der `.cube`-Datei im Projektordner), angewendet nach der Farbkorrektur. */
  customLutPathByClipId?: Record<string, string>;
};

export type ExportOpts = {
  h264Encoder: 'h264_videotoolbox' | 'libx264';
  /** Sicherheits-Limiter (≈ −2 dBFS Spitze) als letzter Tonfilter. Keine Lautheits-Normalisierung. */
  limiter?: boolean;
};

/**
 * Spitzenbegrenzer bei 0,79 (≈ −2,0 dBFS): lässt Platz für Zwischenwert-Spitzen nach dem AAC-Kodieren, damit
 * −1 dBTP hält. `level=false` – keine Pegel-Automatik (sonst würde er auf 0 dB hochziehen); `latency=true` gleicht
 * die Vorausschau (attack) aus, Bild und Ton bleiben synchron.
 */
export const SAFETY_LIMITER = 'alimiter=limit=0.79:level=false:latency=true';

const AUDIO_RATE = 48000;
/** Tonemapping HDR (PQ/HLG, BT.2020) → SDR BT.709. */
const HDR_TO_SDR =
  'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

/** Zahl für ffmpeg: höchstens 6 Nachkommastellen, ohne Exponent und ohne `-0`. */
const num = (x: number): string => String(Math.round(x * 1e6) / 1e6);

/**
 * Maskiert einen Dateipfad für den Wert einer Filteroption innerhalb von `-filter_complex`
 * (zweistufig, siehe ffmpeg „Notes on filtergraph escaping“): erst die Option (`\`, `'`, `:`),
 * dann den Filtergraphen (`\`, `'`, `,`, `;`, `[`, `]`). Umlaute und Leerzeichen bleiben unverändert.
 * Pfade als eigene `-i`-Argumente brauchen keine Maskierung.
 */
export function escapeFilterPath(p: string): string {
  return p.replace(/[\\':]/g, '\\$&').replace(/[\\',;[\]]/g, '\\$&');
}

/** Ausgabegröße: Größe des Presets, sonst die der Sequenz. */
export function exportSize(seq: Sequence, preset: ExportPreset): { width: number; height: number } {
  return preset.size ?? { width: seq.width, height: seq.height };
}

/** Exportbereich in Bildern: In/Out der Sequenz, sonst die ganze Sequenz (leerer/umgekehrter Bereich = ganz). */
export function exportRange(seq: Sequence): { inF: number; outF: number; ranged: boolean } {
  const seqEnd = Math.max(0, ...seq.clips.map((c) => c.start + c.duration));
  const inF = Math.max(0, seq.inPoint ?? 0);
  const outF = seq.outPoint ?? seqEnd;
  if (outF <= inF) return { inF: 0, outF: seqEnd, ranged: false };
  return { inF, outF, ranged: seq.inPoint !== null || seq.outPoint !== null };
}

type Graph = { inputs: string[][]; chains: string[] };

/** Stufe der Hald-CLUT für animierte Farbe (36 Stützstellen je Achse, 216×216 Pixel je Bild). */
export const ANIM_CLUT_LEVEL = 6;

/** Ausdruck in eine Filteroption setzen: Kommas und Strichpunkte sind in '…' geschützt (Ausdrücke enthalten keine '). */
const q = (expr: string): string => `'${expr}'`;

/**
 * Hald-CLUT je Bild für animierte Belichtung, Kontrast und Sättigung (`applyAnimColor`): `haldclutsrc` liefert die
 * Identität im Takt der Sequenz, `geq` rechnet auf ihren 216×216 Pixeln dieselben Formeln wie die Vorschau (RGB,
 * Rec.709-Luma, zuletzt geklemmt). Die Werte je Bild stehen am Zeilenanfang in Registern (st/ld), damit die
 * Keyframe-Kette nicht je Pixel läuft. `eq` wäre schneller, rechnet aber in YUV mit Festkomma und weicht sichtbar ab.
 */
function animColorClut(c: Clip, fps: number, fromSec: number, toSec: number): string {
  const time: ExprTime = { tVar: 'T', start: c.start, snap: true };
  const kf = (p: 'exposure' | 'contrast' | 'saturation', unit: number) =>
    isAnimated(c, p) ? toFfmpegExpr(c.keyframes![p], fps, 0, unit, time) : '0';
  const gain = isAnimated(c, 'exposure') ? `pow(2,${kf('exposure', 1)})` : '1';
  const k = isAnimated(c, 'contrast') ? `1+${kf('contrast', 0.01)}` : '1';
  const sat = isAnimated(c, 'saturation') ? `1+${kf('saturation', 0.01)}` : '1';
  const pre = `if(eq(X,0),st(1,${gain})+st(2,${k})+st(3,${sat}),0)`;
  const ch = (f: string, reg: number) => `st(${reg},(${f}(X,Y)/255*ld(1)-0.5)*ld(2)+0.5)`;
  const common = `${pre};${ch('r', 4)};${ch('g', 5)};${ch('b', 6)};st(7,0.2126*ld(4)+0.7152*ld(5)+0.0722*ld(6))`;
  const out = (reg: number) => q(`${common};clip(255*(ld(7)+(ld(${reg})-ld(7))*ld(3))+0.5,0,255)`);
  return (
    `haldclutsrc=level=${ANIM_CLUT_LEVEL}:rate=${num(fps)},trim=start=${num(Math.max(0, fromSec))}:end=${num(toSec)},format=gbrp,` +
    `geq=r=${out(4)}:g=${out(5)}:b=${out(6)}`
  );
}

/** Kantenlänge der Fläche für `rotate`: deckt die ganze Ausgabe um die (versetzte) Bildmitte ab, gerade. */
function rotateSize(c: Clip, W: number, H: number, kx: number, ky: number): number {
  const maxAbs = (p: 'posX' | 'posY') => Math.max(Math.abs(staticValue(c, p)), ...(c.keyframes?.[p] ?? []).map((x) => Math.abs(x.v)));
  const r = Math.hypot(W, H) / 2 + Math.hypot(maxAbs('posX') * kx, maxAbs('posY') * ky);
  return 2 * Math.ceil(r) + 2;
}

/** Fügt einen Eingang hinzu und gibt seinen Index zurück. */
const addInput = (g: Graph, args: string[]): number => g.inputs.push(args) - 1;

function videoClips(seq: Sequence, media: Map<string, MediaItem>): { clip: Clip; media: MediaItem }[] {
  const out: { clip: Clip; media: MediaItem }[] = [];
  for (const t of seq.tracks.filter((x) => x.kind === 'video' && !x.muted)) {
    for (const c of seq.clips.filter((x) => x.trackId === t.id && x.kind === 'media').sort((a, b) => a.start - b.start)) {
      const m = c.mediaId ? media.get(c.mediaId) : undefined;
      if (m && m.kind !== 'audio') out.push({ clip: c, media: m });
    }
  }
  return out;
}

function encodingArgs(preset: ExportPreset, opts: ExportOpts): string[] {
  const v: string[] =
    preset.video.codec === 'h264'
      ? ['-c:v', opts.h264Encoder, '-b:v', `${preset.video.bitrateMbps ?? 16}M`, '-pix_fmt', 'yuv420p',
         ...(opts.h264Encoder === 'h264_videotoolbox' ? ['-allow_sw', '1'] : ['-preset', 'medium'])]
      : ['-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le'];
  const a: string[] =
    preset.audio.codec === 'aac'
      ? ['-c:a', 'aac', '-b:a', '320k', '-ar', String(preset.audio.rateHz), '-ac', '2']
      : ['-c:a', 'pcm_s24le', '-ar', String(preset.audio.rateHz), '-ac', '2'];
  return [...v, ...a, ...(preset.container === 'mp4' ? ['-movflags', '+faststart'] : [])];
}

/**
 * Baut die ffmpeg-Argumente (ohne Programmname, ohne die vom Rust-Läufer vorangestellten
 * Optionen) für den Export einer Sequenz. Der Ausgabepfad steht zuletzt.
 *
 * Bild: schwarze Grundfläche, darauf per `overlay` erst V1, dann V2, zuletzt die Titel (je Clip ein
 * Eingang mit Eingangs-Suche `-ss`). Ton: je Ton-Clip eine Kette, dann `amix`; ohne Ton-Clips eine
 * stille Spur. Das Ergebnis ist genau so lang wie der In/Out-Bereich (sonst die Sequenz).
 */
export function buildExport(
  seq: Sequence,
  media: MediaItem[],
  preset: ExportPreset,
  assets: ExportAssets,
  output: string,
  opts: ExportOpts = { h264Encoder: 'h264_videotoolbox' },
): { args: string[]; durationSec: number } {
  const fps = seq.fps;
  const byId = new Map(media.map((m) => [m.id, m]));
  const { width: W, height: H } = exportSize(seq, preset);
  const seqEnd = Math.max(0, ...seq.clips.map((c) => c.start + c.duration));
  const { inF, outF, ranged } = exportRange(seq);
  const durationSec = (outF - inF) / fps;
  if (durationSec <= 0) throw new Error('Die Sequenz ist leer – es gibt nichts zu exportieren.');
  const baseSec = Math.max(seqEnd, outF) / fps;
  const [inSec, outSec] = [inF / fps, outF / fps];

  const g: Graph = { inputs: [], chains: [] };
  addInput(g, ['-f', 'lavfi', '-i', `color=black:s=${W}x${H}:r=${num(fps)}:d=${num(baseSec)}`]);

  // ---- Bild ----
  let cur = '[0:v]';
  let n = 0;
  const vext = transitionOverhangs(seq, 'dissolve', byId);
  const wins = transitionWindows(seq, vext);
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  /** `lut3d` mit maskiertem Pfad (eigene LUT des Clips und Farbkorrektur-LUT). */
  const lut3d = (path: string) => `lut3d=file=${escapeFilterPath(path)}`;
  /** Ein Bild-Eingang auf der Sequenz-Zeit: ganze Bilder (`fps` setzt die Zeitbasis auf 1/fps), Anfang als ganze Zahl. */
  const startFrames = (c: Clip, e: Overhang): number => Math.round(c.start - e.head * fps);

  /**
   * Videoübergänge mit anderem Stil als der Kreuzblende (`transitionWindows`), aus Sicht eines Clips:
   * `pre` = Farb-Blenden (`fade … color=`, in ganzen Bildern, vor `format=yuva420p`), `enable` blendet den eintretenden Clip einer
   * Blende über Schwarz/Weiß erst ab der Mitte ein, `push` ist der Versatz in Pixeln (Ausdruck in `t`) beim Schieben,
   * `mask` das Fenster einer Maskenblende (Wischen, Kreis, Auflösen) für den eintretenden Clip.
   */
  type ClipFx = { pre: string[]; enable?: string; push?: string; mask?: Win };
  const clipFx = (c: Clip, startF: number): ClipFx => {
    const w = wins.get(c.id);
    const fx: ClipFx = { pre: [] };
    if (!w) return fx;
    const progress = (win: Win) => `clip((floor(t*${num(fps)}+0.5)-${num(win.from)})/${num(win.d)},0,1)`;
    if (w.in) {
      const st = w.in.style;
      const half = Math.max(1, Math.round(w.in.d / 2));
      if (isDipStyle(st)) {
        fx.pre.push(`fade=t=in:s=${half}:n=${half}:color=${st === 'dipWhite' ? 'white' : 'black'}`);
        fx.enable = `gte(t,${num((startF + half - 0.25) / fps)})`;
      } else if (isPushStyle(st)) fx.push = `${-pushDir(st) * W}*(1-${progress(w.in)})`;
      else if (isMaskStyle(st)) fx.mask = w.in;
    }
    if (w.out) {
      const st = w.out.style;
      if (isDipStyle(st)) {
        const half = Math.max(1, Math.round(w.out.d / 2));
        fx.pre.push(`fade=t=out:s=${Math.max(0, Math.round(w.out.from) - startF)}:n=${half}:color=${st === 'dipWhite' ? 'white' : 'black'}`);
      } else if (isPushStyle(st)) fx.push = `${pushDir(st) * W}*${progress(w.out)}`;
    }
    return fx;
  };
  /** Wischen, Kreis, Auflösen: Fenster (Bilder 0 … NW) mit Alpha-Maske, danach der Rest unverändert. Beide behalten ihre Zeit. */
  const maskSplit = (input: string, id: number, win: Win, startF: number): { w: string; b: string } => {
    const nw = Math.max(1, Math.ceil(win.d));
    const expr = maskFfExpr(styleMask(win), win, startF, W, H);
    g.chains.push(`${input}split[sa${id}][sb${id}]`);
    g.chains.push(`[sa${id}]trim=end_frame=${nw}[w${id}]`);
    g.chains.push(`[sb${id}]trim=start_frame=${nw}[b${id}]`);
    g.chains.push(
      `color=c=white:s=${W}x${H}:r=${num(fps)}:d=${num((nw - 0.5) / fps)},format=gray,geq=lum=${q(expr)},setpts=PTS-STARTPTS${startF === 0 ? '' : `+${startF}`}[m${id}]`,
    );
    g.chains.push(`[w${id}][m${id}]alphamerge[x${id}]`);
    return { w: `[x${id}]`, b: `[b${id}]` };
  };
  const styleMask = (win: Win): MaskStyle => win.style as MaskStyle;
  const overlayOpts = (fx: ClipFx, x?: string): string =>
    [...(x !== undefined ? [`x=${q(x)}`] : []), ...(fx.enable ? [`enable=${q(fx.enable)}`] : []), ...(x !== undefined ? ['eval=frame'] : []), 'eof_action=pass'].join(':');

  /** Einen vorbereiteten Bildstrom (Zeit steht schon) auf die Grundfläche legen; `chain` ist der Rest bis zum Label. */
  const stack = (label: string, id: number, fx: ClipFx, startF: number, chain: string): void => {
    const next = `[o${id}]`;
    if (fx.mask) {
      g.chains.push(`${label}${chain},format=yuva420p,setpts=PTS-STARTPTS${startF === 0 ? '' : `+${startF}`}[q${id}]`);
      const { w, b } = maskSplit(`[q${id}]`, id, fx.mask, startF);
      g.chains.push(`${cur}${w}overlay=eof_action=pass[oa${id}]`);
      g.chains.push(`[oa${id}]${b}overlay=eof_action=pass${next}`);
    } else {
      g.chains.push(`${label}${chain},setpts=PTS-STARTPTS${startF === 0 ? '' : `+${startF}`}[p${id}]`);
      g.chains.push(`${cur}[p${id}]overlay=${overlayOpts(fx, fx.push)}${next}`);
    }
    cur = next;
  };
  const overlay = (label: string, startF: number, chain: string, fx: ClipFx = { pre: [] }): void => stack(label, ++n, fx, startF, chain);

  /**
   * Clip mit Keyframes, Bewegung oder Deckkraft. Die Zeit läuft hier ab `setpts` in Sekunden der Sequenz, damit alle
   * Ausdrücke dieselbe Clip-Zeit sehen wie die Vorschau (`floor(t·fps + 0,5) − start`, siehe `toFfmpegExpr`).
   * Farbe: statische LUT (animierte Parameter neutral), dann die Hald-CLUT je Bild. Bewegung/Deckkraft: eingepasst ohne
   * Balken (außen durchsichtig, wie die Vorschau), Deckkraft über den Alphakanal (statisch `lutyuv`, animiert `geq` auf
   * dem Alphakanal), dann `scale` und `rotate` (durchsichtige Füllung) mit `eval=frame` und zuletzt `overlay` mit x/y.
   * Eine Maskenblende (Wischen, Kreis, Auflösen) wirkt im Bildraum des Clips vor Skalierung und Drehung.
   */
  const animatedClip = (c: Clip, m: MediaItem, k: number, lut: string | undefined, custom: string | undefined, e: Overhang, start: number, len: number, fx: ClipFx, startF: number): void => {
    const id = ++n;
    const time: ExprTime = { tVar: 't', start: c.start, snap: true };
    const pre = [...(m.hdr ? [HDR_TO_SDR] : []), `fps=${num(fps)}`, `setpts=PTS-STARTPTS+${startF}`];
    if (lut) pre.push(lut3d(lut));
    if (custom && !hasColorAnimation(c)) pre.push(lut3d(custom));
    let head = `[${k}:v]${pre.join(',')}`;
    if (hasColorAnimation(c)) {
      // Bild gepackt (rgb24): haldclut vertauscht in ffmpeg 6.1 bei planarem gbrp die Kanäle; die CLUT darf gbrp sein.
      g.chains.push(`${head},format=rgb24[c${id}]`);
      g.chains.push(`${animColorClut(c, fps, start - 1 / fps, start + len + 1 / fps)}[h${id}]`);
      head = `[c${id}][h${id}]haldclut=interp=tetrahedral${custom ? `,${lut3d(custom)}` : ''}`;
    }
    const styled = !!wins.get(c.id)?.in && !!wins.get(c.id)!.in!.style && wins.get(c.id)!.in!.style !== 'dissolve';
    const fade = e.fadeIn > 0 && !styled ? [`fade=t=in:st=${num(start)}:d=${num(e.fadeIn)}:alpha=1`] : [];
    const geometry = hasGeometry(c);
    const kx = W / seq.width;
    const ky = H / seq.height;
    const first = geometry
      ? [`scale=${W}:${H}:force_original_aspect_ratio=decrease`, 'setsar=1', ...fx.pre, 'format=yuva420p', ...fade]
      : [fit, ...fx.pre, ...(fade.length ? ['format=yuva420p', fade[0]] : [])];
    const px = geometry ? toFfmpegExpr(c.keyframes?.posX, fps, staticValue(c, 'posX'), kx, time) : '0';
    const py = geometry ? toFfmpegExpr(c.keyframes?.posY, fps, staticValue(c, 'posY'), ky, time) : '0';
    /** Rest der Kette (Deckkraft, Skalierung, Drehung) bis `[p<id><tag>]`; `tag` trennt die Zweige einer Maskenblende. */
    const isLabel = (x: string) => /^\[[^\]]+\]$/.test(x);
    const cat = (h: string, f: string) => (isLabel(h) ? `${h}${f}` : `${h},${f}`);
    const finish = (from: string, tag: string): string => {
      const out = `[p${id}${tag}]`;
      if (!geometry) {
        g.chains.push(isLabel(from) ? `${from}null${out}` : `${from}${out}`);
        return out;
      }
      const parts: string[] = [];
      let h = from;
      if (isAnimated(c, 'opacity')) {
        const o = toFfmpegExpr(c.keyframes!.opacity, fps, 100, 0.01, { ...time, tVar: 'T' });
        g.chains.push(cat(h, `split[a${id}${tag}][b${id}${tag}]`));
        g.chains.push(`[b${id}${tag}]alphaextract,geq=lum=${q(`p(X,Y)*if(eq(X,0),st(0,clip(${o},0,1)),ld(0))+0.5`)}[m${id}${tag}]`);
        h = `[a${id}${tag}][m${id}${tag}]alphamerge`;
      } else if (staticValue(c, 'opacity') !== 100) {
        parts.push(`lutyuv=a=val*${num(staticValue(c, 'opacity') / 100)}+0.5`);
      }
      const scaled = isAnimated(c, 'scale') || staticValue(c, 'scale') !== 100;
      if (scaled) {
        const sc = toFfmpegExpr(c.keyframes?.scale, fps, staticValue(c, 'scale'), 0.01, time);
        const dim = (v: 'iw' | 'ih') => q(`max(2,floor(${v}*(${sc})/2+0.5)*2)`);
        parts.push(`scale=w=${dim('iw')}:h=${dim('ih')}${isAnimated(c, 'scale') ? ':eval=frame' : ''}`);
      }
      if (isAnimated(c, 'rotation') || staticValue(c, 'rotation') !== 0) {
        const d = rotateSize(c, W, H, kx, ky);
        const a = toFfmpegExpr(c.keyframes?.rotation, fps, staticValue(c, 'rotation'), Math.PI / 180, time);
        parts.push(`rotate=a=${q(a)}:ow=${d}:oh=${d}:c=none`);
      }
      g.chains.push(parts.length ? `${cat(h, parts.join(','))}${out}` : isLabel(h) ? `${h}null${out}` : `${h}${out}`);
      return out;
    };
    const place = (label: string, into: string): string => {
      const next = `[o${id}${into}]`;
      if (!geometry) g.chains.push(`${cur}${label}overlay=${overlayOpts(fx, fx.push)}${next}`);
      else {
        const push = fx.push ? `+${fx.push}` : '';
        g.chains.push(`${cur}${label}overlay=x=${q(`(W-w)/2+${px}${push}`)}:y=${q(`(H-h)/2+${py}`)}:eval=frame${fx.enable ? `:enable=${q(fx.enable)}` : ''}:eof_action=pass${next}`);
      }
      cur = next;
      return next;
    };
    if (!fx.mask) {
      place(finish(`${head},${first.join(',')}`, ''), '');
      // Zwischenmarken tragen die Kennung des Clips (`[o<id>]`), wie bisher.
      return;
    }
    g.chains.push(`${head},${first.join(',')}[q${id}]`);
    const { w, b } = maskSplit(`[q${id}]`, id, fx.mask, startF);
    const wl = finish(w, 'w');
    const bl = finish(b, 'b');
    place(wl, 'a');
    place(bl, '');
  };
  for (const { clip: c, media: m } of videoClips(seq, byId)) {
    const e = vext.get(c.id) ?? NO_EXT;
    const start = c.start / fps - e.head;
    const len = c.duration / fps + e.head + e.tail;
    const startF = startFrames(c, e);
    const path = m.path;
    const k = addInput(
      g,
      m.kind === 'image'
        ? ['-loop', '1', '-framerate', num(fps), '-t', num(len), '-i', path]
        : ['-ss', num(Math.max(0, c.sourceIn - e.head)), '-t', num(len), '-i', path],
    );
    const lut = c.color ? assets.lutPathByClipId[c.id] : undefined;
    const custom = c.customLut ? assets.customLutPathByClipId?.[c.id] : undefined;
    const fx = clipFx(c, startF);
    if (hasGeometry(c) || hasColorAnimation(c)) {
      animatedClip(c, m, k, lut, custom, e, start, len, fx, startF);
      continue;
    }
    // lut3d vor scale/pad, damit die Letterbox-Balken nicht mitgegradet werden.
    const parts = [...(m.hdr ? [HDR_TO_SDR] : []), `fps=${num(fps)}`, ...(lut ? [lut3d(lut)] : []), ...(custom ? [lut3d(custom)] : []), fit, ...fx.pre];
    const styled = !!wins.get(c.id)?.in;
    if (e.fadeIn > 0 && !styled) parts.push('format=yuva420p', `fade=t=in:st=0:d=${num(e.fadeIn)}:alpha=1`);
    overlay(`[${k}:v]`, startF, parts.join(','), fx);
  }
  for (const t of seq.tracks.filter((x) => x.kind === 'video' && !x.muted)) {
    for (const c of seq.clips.filter((x) => x.trackId === t.id && x.kind === 'title').sort((a, b) => a.start - b.start)) {
      const png = assets.titlePngByClipId[c.id];
      if (!png || !c.title) continue;
      const dur = c.duration / fps;
      const k = addInput(g, ['-loop', '1', '-framerate', num(fps), '-t', num(dur), '-i', png]);
      const fin = c.title.fadeIn / fps;
      const fout = c.title.fadeOut / fps;
      const parts = [`fps=${num(fps)}`, 'format=rgba'];
      if (fin > 0) parts.push(`fade=t=in:st=0:d=${num(fin)}:alpha=1`);
      if (fout > 0) parts.push(`fade=t=out:st=${num(dur - fout)}:d=${num(fout)}:alpha=1`);
      overlay(`[${k}:v]`, Math.round(c.start), parts.join(','));
    }
  }
  g.chains.push(ranged ? `${cur}trim=start=${num(inSec)}:end=${num(outSec)},setpts=PTS-STARTPTS[vout]` : `${cur}null[vout]`);

  // ---- Ton ----
  const aext = transitionOverhangs(seq, 'audioFade', byId);
  const mixed: string[] = [];
  for (const t of seq.tracks.filter((x) => x.kind === 'audio' && !x.muted)) {
    for (const c of seq.clips.filter((x) => x.trackId === t.id && x.kind === 'media').sort((a, b) => a.start - b.start)) {
      const m = c.mediaId ? byId.get(c.mediaId) : undefined;
      if (!m || !m.hasAudio || m.kind === 'image') continue;
      const e = aext.get(c.id) ?? NO_EXT;
      const start = c.start / fps - e.head;
      const len = c.duration / fps + e.head + e.tail;
      const k = addInput(g, ['-ss', num(Math.max(0, c.sourceIn - e.head)), '-t', num(len), '-i', m.path]);
      const parts = ['asetpts=PTS-STARTPTS', `aresample=${AUDIO_RATE}`, 'aformat=channel_layouts=stereo'];
      if (isAnimated(c, 'volume')) {
        // Lautstärke-Keyframes (dB) zusätzlich zu gainDb; Zeit hier ab Zweig-Anfang (Clip-Anfang − Überhang), stetig.
        const db = toFfmpegExpr(c.keyframes!.volume, fps, 0, 1, { tVar: 't', start: e.head * fps });
        parts.push(`volume=${q(`pow(10,(${num(c.gainDb)}+${db})/20)`)}:eval=frame`);
      } else if (c.gainDb !== 0) parts.push(`volume=${num(c.gainDb)}dB`);
      const own = { in: c.fadeIn / fps, out: c.fadeOut / fps };
      if (own.in > 0) parts.push(`afade=t=in:st=${num(e.head)}:d=${num(own.in)}`);
      if (own.out > 0) parts.push(`afade=t=out:st=${num(len - e.tail - own.out)}:d=${num(own.out)}`);
      if (e.fadeIn > 0) parts.push(`afade=t=in:st=0:d=${num(e.fadeIn)}`);
      if (e.fadeOut > 0) parts.push(`afade=t=out:st=${num(len - e.fadeOut)}:d=${num(e.fadeOut)}`);
      const ms = Math.round(start * 1000);
      if (ms > 0) parts.push(`adelay=delays=${ms}:all=1`);
      g.chains.push(`[${k}:a]${parts.join(',')}[a${mixed.length}]`);
      mixed.push(`[a${mixed.length}]`);
    }
  }
  const trimA = `atrim=start=${num(inSec)}:end=${num(outSec)},asetpts=PTS-STARTPTS${opts.limiter && mixed.length > 0 ? `,${SAFETY_LIMITER}` : ''}[aout]`;
  if (mixed.length > 0) {
    g.chains.push(`${mixed.join('')}amix=inputs=${mixed.length}:normalize=0:duration=longest[mix]`);
    g.chains.push(`[mix]apad,${trimA}`);
  } else {
    // Keine Ton-Clips: stille Spur in Sequenzlänge (Rundfunk-/Social-Dateien brauchen immer Ton).
    const k = addInput(g, ['-f', 'lavfi', '-t', num(baseSec), '-i', `anullsrc=r=${AUDIO_RATE}:cl=stereo`]);
    g.chains.push(`[${k}:a]${trimA}`);
  }

  const args = [
    ...g.inputs.flat(),
    '-filter_complex', g.chains.join(';'),
    '-map', '[vout]',
    '-map', '[aout]',
    '-r', num(fps),
    '-s', `${W}x${H}`,
    ...encodingArgs(preset, opts),
    output,
  ];
  return { args, durationSec };
}
