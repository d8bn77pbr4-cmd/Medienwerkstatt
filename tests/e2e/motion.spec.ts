import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Motion (Phase 2, Teil H) im Mock-Modus mit echtem Canvas (Chromium).
const FIXED = '2026-11-28T12:00:00+01:00';
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.use({ timezoneId: 'Europe/Berlin', locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
});

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const v = (await new AxeBuilder({ page }).withTags(AXE).analyze()).violations;
  return v.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`);
}

/** „Neues Projekt“ → Motion → eigene kleine Komposition (320×180, 25 fps, 1 s, damit das Rendern im Test schnell geht). */
async function createMotion(page: Page, name: string) {
  await page.getByRole('button', { name: 'Neues Projekt' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Neues Projekt' });
  await sheet.getByRole('radio', { name: 'Motion', exact: true }).check();
  await expect(sheet.getByRole('radio', { name: /Bauchbinde · 1920×1080 · 25 fps · 5 s/ })).toBeChecked();
  await sheet.getByRole('radio', { name: 'Eigene Größe' }).check();
  await sheet.getByLabel('Breite (px)').fill('320');
  await sheet.getByLabel('Höhe (px)').fill('180');
  await sheet.getByLabel('Bildrate (fps)').fill('25');
  await sheet.getByLabel('Länge (s)').fill('1');
  await sheet.getByLabel('Name').fill(name);
  await sheet.getByLabel('Name').press('Enter');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('motion-canvas')).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText(/^Gespeichert/, { timeout: 10_000 });
}

test('Motion: Text anlegen, Einblenden, Zeit verschieben, Deckkraft ändert sich, Rendern ruft ffmpeg auf', async ({ page }) => {
  await page.goto('/projekte');
  await createMotion(page, 'Intro Test');

  // Text-Ebene
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Text Text', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('complementary', { name: 'Eigenschaften' })).toBeVisible();
  const opacity = page.getByTestId('motion-prop-opacity');
  await expect(opacity).toHaveValue('100');

  // Animationsvorlage „Einblenden“ ab Bild 0: Deckkraft 0 → 100
  await page.getByRole('button', { name: 'Einblenden' }).click();
  await expect(opacity).toHaveValue('0');
  await expect(page.getByRole('button', { name: /Keyframe Deckkraft bei Bild 0/ })).toBeVisible();

  // Zeit mit der Zeitleiste verschieben: Mitte der Überblendung, dann Ende
  const ruler = page.getByTestId('motion-ruler');
  const box = (await ruler.boundingBox())!;
  await page.mouse.click(box.x + box.width * (6.5 / 25), box.y + box.height / 2);
  const mid = Number(await opacity.inputValue());
  expect(mid).toBeGreaterThan(0);
  expect(mid).toBeLessThan(100);
  await page.keyboard.press('End');
  await expect(opacity).toHaveValue('100');
  await expect(page.getByTestId('motion-time')).toHaveText('0:24');
  await page.keyboard.press('Home');
  await expect(opacity).toHaveValue('0');

  // Kürzel: P zeigt Position, J/K springen zwischen Keyframes, ⌘/ öffnet die Übersicht
  await page.keyboard.press('t');
  await expect(page.getByRole('button', { name: /Stoppuhr Deckkraft \(Text\)/ })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('k');
  await expect(page.getByTestId('motion-time')).toHaveText('0:13');
  await page.keyboard.press('j');
  await expect(page.getByTestId('motion-time')).toHaveText('0:00');
  await page.keyboard.press('Meta+/');
  const keys = page.getByRole('dialog', { name: 'Tastenkürzel – Motion' });
  await expect(keys).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(keys).toHaveCount(0);

  expect(await axe(page)).toEqual([]);

  // Rendern (H.264): ffmpeg wird einmal mit der Bildfolge aufgerufen, die Zwischenbilder sind danach weg
  await page.getByRole('button', { name: 'Rendern …' }).click();
  const sheet = page.getByRole('dialog', { name: 'Rendern' });
  await sheet.getByRole('button', { name: 'Rendern', exact: true }).click();
  await expect(sheet.getByText(/^Fertig:/)).toBeVisible({ timeout: 20_000 });
  const calls = await page.evaluate(() => (window as unknown as { __mwMock: { ffmpegCalls: string[][] } }).__mwMock.ffmpegCalls);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toEqual(expect.arrayContaining(['-framerate', '25', '-f', 'image2', 'libx264', '-frames:v', '25']));
  expect(calls[0].find((a) => a.endsWith('f%06d.png'))).toContain('/Render/frames/');
  expect(calls[0].at(-1)).toMatch(/\/Render\/Intro Test\.mp4$/);
  const left = await page.evaluate(() => (window as unknown as { __mwMock: { filesEndingWith(s: string): string[] } }).__mwMock.filesEndingWith('.png').filter((p) => p.includes('/Render/frames/')));
  expect(left).toEqual([]);
  await expect(sheet.getByRole('button', { name: 'Im Finder zeigen' })).toBeVisible();
  await expect(sheet.getByLabel('In Schnitt-Projekt verwenden …')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Fertig' }).click();

  // ProRes 4444 mit Alpha
  await page.getByRole('button', { name: 'Rendern …' }).click();
  const sheet2 = page.getByRole('dialog', { name: 'Rendern' });
  await sheet2.getByRole('radio', { name: /ProRes 4444/ }).check();
  await sheet2.getByRole('button', { name: 'Rendern', exact: true }).click();
  await expect(sheet2.getByText(/^Fertig:/)).toBeVisible({ timeout: 20_000 });
  const calls2 = await page.evaluate(() => (window as unknown as { __mwMock: { ffmpegCalls: string[][] } }).__mwMock.ffmpegCalls);
  expect(calls2).toHaveLength(2);
  expect(calls2[1].join(' ')).toContain('-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le');
});

test('Motion: Rückgängig, Speichern und Wiederöffnen', async ({ page }) => {
  await page.goto('/projekte');
  await createMotion(page, 'Speichertest');
  await page.getByRole('button', { name: 'Rechteck', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stoppuhr Position X' })).toBeVisible();
  await page.getByRole('button', { name: 'Keyframe Deckkraft bei Zeitindikator' }).click();
  await expect(page.getByRole('button', { name: /Keyframe Deckkraft bei Bild 0/ })).toHaveCount(0);
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Meta+z');
  await expect(page.getByText('Noch keine Ebene')).toBeVisible();
  await page.keyboard.press('Meta+Shift+z');
  await expect(page.getByRole('button', { name: /Rechteck/ }).first()).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText(/^Gespeichert/, { timeout: 10_000 });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Speichertest' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Rechteck/ }).first()).toBeVisible();
});
