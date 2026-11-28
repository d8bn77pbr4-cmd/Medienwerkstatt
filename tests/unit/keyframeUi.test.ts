import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockBackend } from '../../src/backend/MockBackend';
import { PROJECT_FORMATS, newFreeProject } from '../../src/domain/projects';
import { setParamKeys } from '../../src/domain/timeline/ops';
import type { Clip, Keyframe } from '../../src/domain/timeline/types';
import { COMMANDS, type CommandCtx } from '../../src/features/werkstatt/commands';
import { EASE_LABEL, formatValue, paramDefs } from '../../src/features/werkstatt/EffectControls';
import { matchKey } from '../../src/features/werkstatt/keymap';
import { drawTimeline, layoutRows, viewOf } from '../../src/features/werkstatt/timelineCanvas';
import { resetWerkstattForTests, useWerkstatt } from '../../src/features/werkstatt/uiStore';
import { resetProjectForTests, useProject } from '../../src/state/projectStore';

const k = (t: number, v: number): Keyframe => ({ t, v, ease: 'linear' });
const ctx: CommandCtx = { program: null, source: null, active: () => 'program' };
const store = () => useProject.getState();
const ui = () => useWerkstatt.getState();
const clip = (): Clip => store().seq!.clips.find((c) => c.id === 'v')!;

beforeEach(async () => {
  resetProjectForTests();
  resetWerkstattForTests();
  const p = newFreeProject('Keyframes', PROJECT_FORMATS[0].format, 0, 'p-kf');
  await store().open({ kind: 'free', project: p }, new MockBackend());
  const v: Clip = { id: 'v', trackId: 'V1', kind: 'media', mediaId: 'm', start: 0, duration: 100, sourceIn: 0, linkId: null, gainDb: 0, fadeIn: 0, fadeOut: 0, color: null, title: null };
  store().apply((s) => setParamKeys({ ...s, clips: [v] }, 'v', 'scale', [k(0, 100), k(50, 150), k(99, 120)]));
});
afterEach(() => {
  resetProjectForTests();
  resetWerkstattForTests();
});

describe('Keyframes in der Werkstatt', () => {
  it('⌫ löscht gewählte Keyframes statt des Clips – ein Schritt, ⌘Z holt sie zurück', () => {
    ui().select(['v']);
    ui().selectKeys('v', [{ param: 'scale', t: 50 }]);
    ui().selectKeys('v', [{ param: 'scale', t: 99 }], 'toggle');
    COMMANDS['edit.lift'](ctx);
    expect(clip().keyframes!.scale!.map((x) => x.t)).toEqual([0]);
    expect(store().seq!.clips).toHaveLength(1);
    expect(ui().kfSel).toBeNull();
    store().undo();
    expect(clip().keyframes!.scale!.map((x) => x.t)).toEqual([0, 50, 99]);
    // Ohne Keyframe-Auswahl löscht ⌫ wie bisher den Clip.
    COMMANDS['edit.lift'](ctx);
    expect(store().seq!.clips).toHaveLength(0);
  });
  it('F9 setzt Easy Ease auf die gewählten Keyframes (ein Schritt)', () => {
    expect(matchKey({ key: 'F9', metaKey: false, shiftKey: false, altKey: false, ctrlKey: false })?.command).toBe('keyframe.easyEase');
    ui().selectKeys('v', [{ param: 'scale', t: 0 }, { param: 'scale', t: 50 }]);
    COMMANDS['keyframe.easyEase'](ctx);
    expect(clip().keyframes!.scale!.map((x) => x.ease)).toEqual(['easeInOut', 'easeInOut', 'linear']);
    store().undo();
    expect(clip().keyframes!.scale!.every((x) => x.ease === 'linear')).toBe(true);
  });
  it('Auswahl: ⇧ schaltet um, Abschnitt hebt Keyframes auf, Clip-Auswahl hebt beides auf', () => {
    ui().selectKeys('v', [{ param: 'scale', t: 0 }]);
    ui().selectKeys('v', [{ param: 'scale', t: 0 }], 'toggle');
    expect(ui().kfSel).toBeNull();
    ui().selectKeys('v', [{ param: 'scale', t: 0 }]);
    ui().selectSection({ clipId: 'v', param: 'scale', from: 0, to: 50 });
    expect(ui().kfSel).toBeNull();
    expect(ui().kfSection).not.toBeNull();
    ui().select(['v']);
    expect(ui().kfSection).toBeNull();
  });
  it('Beschriftungen auf Deutsch, Zahlen mit Komma und echtem Minus', () => {
    const d = paramDefs({ width: 1920, height: 1080 });
    expect(d.scale.label).toBe('Skalierung');
    expect(d.rotation.label).toBe('Drehung');
    expect(formatValue(d.scale, 120.46)).toBe('120,5 %');
    expect(formatValue(d.volume, -3)).toBe('−3,0 dB');
    expect(EASE_LABEL.hold).toBe('Halten');
  });
  it('Timeline zeichnet Rauten für Clips mit Keyframes', () => {
    const paths = (withKeys: boolean) => {
      let n = 0;
      const g = new Proxy({} as Record<string, unknown>, {
        get: (_t, prop) => (prop === 'measureText' ? () => ({ width: 10 }) : prop === 'closePath' ? () => n++ : typeof prop === 'string' ? () => undefined : undefined),
        set: () => true,
      }) as unknown as CanvasRenderingContext2D;
      const s = store().seq!;
      const seq = withKeys ? s : { ...s, clips: s.clips.map((c) => ({ ...c, keyframes: undefined })) };
      drawTimeline(g, {
        seq, rows: layoutRows(seq.tracks), view: viewOf(80, 25, 0), width: 800, height: 300, playhead: 0, selection: new Set(), selectedTransition: null,
        names: new Map(), snapAt: null, fontFamily: 'x',
      });
      return n;
    };
    expect(paths(true) - paths(false)).toBe(3);
  });
});
