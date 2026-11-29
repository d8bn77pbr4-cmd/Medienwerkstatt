// Schnittfunktionen, nach Familien auf ops/*.ts verteilt.
export { insertEdit, addTitle, razor, addEditAll, toggleLink, setClipProps, type ClipPatch } from './ops/insert';
export { liftDelete, rippleDelete, moveClips } from './ops/delete';
export { trim, roll, rippleTrimToPlayhead } from './ops/trim';
export { addTransition, removeTransition, setTransitionDuration, setTransitionStyle } from './ops/transition';
export type { OpOpts } from './ops/common';
export {
  setParamKeys,
  setStaticParam,
  startAnimation,
  stopAnimation,
  setParamValue,
  toggleKeyAt,
  deleteKeys,
  moveParamKeys,
  setKeysEase,
  normalizeKeys,
  type KeyRef,
  type ValueTarget,
} from './ops/keyframes';
export { mapClipColor, setCustomLut, cutAtEdge } from './ops/effects';
