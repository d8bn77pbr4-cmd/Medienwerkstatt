import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOTION_TEMPLATES, checkMotionSize, newMotionDoc, newShapeLayer, newTextLayer, sanitizeMotionDoc, setupOf } from '../../src/domain/motion/doc';
import { easeKeys, propAt, setPropAt, shiftLayer, stateAt, toggleKey, toggleStopwatch } from '../../src/domain/motion/eval';
import { FRAME_PATTERN, renderArgs } from '../../src/domain/motion/export';
import { applyPreset, presetFrames, slideDistance } from '../../src/domain/motion/presets';
import type { MotionDoc, TextLayer } from '../../src/domain/motion/types';
import { freeProjectsOf, newMotionProject, appOf } from '../../src/domain/projects';
import { valueAt } from '../../src/domain/timeline/keyframes';

const setup = setupOf(MOTION_TEMPLATES[0], '#000000');
const doc = (): MotionDoc => newMotionDoc(setup);
const text = (): TextLayer => ({ ...newTextLayer(setup, 'l1'), text: 'Hallo Welt' });

describe('Motion: Dokument', () => {
  it('Vorlagen: Bauchbinde, Intro, Story', () => {
    expect(MOTION_TEMPLATES.map((t) => `${t.id}:${t.width}x${t.height}@${t.fps}/${t.seconds}s`)).toEqual(['bauchbinde:1920x1080@25/5s', 'intro:1920x1080@25/10s', 'story:1080x1920@30/10s']);
    expect(setup).toEqual({ width: 1920, height: 1080, fps: 25, durationFrames: 125, background: '#000000' });
  });

  it('eigene Größe, Bildrate und Länge werden geprüft', () => {
    expect(checkMotionSize(1280, 720, 30, 4).ok).toBe(true);
    for (const bad of [[0, 720, 30, 4], [1280.5, 720, 30, 4], [9000, 720, 30, 4], [1280, 720, 0, 4], [1280, 720, 200, 4], [1280, 720, 30, 0], [1280, 720, 30, 100000]]) {
      expect(checkMotionSize(bad[0], bad[1], bad[2], bad[3]).ok, bad.join()).toBe(false);
    }
  });

  it('Validierung: gültiges Dokument bleibt, Unbrauchbares wird abgelehnt oder bereinigt', () => {
    const d = doc();
    const full = { ...d, layers: [text(), newShapeLayer(setup, 'l2', 'ellipse')] };
    expect(sanitizeMotionDoc(JSON.parse(JSON.stringify(full)))).toEqual(full);
    expect(sanitizeMotionDoc(null)).toBeNull();
    expect(sanitizeMotionDoc({ ...d, version: 2 })).toBeNull();
    expect(sanitizeMotionDoc({ ...d, fps: 0 })).toBeNull();
    expect(sanitizeMotionDoc({ ...d, layers: 'x' })).toBeNull();
    // Ebenen: falsche Art, Pfad als ID, Bild außerhalb von Bilder/ und doppelte IDs fallen weg.
    const messy = {
      ...d,
      layers: [
        { ...text(), id: '../x' },
        { ...text(), kind: 'video' },
        { id: 'i1', kind: 'image', file: '../../etc/passwd', w: 1, h: 1 },
        { id: 'i2', kind: 'image', file: 'Bilder/i2.png', w: 10, h: 10 },
        text(),
        text(),
      ],
    };
    expect(sanitizeMotionDoc(messy)?.layers.map((l) => l.id)).toEqual(['i2', 'l1']);
  });

  it('Bereinigung klemmt Werte und sortiert Keyframes', () => {
    const l = { ...text(), props: { ...text().props, opacity: 500 }, keyframes: { opacity: [{ t: 10, v: 50, ease: 'linear' }, { t: 2, v: 150, ease: 'bogus' }, { t: 2, v: 0, ease: 'linear' }, { t: -1, v: 1, ease: 'linear' }] }, inFrame: 500, outFrame: 3 };
    const out = sanitizeMotionDoc({ ...doc(), layers: [l] })!.layers[0];
    expect(out.props.opacity).toBe(100);
    expect(out.keyframes.opacity).toEqual([{ t: 2, v: 0, ease: 'linear' }, { t: 10, v: 50, ease: 'linear' }]);
    expect(out.inFrame).toBe(124);
    expect(out.outFrame).toBe(125);
  });

  it('Projekteinträge: Motion wird geladen, kaputte Einstellungen fallen weg', () => {
    const p = newMotionProject('Intro', setup, 1, 'p-1');
    expect(appOf(p)).toBe('motion');
    expect(freeProjectsOf(JSON.parse(JSON.stringify([p, { ...p, id: 'p-2', motion: { width: 0 } }]))).map((x) => x.id)).toEqual(['p-1']);
  });
});

