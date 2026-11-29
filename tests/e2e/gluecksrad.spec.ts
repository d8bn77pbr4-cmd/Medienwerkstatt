import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { FIELD_IDS, FIELD_LABEL } from '../../src/domain/assignments/fields';
import { fieldAtPointer } from '../../src/features/chefbuero/wheelGeometry';

// Feste Uhr: So 29.11.2026, 12:00 Berlin. Der Startauftrag (#1) kommt sofort; der erste Slot beginnt Mo 30.11. 00:00,
// der Do-Slot am 3.12. Die Entwickler-Zeitsimulation spult von dort aus vor.
const FIXED = '2026-11-29T12:00:00+01:00';
const SEED = 'e2e-rad';
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.use({ timezoneId: 'Europe/Berlin', locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
});

/** Spult die App-Uhr um `hours` Stunden ab der festen Zeit vor und kehrt ins Chefbüro zurück (Seitenwechsel ohne Neuladen). */
async function spulen(page: Page, hours: number, target: 'Chefbüro' | 'Aufträge' = 'Chefbüro') {
  await page.getByRole('link', { name: 'Einstellungen', exact: true }).click();
  await page.goto('/einstellungen?dev=1');
  await page.getByLabel('Zeit vorspulen (Stunden)').fill(String(hours));
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await page.getByRole('link', { name: target, exact: true }).click();
}
/** Das Feld, auf dem das Rad steht (Gegenprobe über den Drehwinkel). */
const fieldUnderPointer = async (page: Page) => fieldAtPointer(Number(await page.getByTestId('rad-rotor').getAttribute('data-rotation')));
const rad = (page: Page) => page.getByTestId('gluecksrad');
const idFor = (label: string) => FIELD_IDS.find((f) => FIELD_LABEL[f] === label);

