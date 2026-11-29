export type RenderFormat = 'mp4' | 'prores';

export const FRAMES_DIR = 'Render/frames';
export const frameFile = (i: number): string => `${FRAMES_DIR}/f${String(i).padStart(6, '0')}.png`;
export const FRAME_PATTERN = 'f%06d.png';

/** Dateiname ohne Sonderzeichen (Name des Projekts), höchstens 60 Zeichen. */
export const safeName = (name: string): string => name.replace(/[^\p{L}\p{N} _-]+/gu, '-').trim().slice(0, 60) || 'Motion';

/**
 * ffmpeg-Aufruf für die gerenderte Bildfolge (`<dir>/Render/frames/f%06d.png`): H.264 MP4 oder ProRes 4444 MOV mit Alpha.
 * Alle Optionen stehen in `ffmpeg-options.json`; die Eingabe ist ein `image2`-Muster unter dem Projekt-Stamm.
 */
export function renderArgs(o: { dir: string; fps: number; frames: number; format: RenderFormat; out: string }): string[] {
  const input = ['-y', '-framerate', String(o.fps), '-f', 'image2', '-i', `${o.dir}/${FRAMES_DIR}/${FRAME_PATTERN}`, '-frames:v', String(o.frames)];
  if (o.format === 'prores') return [...input, '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', o.out];
  // yuv420p braucht gerade Seiten: auf die nächste gerade Größe abrunden.
  return [...input, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart', o.out];
}