describe('Motion: Ebene zur Zeit t', () => {
  it('ohne Keyframes gelten die statischen Werte, mit Keyframes die Kurve von valueAt', () => {
    const l = setPropAt(text(), 'opacity', 30, 0);
    expect(propAt(l, 'opacity', 7)).toBe(30);
    const a = toggleStopwatch(l, 'opacity', 0);
    const b = setPropAt(setPropAt(a, 'opacity', 0, 0), 'opacity', 100, 10);
    expect(b.keyframes.opacity).toEqual([{ t: 0, v: 0, ease: 'linear' }, { t: 10, v: 100, ease: 'linear' }]);
    for (const t of [0, 2.5, 5, 10, 20]) expect(propAt(b, 'opacity', t)).toBe(valueAt(b.keyframes.opacity, t, 30));
    expect(stateAt(b, 5).opacity).toBe(50);
    expect(stateAt(b, 5).posX).toBe(960);
  });

  it('Stoppuhr aus behält den aktuellen Wert, Raute schaltet einen Keyframe', () => {
    let l = setPropAt(toggleStopwatch(text(), 'rotation', 0), 'rotation', 90, 10);
    expect(l.keyframes.rotation).toHaveLength(2);
    l = toggleStopwatch(l, 'rotation', 10);
    expect(l.keyframes.rotation).toBeUndefined();
    expect(l.props.rotation).toBe(90);
    l = toggleKey(l, 'opacity', 5);
    expect(l.keyframes.opacity).toEqual([{ t: 5, v: 100, ease: 'linear' }]);
    expect(toggleKey(l, 'opacity', 5).keyframes.opacity).toBeUndefined();
  });

  it('F9 setzt Easy Ease; Verschieben nimmt Keyframes mit und bleibt im Rahmen', () => {
    const l = setPropAt(setPropAt(toggleStopwatch(text(), 'opacity', 0), 'opacity', 0, 0), 'opacity', 100, 10);
    expect(easeKeys(l, [0, 10]).keyframes.opacity!.map((k) => k.ease)).toEqual(['easeInOut', 'easeInOut']);
    const m = shiftLayer({ ...l, inFrame: 5, outFrame: 20 }, 1000, 125);
    expect(m).toMatchObject({ inFrame: 110, outFrame: 125 });
    expect(m.keyframes.opacity!.map((k) => k.t)).toEqual([105, 115]);
    expect(shiftLayer({ ...l, inFrame: 5 }, -50, 125).inFrame).toBe(0);
  });
});

