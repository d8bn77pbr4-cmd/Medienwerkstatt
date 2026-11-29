import { setKey } from '../timeline/keyframes';
import type { Ease } from '../timeline/types';
import { propAt } from './eval';
import type { MotionDoc, MotionLayer, MotionProp } from './types';

export type PresetId = 'einblenden' | 'ausblenden' | 'hochschieben' | 'hereinzoomen' | 'schreibmaschine' | 'bauchbindeRein' | 'bauchbindeRaus';
export const PRESETS: readonly { id: PresetId; label: string; textOnly?: boolean }[] = [
  { id: 'einblenden', label: 'Einblenden' },
  { id: 'ausblenden', label: 'Ausblenden' },
  { id: 'hochschieben', label: 'Hochschieben' },
  { id: 'hereinzoomen', label: 'Hereinzoomen' },
  { id: 'schreibmaschine', label: 'Schreibmaschine', textOnly: true },
  { id: 'bauchbindeRein', label: 'Bauchbinde rein' },
  { id: 'bauchbindeRaus', label: 'Bauchbinde raus' },
];

/** Dauer eines Effekts: eine halbe Sekunde, mindestens 2 Bilder. */
export const presetFrames = (fps: number): number => Math.max(2, Math.round(fps * 0.5));
/** Weg der Bauchbinde aus dem Bild: 60 % der Bildbreite. */
export const slideDistance = (doc: Pick<MotionDoc, 'width'>): number => Math.round(doc.width * 0.6);

type Step = { p: MotionProp; from: number; to: number; ease?: Ease };


/**
 * Animationsvorlage auf eine Ebene anwenden: legt Keyframes ab der Zeit `t` an (Bilder). Der Zielwert ist der Wert der
 * Ebene bei `t` (bzw. am Ende), vorhandene Keyframes an anderen Zeiten bleiben. Gibt `null` zurück, wenn die Vorlage
 * nicht passt (Schreibmaschine nur bei Text).
 */
export function applyPreset(layer: MotionLayer, id: PresetId, t: number, doc: Pick<MotionDoc, 'fps' | 'width' | 'height'>): MotionLayer | null {
  const d = presetFrames(doc.fps);
  const at = Math.max(0, Math.round(t));
  const v = (p: MotionProp) => propAt(layer, p, at);
  let steps: Step[];
  let len = d;
  switch (id) {
    case 'einblenden':
      steps = [{ p: 'opacity', from: 0, to: v('opacity') }];
      break;
    case 'ausblenden':
      steps = [{ p: 'opacity', from: v('opacity'), to: 0 }];
      break;
    case 'hochschieben':
      steps = [
        { p: 'posY', from: v('posY') + 80, to: v('posY') },
        { p: 'opacity', from: 0, to: v('opacity') },
      ];
      break;
    case 'hereinzoomen':
      steps = [
        { p: 'scale', from: 0, to: v('scale') },
        { p: 'opacity', from: 0, to: v('opacity') },
      ];
      break;
    case 'schreibmaschine': {
      if (layer.kind !== 'text') return null;
      len = Math.max(d, Math.round(layer.text.length * (doc.fps / 12)));
      steps = [{ p: 'chars', from: 0, to: 100, ease: 'linear' }];
      break;
    }
    case 'bauchbindeRein':
      steps = [{ p: 'posX', from: v('posX') - slideDistance(doc), to: v('posX') }];
      break;
    case 'bauchbindeRaus':
      steps = [{ p: 'posX', from: v('posX'), to: v('posX') - slideDistance(doc) }];
      break;
  }
  const keyframes = { ...layer.keyframes };
  for (const s of steps) {
    // Weiche Bewegung (Easy Ease, wie F9 in After Effects); die Schreibmaschine läuft gleichmäßig.
    const ease = s.ease ?? 'easeInOut';
    keyframes[s.p] = setKey(setKey(keyframes[s.p], at, s.from, ease), at + len, s.to, ease);

  }
  return { ...layer, keyframes };
}
