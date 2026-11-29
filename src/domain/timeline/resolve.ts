import type { AnimColor } from '../render/color';
import { COLOR_ANIM_PARAMS, hasColorAnimation, hasGeometry, isAnimated, lutColorOf, paramAt, valueAt } from './keyframes';
import type { Clip, ColorParams, MediaItem, Sequence } from './types';
import { NO_OVERHANG, transitionOverhangs } from './transitions';
import { isDipStyle, isMaskStyle, isPushStyle, progressAt, pushDir, transitionWindows, type ClipWindows, type MaskStyle } from './transitionStyles';

/** Bewegung eines Bildes: Faktor um die Bildmitte, Drehung in Grad (Uhrzeigersinn), Versatz in Pixeln der Sequenz. */
export type ResolvedMotion = { scale: number; rotation: number; posX: number; posY: number };
/**
 * Wirkung einer Überblendung mit anderem Stil als der Kreuzblende auf diesen Bildlayer (Vorschau und Export rechnen gleich):
 * `mask` = rechtes Bild nur dort, wo `maskValue(style, p, u, v)` 1 ist; `dip` = Farbe (0 schwarz, 1 weiß) zu `amount` ≥ 0 eingemischt.
 * Schieben steckt in `motion.posX`.
 */
export type LayerFx = { kind: 'mask'; style: MaskStyle; p: number } | { kind: 'dip'; color: 0 | 1; amount: number };

/**
 * `alpha` = Überblendung × Deckkraft; `lutKey` gehört zur statischen Farbkorrektur (animierte Parameter neutral),
 * `anim` = animierte Farbe in diesem Bild (sonst `null`), `motion` = Bewegung (Standard: `null`).
 */
export type ResolvedLayer = {
  clipId: string;
  mediaId: string;
  sourceTime: number;
  alpha: number;
  lutKey: string;
  motion: ResolvedMotion | null;
  anim: AnimColor | null;
  fx: LayerFx | null;
  /** Eigene LUT des Clips (Pfad relativ zum Projektordner), sonst `null`. */
  customLut: string | null;
};
export type ResolvedTitle = { clipId: string; alpha: number };
export type ResolvedAudio = { clipId: string; mediaId: string; sourceTime: number; gain: number };
export type ResolvedFrame = { layers: ResolvedLayer[]; titles: ResolvedTitle[]; audio: ResolvedAudio[] };

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const EPS = 1e-9;

/**
 * Wirkung der Fenster eines Clips bei Bild `frame`: Maske/Farbe (`fx`), Schiebe-Versatz in Pixeln der Sequenz (`pushX`) und –
 * für den eintretenden Clip – die eigene Deckkraft der Überblendung (`alphaOwn`; sonst gilt die Kreuzblende).
 * Läuft das Fenster nicht (p = 0 oder 1 am Rand), bleibt der Clip unberührt.
 */
function styled(w: ClipWindows, frame: number, seqWidth: number): { fx: LayerFx | null; pushX: number; alphaOwn?: number } {
  const inP = w.in ? progressAt(w.in, frame) : 1;
  // Ein Clip mit zwei Fenstern (kurz zwischen zwei Überblendungen): erst das eintretende, danach das austretende.
  const useIn = !!w.in && (inP < 1 || !w.out);
  const win = useIn ? w.in : w.out;
  if (!win) return { fx: null, pushX: 0 };
  const p = useIn ? inP : progressAt(win, frame);
  const st = win.style;
  if (isPushStyle(st)) {
    const dir = pushDir(st);
    // Eintretend kommt von der Gegenseite (−dir·(1−p)·Breite), austretend geht in Richtung dir·p·Breite.
    return useIn ? { fx: null, pushX: -dir * (1 - p) * seqWidth, alphaOwn: 1 } : { fx: null, pushX: dir * p * seqWidth };
  }
  if (isDipStyle(st)) {
    const color = st === 'dipWhite' ? 1 : 0;
    if (useIn) return { fx: { kind: 'dip', color, amount: 1 - clamp01((p - 0.5) * 2) }, pushX: 0, alphaOwn: p >= 0.5 ? 1 : 0 };
    return { fx: { kind: 'dip', color, amount: clamp01(p * 2) }, pushX: 0 };
  }
  if (isMaskStyle(st) && useIn) return { fx: p < 1 ? { kind: 'mask', style: st, p } : null, pushX: 0, alphaOwn: 1 };
  return { fx: null, pushX: 0 };
}

/** Stabiler Schlüssel einer Farbkorrektur (Zwischenspeicher der 3D-LUT in der Vorschau). */
export function lutKeyOf(c: ColorParams | null): string {
  if (!c) return 'none';
  return [c.exposure, c.contrast, c.highlights, c.shadows, c.temperature, c.tint, c.saturation].join('|');
}

/**
 * Was bei Bild `frame` zu sehen und zu hören ist. Reine Funktion, Grundlage der Vorschau.
 * Überblendungen und Tonblenden benutzen dieselben Überstände wie der Export
 * (`transitionOverhangs`): Der rechte Clip beginnt `head` früher und blendet linear über
 * `fadeIn` ein, der linke läuft `tail` über seinen Schnitt hinaus.
 * Bildebenen von unten (V1) nach oben (V2); Titel liegen über allen Bildebenen.
 * Stumme Spuren (Bild wie Ton) liefern nichts, genau wie im Export.
 * Keyframes (Bewegung, Deckkraft, Farbe, Lautstärke) gelten bei Clip-Zeit `frame − start`, wie `toFfmpegExpr` im Export.
 */