describe('Motion: Animationsvorlagen', () => {
  const d = { fps: 25, width: 1920, height: 1080 };
  const kfs = (l: ReturnType<typeof applyPreset>, p: 'opacity' | 'posY' | 'posX' | 'scale' | 'chars') => l!.keyframes[p]!.map((k) => [k.t, k.v]);
  const n = presetFrames(25);

  it('Einblenden: Deckkraft 0 → Wert ab dem Zeitindikator', () => {
    expect(n).toBe(13);
    const l = applyPreset(text(), 'einblenden', 10, d);
    expect(kfs(l, 'opacity')).toEqual([[10, 0], [10 + n, 100]]);
    expect(l!.keyframes.opacity!.every((k) => k.ease === 'easeInOut')).toBe(true);
    expect(valueAt(l!.keyframes.opacity, 10, 100)).toBe(0);
    expect(valueAt(l!.keyframes.opacity, 10 + n, 100)).toBe(100);
  });
  it('Ausblenden: Wert → 0', () => {
    expect(kfs(applyPreset(setPropAt(text(), 'opacity', 80, 0), 'ausblenden', 20, d), 'opacity')).toEqual([[20, 80], [20 + n, 0]]);
  });
  it('Hochschieben: 80 px tiefer → Position, dazu einblenden', () => {
    const l = applyPreset(text(), 'hochschieben', 0, d);
    expect(kfs(l, 'posY')).toEqual([[0, 620], [n, 540]]);
    expect(kfs(l, 'opacity')).toEqual([[0, 0], [n, 100]]);
  });
  it('Hereinzoomen: Skalierung 0 → Wert, dazu einblenden', () => {
    const l = applyPreset(setPropAt(text(), 'scale', 150, 0), 'hereinzoomen', 5, d);
    expect(kfs(l, 'scale')).toEqual([[5, 0], [5 + n, 150]]);
    expect(kfs(l, 'opacity')).toEqual([[5, 0], [5 + n, 100]]);
  });
  it('Schreibmaschine: Zeichen 0 → 100 %, nur bei Text; Dauer folgt der Textlänge', () => {
    const l = applyPreset(text(), 'schreibmaschine', 0, d);
    expect(kfs(l, 'chars')).toEqual([[0, 0], [Math.round(10 * (25 / 12)), 100]]);
    expect(l!.keyframes.chars!.every((k) => k.ease === 'easeInOut')).toBe(false);
    expect(applyPreset(newShapeLayer(setup, 's', 'rect'), 'schreibmaschine', 0, d)).toBeNull();
  });
  it('Bauchbinde rein/raus: Position X aus bzw. nach links, 60 % der Breite', () => {
    expect(slideDistance(d)).toBe(1152);
    expect(kfs(applyPreset(text(), 'bauchbindeRein', 0, d), 'posX')).toEqual([[0, 960 - 1152], [n, 960]]);
    expect(kfs(applyPreset(text(), 'bauchbindeRaus', 50, d), 'posX')).toEqual([[50, 960], [50 + n, 960 - 1152]]);
  });
  it('vorhandene Keyframes an anderen Zeiten bleiben', () => {
    const base = applyPreset(text(), 'einblenden', 0, d)!;
    const both = applyPreset(base, 'ausblenden', 100, d)!;
    expect(both.keyframes.opacity!.map((k) => k.t)).toEqual([0, n, 100, 100 + n]);
  });
});

describe('Motion: Rendern (ffmpeg-Aufruf)', () => {
  const allow = JSON.parse(readFileSync('src-tauri/ffmpeg-options.json', 'utf8')) as { flags: string[]; valueOptions: string[]; filters: string[] };
  const dir = '/Users/x/Movies/Medienwerkstatt/P_Intro';
  const check = (args: string[]) => {
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.startsWith('-')) continue;
      if (allow.flags.includes(a)) continue;
      expect(allow.valueOptions, a).toContain(a.slice(1).split(':')[0]);
      i++;
    }
  };

  it('H.264: Bildfolge als image2-Eingabe unter dem Projekt, nur erlaubte Optionen und Filter', () => {
    const args = renderArgs({ dir, fps: 25, frames: 125, format: 'mp4', out: `${dir}/Render/Intro.mp4` });
    check(args);
    expect(args).toContain('libx264');
    expect(args.slice(args.indexOf('-f'), args.indexOf('-f') + 4)).toEqual(['-f', 'image2', '-i', `${dir}/Render/frames/${FRAME_PATTERN}`]);
    expect(args[args.indexOf('-vf') + 1].split('=')[0]).toBe('scale');
    expect(allow.filters).toContain('scale');
    expect(args.at(-1)).toBe(`${dir}/Render/Intro.mp4`);
  });

  it('ProRes 4444 mit Alpha: prores_ks, Profil 4444, yuva444p10le', () => {
    const args = renderArgs({ dir, fps: 30, frames: 300, format: 'prores', out: `${dir}/Render/Intro.mov` });
    check(args);
    expect(args.join(' ')).toContain('-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le');
    expect(args).toContain('300');
  });
});

describe('Motion: Versionen enthalten die Bilder', () => {
  it('Sicherungsversion trägt Dokument und Bild; Lesen liefert beides', async () => {
    const { MockBackend } = await import('../../src/backend/MockBackend');
    const b = new MockBackend();
    const dir = '/mock/Motion-Versionstest';
    const layer = { ...newTextLayer(setup, 'img1'), kind: 'image' as const, file: 'Bilder/img1.png', w: 10, h: 10 };
    const withImage = { ...doc(), layers: [layer as never] };
    await b.writeFile(dir, 'Bilder/img1.png', new Uint8Array([137, 80, 78, 71]));
    await b.saveMotion(dir, withImage);
    await b.saveMotionVersion(dir, '2026-11-28 10-00-00.json');
    const v = await b.restoreMotionVersion(dir, '2026-11-28 10-00-00.json');
    expect(v.doc.layers.map((l) => l.id)).toEqual(['img1']);
    expect(Object.keys(v.images)).toEqual(['Bilder/img1.png']);
    expect(v.images['Bilder/img1.png']).toBe('iVBORw==');
  });
});