test('Rad ist vor dem Dreh gesperrt: „Nächster Dreh“, kein Knopf, kein Banner, keine Marke', async ({ page }) => {
  await page.goto(`/chefbuero?seed=${SEED}`);
  await expect(rad(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Glücksrad' })).toBeVisible();
  await expect(page.getByTestId('rad-status')).toHaveText('Nächster Dreh: Mo., 00:00 Uhr');
  await expect(page.getByTestId('rad-drehen')).toBeDisabled();
  await expect(page.getByTestId('rad-badge')).toHaveCount(0);
  await page.getByRole('link', { name: 'Aufträge', exact: true }).click();
  await expect(page.getByTestId('rad-banner')).toHaveCount(0);
  await expect(page.locator('main').getByRole('link', { name: /Auftrag #1/ })).toBeVisible(); // Startauftrag
});

test('Bereit: Marke in der Kopfleiste, Banner in Aufträgen; Drehen → Ergebnis → Zum Auftrag', async ({ page }) => {
  await page.goto(`/chefbuero?seed=${SEED}`);
  await spulen(page, 14); // Mo 30.11. 02:00
  await expect(page.getByTestId('rad-badge')).toContainText('Glücksrad bereit');
  await expect(page.getByTestId('rad-status')).toContainText('Bereit – du kannst bis Di., 00:00 Uhr drehen');
  const spin = page.getByTestId('rad-drehen');
  await expect(spin).toBeEnabled();

  // Banner in Aufträgen
  await page.getByRole('link', { name: 'Aufträge', exact: true }).click();
  await expect(page.getByTestId('rad-banner')).toContainText('Das Glücksrad ist bereit – dreh im Chefbüro.');
  await page.getByTestId('rad-banner').getByRole('link', { name: 'Zum Glücksrad' }).click();
  await expect(page).toHaveURL(/\/chefbuero$/);

  // Drehen per Tastatur: Fokus auf den Knopf, Enter
  await page.getByTestId('rad-drehen').focus();
  await page.keyboard.press('Enter');
  await expect(rad(page)).toHaveAttribute('data-state', 'dreht');
  await expect(page.getByTestId('rad-drehen')).toBeDisabled();
  await expect(rad(page)).toHaveAttribute('data-state', 'ergebnis', { timeout: 10_000 });

  const result = page.getByTestId('rad-ergebnis');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Auftrag #2:');
  // Das Rad steht auf dem Feld, aus dem der Auftrag stammt
  const label = (await result.locator('.rad-field').innerText()).trim();
  expect(await fieldUnderPointer(page)).toBe(idFor(label));
  await expect(page.getByTestId('rad-live')).toContainText(`Gedreht: ${label}`);
  await expect(page.getByTestId('rad-status')).toContainText('Gedreht – das Ergebnis steht fest.');
  await expect(page.getByTestId('rad-badge')).toHaveCount(0);

  // Zum Auftrag: Frist am Do 3.12. 18:00 (Mo-Slot)
  await result.getByRole('link', { name: /Zum Auftrag/ }).click();
  await expect(page).toHaveURL(/\/auftraege\/A02$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Briefing' })).toBeVisible();
  await expect(page.locator('main')).toContainText('Do., 03.12.2026, 18:00 Uhr');
});

test('das Ergebnis steht fest: Neuladen und erneutes Öffnen zeigen denselben Auftrag, das Rad lässt sich nicht noch einmal drehen', async ({ page }) => {
  await page.goto(`/chefbuero?seed=${SEED}`);
  await spulen(page, 14);
  await page.getByTestId('rad-drehen').click();
  await expect(rad(page)).toHaveAttribute('data-state', 'ergebnis', { timeout: 10_000 });
  const first = await page.getByTestId('rad-ergebnis').innerText();
  await page.reload();
  await expect(rad(page)).toBeVisible();
  await expect(page.getByTestId('rad-status')).toContainText('Nächster Dreh: Do., 00:00 Uhr');
  await expect(page.getByTestId('rad-drehen')).toBeDisabled();
  const again = await page.getByTestId('rad-ergebnis').innerText();
  expect(again.replace(/Gedreht|Automatisch gedreht/, '')).toBe(first.replace(/Gedreht|Automatisch gedreht/, ''));
});

test('Bewegung reduzieren: keine Drehung, das Ergebnis blendet kurz ein', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/chefbuero?seed=${SEED}`);
  await spulen(page, 14);
  const start = Date.now();
  await page.getByTestId('rad-drehen').click();
  // Ergebnis schon nach wenigen hundert Millisekunden (nicht erst nach 4 s)
  await expect(rad(page)).toHaveAttribute('data-state', 'ergebnis', { timeout: 2000 });
  expect(Date.now() - start).toBeLessThan(2500);
  await expect(page.getByTestId('rad-rotor')).toHaveCSS('transition-duration', '0s');
  const label = (await page.getByTestId('rad-ergebnis').locator('.rad-field').innerText()).trim();
  expect(await fieldUnderPointer(page)).toBe(idFor(label));
});

test('Automatisch gedreht: nach 24 Stunden dreht das Rad beim Öffnen einmal von selbst, danach steht das Ergebnis da', async ({ page }) => {
  await page.goto(`/einstellungen?dev=1&seed=${SEED}`);
  await page.getByLabel('Zeit vorspulen (Stunden)').fill('40'); // Di 01.12. 04:00: der Mo-Slot ist seit 04:00 Stunden überfällig
  await page.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByTestId('rad-badge')).toContainText('Glücksrad bereit'); // ungezeigter Auto-Dreh
  await page.getByRole('link', { name: 'Aufträge', exact: true }).click();
  await expect(page.getByTestId('rad-banner')).toBeVisible();
  // Auftrag #2 ist schon da (Ausgabe Di 00:00, Frist Do 3.12. 18:00)
  await expect(page.locator('main').getByRole('link', { name: /Auftrag #2/ })).toBeVisible();
  await page.getByRole('link', { name: 'Chefbüro', exact: true }).click();
  await expect(rad(page)).toHaveAttribute('data-state', 'dreht', { timeout: 5000 });
  await expect(rad(page)).toHaveAttribute('data-state', 'ergebnis', { timeout: 10_000 });
  await expect(page.getByTestId('rad-ergebnis')).toContainText('Automatisch gedreht');
  await expect(page.getByTestId('rad-ergebnis')).toContainText('Auftrag #2:');
  const label = (await page.getByTestId('rad-ergebnis').locator('.rad-field').innerText()).trim();
  expect(await fieldUnderPointer(page)).toBe(idFor(label));
  await expect(page.getByTestId('rad-badge')).toHaveCount(0);

  // Einmal gezeigt: beim erneuten Öffnen keine Animation mehr, das Ergebnis steht sofort da
  await page.reload();
  await expect(rad(page)).toHaveAttribute('data-state', 'idle');
  await expect(page.getByTestId('rad-ergebnis')).toContainText('Auftrag #2:');
  await expect(page.getByTestId('rad-badge')).toHaveCount(0);
});

test('„Erst abgeben“: bei zwei offenen Aufträgen wartet der Dreh', async ({ page }) => {
  await page.goto(`/chefbuero?seed=${SEED}`);
  await spulen(page, 14); // Mo 02:00
  await page.getByTestId('rad-drehen').click();
  await expect(rad(page)).toHaveAttribute('data-state', 'ergebnis', { timeout: 10_000 });
  // Do 3.12. 02:00: Donnerstags-Slot da, aber Auftrag #1 (Startauftrag) und #2 sind offen
  await spulen(page, 86);
  await expect(page.getByTestId('rad-status')).toContainText('Erst abgeben – 2 Aufträge sind noch offen');
  await expect(rad(page)).toHaveAttribute('data-state', 'blocked');
  await expect(page.getByTestId('rad-drehen')).toBeDisabled();
  await expect(page.getByTestId('rad-badge')).toHaveCount(0);
  // Die Regel steht in der Karte
  await rad(page).getByText('So funktioniert das Glücksrad').click();
  await expect(rad(page)).toContainText('Höchstens 2 Aufträge sind gleichzeitig offen');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`keine axe-Verstöße im Chefbüro mit Glücksrad (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (label: string) => {
      const results = await new AxeBuilder({ page }).withTags(AXE).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), `${label} (${scheme})`).toEqual([]);
    };
    await page.goto(`/chefbuero?seed=${SEED}`);
    await expect(rad(page)).toBeVisible();
    await check('gesperrt');
    await spulen(page, 14);
    await expect(page.getByTestId('rad-drehen')).toBeEnabled();
    await check('bereit');
    await page.getByTestId('rad-drehen').click();
    await expect(rad(page)).toHaveAttribute('data-state', 'ergebnis', { timeout: 10_000 });
    await check('Ergebnis');
    await page.getByRole('link', { name: 'Aufträge', exact: true }).click();
    await check('Aufträge');
  });
}
