import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newSequence } from '../../src/domain/timeline/sequence';
import type { Clip, MediaItem } from '../../src/domain/timeline/types';

vi.mock('../../src/features/werkstatt/glPreview', () => ({
  IDLE_MS: 30_000,
  CanvasPreview: class {},
  createPreview: () => ({ colorSupported: true, blocked: false, onUnrecoverable: null, onRestored: null, draw() {}, prune() {}, dispose() {} }),
}));

const { LOAD_TIMEOUT_MS, PlaybackEngine, SourceEngine } = await import('../../src/features/werkstatt/playback');

const FPS = 25;
let rafCb: ((t: number) => void) | null = null;
/** Alle `<video>`, die der Motor anlegt, in Reihenfolge. */
let videos: HTMLVideoElement[] = [];

const media = (o: Partial<MediaItem> = {}): MediaItem => ({
  id: 'm1', name: 'IMG_0042.MOV', path: '/p/Medien/IMG_0042.MOV', proxyPath: null, shotSize: null,
  kind: 'video', durationSec: 10, width: 1920, height: 1080, fps: 25, hasAudio: false, hdr: false,
  videoCodec: 'hevc', audioCodec: null, rotation: 0, ...o,
});

/** Programm mit einem Clip des Mediums über 10 s; `list` ist die (veränderliche) Medienliste des Projekts. */
function setup(list: MediaItem[]) {
  const seq = newSequence({ width: 1920, height: 1080, fps: FPS, name: 't' }, () => 't');
  const clip: Clip = { id: 'c', trackId: 'V1', kind: 'media', mediaId: 'm1', start: 0, duration: 250, sourceIn: 0, linkId: null, gainDb: 0, fadeIn: 0, fadeOut: 0, color: null, title: null };
  seq.clips = [clip];
  const engine = new PlaybackEngine({ mediaUrl: (p: string) => `asset://${p}` } as never, () => seq, () => list, document.createElement('canvas'));
  return engine;
}
/** Ein Takt des Browsers: der Motor zeichnet (und legt dabei Elemente an). */
function tick() {
  const cb = rafCb;
  rafCb = null;
  cb?.(0);
}
/** Lässt das Element mit einem MediaError scheitern (wie WKWebView bei einem Codec, den es nicht kann). */
function failWith(v: HTMLVideoElement, code: number) {
  Object.defineProperty(v, 'error', { configurable: true, value: { code } });
  v.dispatchEvent(new Event('error'));
}

