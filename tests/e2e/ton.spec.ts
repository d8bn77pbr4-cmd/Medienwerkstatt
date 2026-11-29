import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Ton (Phase 2, Teil I) im Mock-Modus mit echtem Canvas und Web Audio (Chromium). Der Mock legt ffmpeg-Ausgaben als WAV an.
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
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __mwMock: { ffmpegCalls: string[][] } }).__mwMock.ffmpegCalls);

async function createTon(page: Page, name: string) {
  await page.getByRole('button', { name: 'Neues Projekt' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Neues Projekt' });
  await sheet.getByRole('radio', { name: 'Ton', exact: true }).check();
  await sheet.getByLabel('Name').fill(name);
  await sheet.getByLabel('Name').press('Enter');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

test('Ton: Datei öffnen, Bereich wählen, Ausblenden, Rückgängig, EQ anwenden, Exportieren', async ({ page }) => {
  await page.goto('/projekte');
  await createTon(page, 'Podcast Test');
  await expect(page.getByText('Öffne eine Audio- oder Videodatei.')).toBeVisible();
  expect(await axe(page)).toEqual([]);

  // Datei öffnen: der Ton wird als WAV nach Bearbeitung/ gezogen (ffmpeg), die Wellenform erscheint
  await page.getByRole('button', { name: 'Datei öffnen …' }).last().click();
  const canvas = page.getByTestId('ton-canvas');
  await expect(canvas).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('save-status')).toHaveText(/^Gespeichert/, { timeout: 10_000 });
  expect((await calls(page))[0].join(' ')).toMatch(/-vn -map 0:a:0 -c:a pcm_f32le \/.*\/Bearbeitung\/original-[0-9a-f]{8}\.wav$/);
  await expect(page.getByRole('listitem').filter({ hasText: 'Original' })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByTestId('ton-analyse')).toContainText('−14,0 LUFS');

  // Bereich ziehen (Mitte der Wellenform), Ausblenden
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('ton-selection')).toHaveText(/^Auswahl 0:00,50 – 0:01,50$/);
  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Ausblenden (linear)' })).toHaveAttribute('aria-current', 'step');
  expect(await axe(page)).toEqual([]);

  // Rückgängig geht zum Original zurück, Wiederholen wieder vor
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Original' })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('button', { name: 'Wiederholen', exact: true })).toBeEnabled();
  await page.keyboard.press('Meta+Shift+z');
  await expect(page.getByRole('listitem').filter({ hasText: 'Ausblenden (linear)' })).toHaveAttribute('aria-current', 'step');
  await page.keyboard.press('Meta+z');
  await expect(page.getByRole('listitem').filter({ hasText: 'Original' })).toHaveAttribute('aria-current', 'step');

  // Kürzel: M setzt eine Marke, = zoomt, Leertaste spielt und hält an
  await page.keyboard.press('m');
  await expect(page.getByLabel(/^Name der Marke bei/)).toHaveValue('Marke 1');
  await page.keyboard.press('=');
  await page.keyboard.press('Meta+0');
  await page.keyboard.press(' ');
  await expect(page.getByRole('button', { name: 'Anhalten' })).toBeVisible();
  await page.keyboard.press(' ');
  await expect(page.getByRole('button', { name: 'Abspielen' })).toBeVisible();
  await page.keyboard.press('Meta+/');
  const keys = page.getByRole('dialog', { name: 'Tastenkürzel – Ton' });
  await expect(keys).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(keys).toHaveCount(0);

  // Effekte → Parametrischer EQ → Anwenden: runFfmpeg bekommt die Filterkette
  const before = (await calls(page)).length;
  await page.getByRole('button', { name: 'Effekte' }).click();
  await page.getByRole('menuitem', { name: /Parametrischer EQ/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Parametrischer EQ' });
  await dlg.getByRole('group', { name: 'Mitten' }).getByLabel('Pegel').fill('3');
  expect(await axe(page)).toEqual([]);
  await dlg.getByRole('button', { name: 'Vorschau' }).click();
  await expect(dlg.getByRole('button', { name: 'Vorschau' })).toBeEnabled({ timeout: 10_000 });
  await dlg.getByRole('button', { name: 'Anwenden' }).click();
  await expect(dlg).toHaveCount(0, { timeout: 10_000 });
  const all = await calls(page);
  // Vorschau: Bereich (5 s) und Filter; Anwenden: Filter über die ganze Datei
  expect(all.length).toBe(before + 3);
  expect(all[before]).toEqual(expect.arrayContaining(['-ss', '0', '-t', '2']));
  const af = all[all.length - 1][all[all.length - 1].indexOf('-af') + 1];
  expect(af).toBe('highpass=f=80,equalizer=f=1000:t=q:w=1:g=3');
  expect(all[before + 1][all[before + 1].indexOf('-af') + 1]).toBe(af);
  await expect(page.getByRole('listitem').filter({ hasText: 'Parametrischer EQ' })).toHaveAttribute('aria-current', 'step');

  // Exportieren: 24-Bit-WAV nach Export/
  await page.getByRole('button', { name: 'Exportieren …' }).click();
  const sheet = page.getByRole('dialog', { name: 'Exportieren' });
  await sheet.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(sheet.getByText(/^Fertig:/)).toBeVisible({ timeout: 20_000 });
  const last = (await calls(page)).at(-1)!;
  expect(last).toEqual(expect.arrayContaining(['pcm_s24le']));
  expect(last.at(-1)).toMatch(/\/Export\/e2e-clip\.webm\.wav$|\/Export\/[^/]+\.wav$/);
  await expect(sheet.getByLabel('In Schnitt-Projekt verwenden …')).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('Ton: Projekt überlebt Neuladen und taucht unter „Ton“ auf', async ({ page }) => {
  await page.goto('/projekte');
  await createTon(page, 'Speichertest Ton');
  await page.getByRole('button', { name: 'Datei öffnen …' }).last().click();
  await expect(page.getByTestId('ton-canvas')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Normalisieren', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Normalisieren auf −1 dBFS' })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByTestId('save-status')).toHaveText(/^Gespeichert/, { timeout: 10_000 });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Speichertest Ton' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Normalisieren auf −1 dBFS' })).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: 'Projekte' }).click();
  await expect(page.getByRole('button', { name: /^Speichertest Ton Audio/ })).toBeVisible();
});