export function resolveFrame(seq: Sequence, media: Map<string, MediaItem> | MediaItem[], frame: number): ResolvedFrame {
  const byId = Array.isArray(media) ? new Map(media.map((m) => [m.id, m])) : media;
  const fps = seq.fps;
  const vext = transitionOverhangs(seq, 'dissolve', byId);
  const aext = transitionOverhangs(seq, 'audioFade', byId);
  const wins = transitionWindows(seq, vext);
  const out: ResolvedFrame = { layers: [], titles: [], audio: [] };

  const clipsOn = (trackId: string): Clip[] => seq.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
  const sourceTime = (c: Clip): number => Math.max(0, c.sourceIn + (frame - c.start) / fps);

  for (const t of seq.tracks.filter((x) => x.kind === 'video' && !x.muted)) {
    for (const c of clipsOn(t.id)) {
      if (c.kind === 'title') {
        if (!c.title || frame < c.start || frame >= c.start + c.duration) continue;
        const local = frame - c.start;
        const fin = c.title.fadeIn > 0 ? local / c.title.fadeIn : 1;
        const fout = c.title.fadeOut > 0 ? (c.duration - local) / c.title.fadeOut : 1;
        out.titles.push({ clipId: c.id, alpha: clamp01(fin) * clamp01(fout) });
        continue;
      }
      const m = c.mediaId ? byId.get(c.mediaId) : undefined;
      if (!m || m.kind === 'audio') continue;
      const e = vext.get(c.id) ?? NO_OVERHANG;
      const from = c.start - e.head * fps;
      if (frame < from - EPS || frame >= c.start + c.duration + e.tail * fps - EPS) continue;
      const fade = e.fadeIn > 0 ? clamp01((frame - from) / (e.fadeIn * fps)) : 1;
      const local = frame - c.start;
      let motion: ResolvedMotion | null = null;
      let opacity = 1;
      if (hasGeometry(c)) {
        opacity = clamp01(paramAt(c, 'opacity', local) / 100);
        const scale = paramAt(c, 'scale', local) / 100;
        const rotation = paramAt(c, 'rotation', local);
        const posX = paramAt(c, 'posX', local);
        const posY = paramAt(c, 'posY', local);
        if (scale !== 1 || rotation !== 0 || posX !== 0 || posY !== 0) motion = { scale, rotation, posX, posY };
      }
      let fx: LayerFx | null = null;
      let alpha = fade * opacity;
      const w = wins.get(c.id);
      if (w) {
        const r = styled(w, frame, seq.width);
        alpha = (w.in && r.alphaOwn !== undefined ? r.alphaOwn : fade) * opacity;
        fx = r.fx;
        if (r.pushX !== 0) motion = { scale: motion?.scale ?? 1, rotation: motion?.rotation ?? 0, posX: (motion?.posX ?? 0) + r.pushX, posY: motion?.posY ?? 0 };
      }
      let anim: AnimColor | null = null;
      if (hasColorAnimation(c)) {
        anim = { exposure: 0, contrast: 0, saturation: 0 };
        for (const p of COLOR_ANIM_PARAMS) if (isAnimated(c, p)) anim[p] = paramAt(c, p, local);
      }
      out.layers.push({
        clipId: c.id, mediaId: m.id, sourceTime: m.kind === 'image' ? 0 : sourceTime(c), alpha, lutKey: lutKeyOf(lutColorOf(c)), motion, anim, fx,
        customLut: c.customLut?.path ?? null,
      });
    }
  }

  for (const t of seq.tracks.filter((x) => x.kind === 'audio' && !x.muted)) {
    for (const c of clipsOn(t.id)) {
      const m = c.kind === 'media' && c.mediaId ? byId.get(c.mediaId) : undefined;
      if (!m || !m.hasAudio || m.kind === 'image') continue;
      const e = aext.get(c.id) ?? NO_OVERHANG;
      const end = c.start + c.duration;
      const from = c.start - e.head * fps;
      if (frame < from - EPS || frame >= end + e.tail * fps - EPS) continue;
      // ffmpeg verkettet die afade-Filter: die Hüllkurven multiplizieren sich.
      let env = 1;
      if (c.fadeIn > 0) env *= clamp01((frame - c.start) / c.fadeIn);
      if (c.fadeOut > 0) env *= clamp01((end - frame) / c.fadeOut);
      if (e.fadeIn > 0) env *= clamp01((frame - from) / (e.fadeIn * fps));
      if (e.fadeOut > 0) env *= clamp01((end + e.tail * fps - frame) / (e.fadeOut * fps));
      // Lautstärke-Keyframes (dB) addieren sich zum Pegel des Clips, wie im Export (`volume` mit eval=frame).
      const db = c.gainDb + valueAt(c.keyframes?.volume, frame - c.start, 0);
      out.audio.push({ clipId: c.id, mediaId: m.id, sourceTime: sourceTime(c), gain: 10 ** (db / 20) * env });
    }
  }
  return out;
}
