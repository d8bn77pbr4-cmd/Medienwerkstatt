import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_PX_PER_SEC, ROW_H, RULER_H, frameToX, viewOf } from '../../src/features/werkstatt/timelineCanvas';

// Feste Uhr wie in werkstatt.spec.ts: Auftrag #1 (Seed e2e-film) ist ein Video-Auftrag, 1920×1080 bei 25 fps.
const FIXED = '2026-11-23T12:00:00+01:00';
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.use({ timezoneId: 'Europe/Berlin', locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
});

const bin = (page: Page) => page.getByRole('region', { name: 'Medienbibliothek' });
const binItem = (page: Page, name: string) => bin(page).getByRole('listitem').filter({ has: page.getByRole('button', { name, exact: true }) });

/** Auftrag #1 öffnen; `query` hängt Mock-Schalter an (z. B. `medien=mit-bild`). */
async function openWerkstatt(page: Page, query = '') {
  await page.goto(`/auftraege/A01?seed=e2e-film${query ? `&${query}` : ''}`);
  await page.getByRole('button', { name: 'In der Werkstatt öffnen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Auftrag #1');
}

async function importAll(page: Page) {
  await bin(page).getByRole('button', { name: 'Importieren' }).click();
  await expect(bin(page).getByRole('button', { name: 'e2e-clip.webm', exact: true })).toBeVisible();
}

test('Medienart als Abzeichen: Video mit Dauer, Bild als „Standbild“', async ({ page }) => {
  await openWerkstatt(page, 'medien=mit-bild');
  await importAll(page);
  const video = binItem(page, 'e2e-clip.webm');
  await expect(video.getByTestId('media-kind')).toHaveText('Video');
  await expect(video).toContainText('0:05');
  await expect(video).toContainText('1280×720 · 25 fps');
  const still = binItem(page, 'frame.png');
  await expect(still.getByTestId('media-kind')).toHaveText('Bild');
  await expect(still).toContainText('Standbild');
  await expect(still).not.toContainText('0:00');
  // Text, nicht nur Farbe: die Art ist ausgeschrieben und hat einen sichtbaren Rahmen.
  await expect(still.getByTestId('media-kind')).toHaveCSS('border-top-style', 'solid');
});

test('Medien-Info: per Knopf und per ⌘I auf dem gewählten Medium, Fokus im Blatt, Esc schließt', async ({ page }) => {
  await openWerkstatt(page, 'medien=mit-bild');
  await importAll(page);
  const infoBtn = bin(page).getByRole('button', { name: 'Medien-Info zu e2e-clip.webm' });
  await infoBtn.click();
  const sheet = page.getByRole('dialog', { name: 'Medien-Info' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Medien-Info schließen' })).toBeFocused();
  const row = (term: string) => sheet.locator('.mi-facts > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${term}$`) }) }).locator('dd');
  await expect(row('Art')).toHaveText('Video');
  await expect(row('Container/Format')).toContainText('Matroska/WebM');
  await expect(row('Videocodec')).toContainText('VP9');
  await expect(row('Audiocodec')).toContainText('Opus');
  await expect(row('Auflösung')).toHaveText('1280×720');
  await expect(row('Bildrate')).toHaveText('25 fps');
  await expect(row('Dauer')).toHaveText('0:05 (5 s)');
  await expect(row('Drehung')).toHaveText('keine');
  await expect(row('Original-Pfad')).toContainText('/fixtures/e2e-clip.webm');
  await expect(row('Proxy')).toHaveText(/^(nein|wartet auf Erstellung|wird erstellt \(\d+ %\))$/);
  const v = (await new AxeBuilder({ page }).withTags(AXE).analyze()).violations;
  expect(v.map((x) => x.id)).toEqual([]);
  // Tab bleibt im Blatt.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(sheet.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(infoBtn).toBeFocused();

  // ⌘I zeigt die Info des gewählten Mediums (Auswahl per Klick auf den Namen).
  await bin(page).getByRole('button', { name: 'frame.png', exact: true }).click();
  await expect(binItem(page, 'frame.png')).toHaveClass(/is-selected/);
  await page.keyboard.press('Meta+i');
  await expect(sheet).toBeVisible();
  await expect(row('Art')).toHaveText('Bild (Standbild)');
  await expect(row('Container/Format')).toHaveText('Einzelbild (PNG)png_pipe');
  await expect(row('Dauer')).toHaveText('Standbild (wird mit 5 s eingefügt)');
  await expect(row('Proxy')).toHaveText('nicht nötig');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

// ---------------------------------------------------------------- Drag & Drop

const FPS = 25;
const VIEW = viewOf(DEFAULT_PX_PER_SEC, FPS, 0);
const Y_V1 = RULER_H + ROW_H.video * 1.5;
const clipList = (page: Page) => page.getByRole('list', { name: 'Clips in der Timeline' }).getByRole('button');
const clip = (page: Page, label: string) => page.getByRole('button', { name: label, exact: true });
const seqLength = (page: Page) => page.getByTestId('seq-length');
const dragHandle = (page: Page, name: string) => binItem(page, name).getByTestId('bin-drag');

/** Punkt in der Timeline bei Bild `frame` auf Höhe `y` (Seitenkoordinaten). */
async function timelinePoint(page: Page, frame: number, y = Y_V1) {
  const box = await page.getByTestId('timeline-canvas').boundingBox();
  if (!box) throw new Error('keine Timeline');
  return { x: box.x + frameToX(frame, VIEW), y: box.y + y };
}

/** Ziehen per Maus (HTML5 in Chromium bzw. Zeiger-Weg): greifen, in Schritten zum Ziel, optional ⌘ dazu; `check` läuft vor dem Loslassen. */
async function dragMedia(page: Page, name: string, to: { x: number; y: number }, o: { meta?: boolean; check?: () => Promise<void> } = {}) {
  const from = await dragHandle(page, name).boundingBox();
  if (!from) throw new Error('kein Medium');
  await page.mouse.move(from.x + 40, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 20, { steps: 3 });
  if (o.meta) await page.keyboard.down('Meta');
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await o.check?.();
  await page.mouse.up();
  if (o.meta) await page.keyboard.up('Meta');
}

for (const way of ['html5', 'zeiger'] as const) {
  const query = way === 'zeiger' ? 'dnd=zeiger' : '';

  test(`Bibliothek → Timeline (${way}): Überschreiben an Spur und Zeit, Hinweis mit Tastatur-Weg, ein Schritt Rückgängig`, async ({ page }) => {
    await openWerkstatt(page, query);
    await importAll(page);
    await expect(clipList(page)).toHaveCount(0);
    await dragMedia(page, 'e2e-clip.webm', await timelinePoint(page, 2 * FPS), {
      check: async () => {
        const hint = page.getByTestId('drop-hint');
        await expect(hint).toContainText('Überschreiben · V1 + A1 · 00:00:02:00');
        await expect(hint).toContainText('⌘ beim Loslassen: Einfügen');
        await expect(hint).toContainText('Tastatur: „,“ Einfügen, „.“ Überschreiben');
        if (way === 'zeiger') await expect(page.locator('.mw-drag-ghost')).toHaveText('e2e-clip.webm');
      },
    });
    await expect(page.getByTestId('drop-hint')).toHaveCount(0);
    await expect(page.locator('.mw-drag-ghost')).toHaveCount(0);
    await expect(clipList(page)).toHaveCount(2);
    await expect(clip(page, 'V1 · e2e-clip.webm · 00:00:02:00 bis 00:00:07:00')).toBeAttached();
    await expect(clip(page, 'A1 · e2e-clip.webm · 00:00:02:00 bis 00:00:07:00')).toBeAttached();
    await expect(seqLength(page)).toHaveText('00:00:07:00');
    // Bild und Ton sind verknüpft: Auswahl des Bildes wählt den Ton mit.
    await clip(page, 'V1 · e2e-clip.webm · 00:00:02:00 bis 00:00:07:00').focus();
    await page.keyboard.press('Enter');
    await expect(clip(page, 'A1 · e2e-clip.webm · 00:00:02:00 bis 00:00:07:00')).toHaveAttribute('aria-pressed', 'true');

    await page.keyboard.press('Meta+z');
    await expect(clipList(page)).toHaveCount(0);
    await page.keyboard.press('Meta+Shift+z');
    await expect(clipList(page)).toHaveCount(2);
  });

  test(`Bibliothek → Timeline mit ⌘ (${way}): Einfügen schiebt Späteres nach rechts`, async ({ page }) => {
    await openWerkstatt(page, query);
    await importAll(page);
    await bin(page).getByRole('button', { name: 'e2e-clip.webm', exact: true }).dblclick();
    await page.keyboard.press(',');
    await expect(seqLength(page)).toHaveText('00:00:05:00');
    await dragMedia(page, 'e2e-clip2.webm', await timelinePoint(page, 1 * FPS), {
      meta: true,
      check: async () => {
        await expect(page.getByTestId('drop-hint')).toContainText('Einfügen · V1 + A1 · 00:00:01:00');
        await expect(page.getByTestId('drop-hint')).toContainText('Späteres rückt nach rechts');
      },
    });
    await expect(seqLength(page)).toHaveText('00:00:10:00');
    await expect(clip(page, 'V1 · e2e-clip.webm · 00:00:00:00 bis 00:00:01:00')).toBeAttached();
    await expect(clip(page, 'V1 · e2e-clip2.webm · 00:00:01:00 bis 00:00:06:00')).toBeAttached();
    await expect(clip(page, 'V1 · e2e-clip.webm · 00:00:06:00 bis 00:00:10:00')).toBeAttached();
    await expect(clip(page, 'A1 · e2e-clip2.webm · 00:00:01:00 bis 00:00:06:00')).toBeAttached();
    // Ein Schritt zurück: wieder nur der erste Clip, ungeteilt.
    await page.keyboard.press('Meta+z');
    await expect(seqLength(page)).toHaveText('00:00:05:00');
    await expect(clipList(page)).toHaveCount(2);
  });

  test(`Bibliothek → Quell-Monitor (${way}): lädt wie ein Doppelklick`, async ({ page }) => {
    await openWerkstatt(page, query);
    await importAll(page);
    const source = page.getByRole('region', { name: 'Quelle-Monitor' });
    await expect(source).not.toContainText('e2e-clip2.webm');
    const box = await page.getByTestId('source-drop').boundingBox();
    if (!box) throw new Error('kein Quell-Monitor');
    await dragMedia(page, 'e2e-clip2.webm', { x: box.x + box.width / 2, y: box.y + box.height / 2 }, {
      check: async () => {
        await expect(page.getByTestId('source-drop')).toHaveClass(/is-drop/);
      },
    });
    await expect(source).toContainText('e2e-clip2.webm');
    await expect(binItem(page, 'e2e-clip2.webm')).toHaveClass(/is-loaded/);
    await expect(page.getByTestId('source-drop')).not.toHaveClass(/is-drop/);
    // Danach wirkt „,“ wie gewohnt.
    await page.keyboard.press(',');
    await expect(clip(page, 'V1 · e2e-clip2.webm · 00:00:00:00 bis 00:00:05:00')).toBeAttached();
  });
}

test('Ablegen auf einer gesperrten Spur oder im Lineal wird abgelehnt', async ({ page }) => {
  await openWerkstatt(page);
  await importAll(page);
  await page.getByRole('button', { name: 'V1 sperren' }).click();
  await dragMedia(page, 'e2e-clip.webm', await timelinePoint(page, 2 * FPS), {
    check: async () => {
      await expect(page.getByTestId('drop-hint')).toHaveCount(0);
    },
  });
  await dragMedia(page, 'e2e-clip.webm', await timelinePoint(page, 2 * FPS, RULER_H / 2));
  await expect(clipList(page)).toHaveCount(0);
});
