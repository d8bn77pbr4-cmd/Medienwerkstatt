import { getBackend } from '../../backend';
import {
  newImageLayer,
  newShapeLayer,
  newSolidLayer,
  newTextLayer,
} from '../../domain/motion/doc';
import { animatedProps, easeKeys, keyTimesOf, nextKeyTime, prevKeyTime, propsOf, setPropAt, shiftLayer, toggleKey, toggleStopwatch } from '../../domain/motion/eval';
import { applyPreset, type PresetId } from '../../domain/motion/presets';
import { MOTION_PROPS, type MotionDoc, type MotionLayer, type MotionProp } from '../../domain/motion/types';
import { moveKey } from '../../domain/timeline/keyframes';
import { uuid } from '../../domain/uuid';
import { useMotion } from '../../state/motionStore';
import { registerImage } from './render';
import { useMotionUi, type Shown } from './motionUi';

const store = () => useMotion.getState();
const ui = () => useMotionUi.getState();

export const currentDoc = (): MotionDoc | null => store().doc;
export const layerOf = (id: string | null): MotionLayer | null => (id ? (store().doc?.layers.find((l) => l.id === id) ?? null) : null);
export const selectedLayer = (): MotionLayer | null => layerOf(ui().selectedId);

/** Ebene `id` ändern (Gesten mit gleichem `coalesce`-Schlüssel bleiben ein Rückgängig-Schritt). Gesperrte Ebenen ändern sich nur mit `force`. */
export function editLayer(id: string, fn: (l: MotionLayer) => MotionLayer, coalesce?: string, force = false): void {
  const doc = store().doc;
  if (!doc) return;
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0 || (doc.layers[i].locked && !force)) return;
  const next = fn(doc.layers[i]);
  if (next === doc.layers[i]) return;
  store().commit({ ...doc, layers: doc.layers.map((l, k) => (k === i ? next : l)) }, coalesce);
}

/** Eigenschaft der gewählten Ebene zur aktuellen Zeit setzen (Keyframe, wenn animiert). */
export const setProp = (id: string, p: MotionProp, v: number, coalesce?: string) => editLayer(id, (l) => setPropAt(l, p, v, ui().time), coalesce ?? `prop:${id}:${p}`);

export function addLayer(layer: MotionLayer): void {
  const doc = store().doc;
  if (!doc) return;
  store().commit({ ...doc, layers: [layer, ...doc.layers] });
  store().endGesture();
  ui().select(layer.id);
}
export function addText(): void {
  const doc = store().doc;
  if (doc) addLayer(newTextLayer(doc, uuid()));
}
export function addShape(shape: 'rect' | 'ellipse'): void {
  const doc = store().doc;
  if (doc) addLayer(newShapeLayer(doc, uuid(), shape));
}
export function addSolid(): void {
  const doc = store().doc;
  if (doc) addLayer(newSolidLayer(doc, uuid()));
}

