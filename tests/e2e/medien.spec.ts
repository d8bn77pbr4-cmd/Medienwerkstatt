import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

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