beforeEach(() => {
  rafCb = null;
  videos = [];
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => ((rafCb = cb), 1));
  vi.stubGlobal('cancelAnimationFrame', () => (rafCb = null));
  // jsdom spielt nichts ab: Medienmethoden stilllegen, angelegte Videos mitschreiben.
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
    const el = create(tag, o);
    if (tag === 'video') videos.push(el as HTMLVideoElement);
    return el;
  }) as typeof document.createElement);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Vorschau-Rückfall auf den Proxy', () => {
  it('legt das Vorschau-Video stumm, inline und mit preload=auto an (Ton läuft über WebAudio)', () => {
    const e = setup([media()]);
    e.invalidate();
    tick();
    expect(videos).toHaveLength(1);
    const v = videos[0];
    expect(v.muted && v.defaultMuted && v.playsInline).toBe(true);
    expect(v.preload).toBe('auto');
    expect(v.getAttribute('src')).toBe('asset:///p/Medien/IMG_0042.MOV');
    e.dispose();
  });

  it('MediaError SRC_NOT_SUPPORTED: fordert den Proxy an, zeigt den Hinweis und wechselt auf den Proxy', async () => {
    const list = [media()];
    const e = setup(list);
    let resolve: (ok: boolean) => void = () => undefined;
    const need = vi.fn(() => new Promise<boolean>((r) => (resolve = r)));
    e.onNeedProxy = need;
    e.invalidate();
    tick();
    failWith(videos[0], 4);
    expect(need).toHaveBeenCalledTimes(1);
    expect(need.mock.calls[0]).toEqual([list[0]]);
    tick();
    expect(e.notice).toEqual({ tone: 'info', text: 'Original lässt sich hier nicht abspielen – Proxy wird erstellt …' });

    // Die Warteschlange liefert den Proxy: Das Projekt kennt ihn, der Motor zeigt ihn.
    list[0] = { ...list[0], proxyPath: '/p/Proxies/m1.mp4' };
    resolve(true);
    await Promise.resolve();
    tick();
    expect(videos).toHaveLength(2);
    expect(videos[1].getAttribute('src')).toBe('asset:///p/Proxies/m1.mp4');
    expect(videos[0].hasAttribute('src')).toBe(false); // Original freigegeben
    expect(e.notice).toEqual({ tone: 'info', text: 'Vorschau nutzt Proxy (Original lässt sich hier nicht abspielen)' });

    // Ein zweiter Fehler des freigegebenen Originals zählt nicht mehr; Anforderung nur einmal.
    failWith(videos[0], 4);
    expect(need).toHaveBeenCalledTimes(1);

    // Scheitert auch der Proxy: klare Meldung mit Dateinamen statt stummem Standbild.
    failWith(videos[1], 3);
    tick();
    expect(e.notice).toEqual({ tone: 'error', text: 'Vorschau nicht möglich: „IMG_0042.MOV“ spielt weder im Original noch als Proxy.' });
    e.dispose();
  });

  it('kein loadeddata nach LOAD_TIMEOUT_MS: Rückfall; lädt das Original doch noch, ist der Hinweis wieder weg', () => {
    const e = setup([media()]);
    const need = vi.fn(() => new Promise<boolean>(() => undefined));
    e.onNeedProxy = need;
    e.invalidate();
    tick();
    vi.advanceTimersByTime(LOAD_TIMEOUT_MS - 1);
    expect(need).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(need).toHaveBeenCalledTimes(1);
    tick();
    expect(e.notice?.tone).toBe('info');
    videos[0].dispatchEvent(new Event('loadeddata'));
    tick();
    expect(e.notice).toBeNull();
    e.dispose();
  });

  it('loadeddata rechtzeitig: kein Rückfall; Abbruch (MEDIA_ERR_ABORTED) zählt nicht als Fehler', () => {
    const e = setup([media()]);
    const need = vi.fn(() => Promise.resolve(true));
    e.onNeedProxy = need;
    e.invalidate();
    tick();
    failWith(videos[0], 1);
    videos[0].dispatchEvent(new Event('loadeddata'));
    vi.advanceTimersByTime(LOAD_TIMEOUT_MS * 2);
    tick();
    expect(need).not.toHaveBeenCalled();
    expect(e.notice).toBeNull();
    e.dispose();
  });

  it('Proxy lässt sich nicht erstellen: Fehlermeldung mit Dateinamen', async () => {
    const e = setup([media()]);
    e.onNeedProxy = () => Promise.resolve(false);
    e.invalidate();
    tick();
    failWith(videos[0], 4);
    await Promise.resolve();
    tick();
    expect(e.notice).toEqual({ tone: 'error', text: 'Vorschau nicht möglich: „IMG_0042.MOV“ spielt hier nicht, und der Proxy ließ sich nicht erstellen.' });
    e.dispose();
  });

  it('mit Proxy lädt die Vorschau gleich den Proxy; spielt er nicht, versucht sie das Original', () => {
    const e = setup([media({ proxyPath: '/p/Proxies/m1.mp4' })]);
    const need = vi.fn(() => Promise.resolve(true));
    e.onNeedProxy = need;
    e.invalidate();
    tick();
    expect(videos.map((v) => v.getAttribute('src'))).toEqual(['asset:///p/Proxies/m1.mp4']);
    vi.advanceTimersByTime(LOAD_TIMEOUT_MS);
    tick();
    expect(videos[1].getAttribute('src')).toBe('asset:///p/Medien/IMG_0042.MOV');
    expect(e.notice).toEqual({ tone: 'info', text: 'Proxy lässt sich nicht abspielen – Vorschau nutzt das Original' });
    failWith(videos[1], 4);
    tick();
    // Es gibt schon einen Proxy: kein neuer Auftrag, sondern die klare Meldung.
    expect(need).not.toHaveBeenCalled();
    expect(e.notice?.text).toBe('Vorschau nicht möglich: „IMG_0042.MOV“ spielt weder im Original noch als Proxy.');
    e.dispose();
  });

  it('Quell-Monitor übernimmt den fertigen Proxy über refresh (Marken und Position bleiben)', async () => {
    const holder = { seq: null, item: null };
    const s = new SourceEngine({ mediaUrl: (p: string) => `asset://${p}` } as never, document.createElement('canvas'), holder);
    let resolve: (ok: boolean) => void = () => undefined;
    s.onNeedProxy = () => new Promise<boolean>((r) => (resolve = r));
    s.load(media());
    s.setIn(10);
    tick();
    failWith(videos[0], 4);
    resolve(true);
    await Promise.resolve();
    s.refresh(media({ proxyPath: '/p/Proxies/m1.mp4' }));
    tick();
    expect(videos[videos.length - 1].getAttribute('src')).toBe('asset:///p/Proxies/m1.mp4');
    expect(s.inPoint).toBe(10);
    expect(s.notice?.text).toBe('Vorschau nutzt Proxy (Original lässt sich hier nicht abspielen)');
    s.dispose();
  });
});