/** „Bild …“: PNG/JPG wählen, ins Projekt kopieren (`Medien/`), unter `Bilder/<id>` ablegen und als Ebene einsetzen. */
export async function addImage(): Promise<void> {
  const b = getBackend();
  const { dir } = store();
  if (!dir) return;
  let paths: string[];
  try {
    paths = await b.pickImageFiles();
  } catch (e) {
    ui().showNotice(`Auswahl nicht möglich: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  for (const path of paths) {
    try {
      const [item] = await b.importMedia(dir, [path], 'copy');
      const bytes = item ? await b.readImageFile(item.path) : null;
      if (!bytes) throw new Error('Die Datei ließ sich nicht lesen.');
      const id = uuid();
      const file = `Bilder/${id}.${/\.jpe?g$/i.test(item.path) ? 'jpg' : 'png'}`;
      const size = await registerImage(file, bytes);
      await b.writeFile(dir, file, bytes);
      const doc = store().doc;
      if (!doc || store().dir !== dir) return;
      addLayer(newImageLayer(doc, id, file, item.name.replace(/\.[^.]+$/, ''), size.w, size.h));
      ui().bumpImages();
    } catch (e) {
      ui().showNotice(`Bild nicht möglich: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

export function removeLayer(id: string): void {
  const doc = store().doc;
  if (!doc || !doc.layers.some((l) => l.id === id)) return;
  store().commit({ ...doc, layers: doc.layers.filter((l) => l.id !== id) });
  store().endGesture();
  if (ui().selectedId === id) ui().select(null);
}

export function duplicateLayer(id: string): void {
  const doc = store().doc;
  const i = doc?.layers.findIndex((l) => l.id === id) ?? -1;
  if (!doc || i < 0) return;
  const copy = { ...doc.layers[i], id: uuid(), name: `${doc.layers[i].name} 2`, locked: false };
  store().commit({ ...doc, layers: [...doc.layers.slice(0, i), copy, ...doc.layers.slice(i)] });
  store().endGesture();
  ui().select(copy.id);
}

export function moveLayerOrder(id: string, dir: -1 | 1): void {
  const doc = store().doc;
  const i = doc?.layers.findIndex((l) => l.id === id) ?? -1;
  if (!doc || i < 0 || i + dir < 0 || i + dir >= doc.layers.length) return;
  const layers = [...doc.layers];
  [layers[i], layers[i + dir]] = [layers[i + dir], layers[i]];
  store().commit({ ...doc, layers });
  store().endGesture();
}

export const setTime = (t: number): void => {
  const doc = store().doc;
  if (doc) ui().setTime(Math.min(doc.durationFrames - 1, Math.max(0, Math.round(t))));
};

export function togglePlay(): void {
  const doc = store().doc;
  if (!doc) return;
  if (ui().playing) ui().setPlaying(false);
  else {
    if (ui().time >= doc.durationFrames - 1) ui().setTime(0);
    ui().setPlaying(true);
  }
}

/** P/S/R/T/A: Eigenschaftszeilen der gewählten Ebene zeigen (⇧ fügt hinzu, wie in After Effects); U: animierte. Gleiche Taste nochmal: ausblenden. */
export function showProps(which: MotionProp[] | 'animated', add: boolean): void {
  const id = ui().selectedId;
  const l = layerOf(id);
  if (!id || !l) return;
  const cur: Shown | undefined = ui().shown[id];
  if (which === 'animated') {
    ui().setShown(id, cur === 'animated' ? null : 'animated');
    return;
  }
  const have = Array.isArray(cur) ? cur : [];
  const same = which.every((p) => have.includes(p));
  if (add) ui().setShown(id, same ? have.filter((p) => !which.includes(p)) : [...new Set([...have, ...which])]);
  else ui().setShown(id, same && have.length === which.length ? null : which);
}

/** Eigenschaften, deren Zeilen die Timeline für `l` zeigt. */
export function shownProps(l: MotionLayer, s: Shown | undefined): MotionProp[] {
  if (s === 'all') return propsOf(l);
  if (s === 'animated') return animatedProps(l);
  return s ? propsOf(l).filter((p) => s.includes(p)) : [];
}

/** J/K: zum vorigen/nächsten Keyframe der gewählten Ebene (der sichtbaren Eigenschaften, sonst aller). */
export function jumpKey(dir: -1 | 1): void {
  const l = selectedLayer();
  if (!l) return;
  const shown = shownProps(l, ui().shown[l.id]);
  const props = shown.length ? shown : MOTION_PROPS;
  const t = dir < 0 ? prevKeyTime(l, ui().time, props) : nextKeyTime(l, ui().time, props);
  if (t !== null) setTime(t);
}

/** F9: Easy Ease für die gewählten Keyframes, sonst für alle der Ebene zur aktuellen Zeit. */
export function easyEase(): void {
  const l = selectedLayer();
  if (!l) return;
  const keys = ui().selKeys.filter((k) => k.layerId === l.id);
  const ts = keys.length ? keys.map((k) => k.t) : keyTimesOf(l).filter((t) => t === ui().time);
  if (!ts.length) {
    ui().showNotice('Easy Ease wirkt auf Keyframes: Wähle einen aus oder stell den Zeitindikator auf einen.');
    return;
  }
  editLayer(l.id, (x) => easeKeys(x, ts));
  store().endGesture();
}

/** [ und ]: Ein- bzw. Ausstieg der Ebene auf die aktuelle Zeit schieben (die Ebene behält ihre Länge). Alt+[ und Alt+]: nur den Rand kürzen. */
export function layerToTime(edge: 'in' | 'out', mode: 'move' | 'trim'): void {
  const l = selectedLayer();
  const doc = store().doc;
  if (!l || !doc) return;
  const t = ui().time;
  if (mode === 'move') {
    editLayer(l.id, (x) => shiftLayer(x, edge === 'in' ? t - x.inFrame : t - x.outFrame, doc.durationFrames));
  } else if (edge === 'in') editLayer(l.id, (x) => (t < x.outFrame ? { ...x, inFrame: Math.max(0, t) } : x));
  else editLayer(l.id, (x) => (t + 1 > x.inFrame ? { ...x, outFrame: Math.min(doc.durationFrames, t + 1) } : x));
  store().endGesture();
}

export function applyPresetToSelected(id: PresetId): void {
  const l = selectedLayer();
  const doc = store().doc;
  if (!l || !doc) {
    ui().showNotice('Wähle zuerst eine Ebene.');
    return;
  }
  if (l.locked) {
    ui().showNotice('Die Ebene ist gesperrt.');
    return;
  }
  const next = applyPreset(l, id, ui().time, doc);
  if (!next) {
    ui().showNotice('Diese Vorlage passt nur zu Text.');
    return;
  }
  editLayer(l.id, () => next, undefined, true);
  store().endGesture();
  // Die neuen Zeilen gleich zeigen.
  const props = MOTION_PROPS.filter((p) => next.keyframes[p] !== l.keyframes[p]);
  if (props.length) ui().setShown(l.id, 'animated');
}

export function stopwatch(id: string, p: MotionProp): void {
  editLayer(id, (l) => toggleStopwatch(l, p, ui().time));
  store().endGesture();
}
export function keyHere(id: string, p: MotionProp): void {
  editLayer(id, (l) => toggleKey(l, p, ui().time));
  store().endGesture();
}

/** Gewählte Keyframes löschen. */
export function deleteKeys(): boolean {
  const keys = ui().selKeys;
  if (!keys.length) return false;
  for (const id of new Set(keys.map((k) => k.layerId))) {
    editLayer(id, (l) => keys.filter((k) => k.layerId === id).reduce((acc, k) => toggleKey(acc, k.prop, k.t), l));
  }
  store().endGesture();
  ui().setSelKeys([]);
  return true;
}

export function moveKeyTo(layerId: string, p: MotionProp, from: number, to: number): number {
  const doc = store().doc;
  let landed = from;
  if (!doc) return from;
  editLayer(
    layerId,
    (l) => {
      const ks = l.keyframes[p];
      if (!ks) return l;
      const r = moveKey(ks, from, to, doc.durationFrames - 1);
      landed = r.t;
      return { ...l, keyframes: { ...l.keyframes, [p]: r.kfs } };
    },
    `key:${layerId}:${p}`,
  );
  return landed;
}
