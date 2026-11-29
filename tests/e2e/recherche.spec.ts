import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const FIXED = '2026-11-23T12:00:00+01:00';
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.use({ timezoneId: 'Europe/Berlin', locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
});

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const v = (await new AxeBuilder({ page }).withTags(AXE).analyze()).violations;
  return v.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 100)).join(' | ')}`);
}

test('Recherche-Hub: anlegen, ausfüllen, verknüpfen, Projekt öffnen, zurückspringen, löschen', async ({ page }) => {
  // Ein Projekt, mit dem sich verknüpfen lässt.
  await page.goto('/projekte');
  await page.getByRole('button', { name: 'Neues Projekt' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Neues Projekt' });
  await sheet.getByLabel('Name').fill('Mein Film');
  await sheet.getByLabel('Name').press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Mein Film' })).toBeVisible();

  // Hub: neue Recherche aus der Vorlage „Exposé“.
  await page.getByRole('link', { name: 'Recherche' }).click();
  await expect(page).toHaveURL(/\/recherche$/);
  expect(await axe(page), 'Liste').toEqual([]);
  await page.getByRole('button', { name: 'Neue Recherche' }).first().click();
  const neu = page.getByRole('dialog', { name: 'Neue Recherche' });
  await expect(neu.getByRole('radio', { name: 'Exposé' })).toBeChecked();
  await expect(neu.getByRole('radio', { name: 'Freie Notiz' })).toBeVisible();
  await neu.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page).toHaveURL(/\/recherche\/r-/);
  await expect(page.getByRole('heading', { level: 1, name: 'Exposé' })).toBeVisible();

  // Feld, Notiz und Quellen mit Link-Prüfung.
  await page.getByLabel('Arbeitstitel').fill('Kaffeekultur in Köln');
  await page.getByLabel('Notizen').fill('Interview mit der Rösterei anfragen.');
  await page.getByRole('button', { name: 'Quelle hinzufügen' }).click();
  await page.getByLabel('Quelle 1', { exact: true }).fill('https://example.org/kaffee');
  await page.getByRole('button', { name: 'Quelle hinzufügen' }).click();
  await page.getByLabel('Quelle 2', { exact: true }).fill('https://example.org/404');
  await page.getByRole('button', { name: 'Links prüfen' }).click();
  await expect(page.getByText('Link erreichbar')).toBeVisible();
  await expect(page.getByText('Seite nicht gefunden')).toBeVisible();

  // Mit dem Projekt verknüpfen.
  await expect(page.getByText('Noch mit keinem Projekt verknüpft.')).toBeVisible();
  await page.getByRole('button', { name: 'Verknüpfen …' }).click();
  const pick = page.getByRole('dialog', { name: 'Mit Projekten verknüpfen' });
  await pick.getByRole('checkbox', { name: /Mein Film/ }).check();
  await pick.getByRole('button', { name: 'Fertig' }).click();
  const linked = page.getByRole('region', { name: 'Verknüpfte Projekte' });
  await expect(linked.getByText('Mein Film')).toBeVisible();
  expect(await axe(page), 'Editor').toEqual([]);

  // Projekt öffnen; in der Werkstatt zählt „Recherche“ eine Verknüpfung.
  await linked.getByRole('button', { name: 'Öffnen: „Mein Film“' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mein Film' })).toBeVisible();
  const back = page.locator('.ws-bar').getByRole('button', { name: /^Recherche/ });
  await expect(back).toContainText('(1)');
  await back.click();
  await expect(page.getByRole('group', { name: 'Verknüpfte Recherchen' })).toBeVisible();
  expect(await axe(page), 'Popover').toEqual([]);
  await page.getByRole('group', { name: 'Verknüpfte Recherchen' }).getByRole('link', { name: /Exposé/ }).click();
  await expect(page).toHaveURL(/\/recherche\/r-/);
  await expect(page.getByLabel('Arbeitstitel')).toHaveValue('Kaffeekultur in Köln');
  await expect(page.getByLabel('Notizen')).toHaveValue('Interview mit der Rösterei anfragen.');

  // Duplizieren, dann die Kopie löschen (mit Rückfrage).
  await page.getByRole('button', { name: 'Duplizieren' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Exposé (Kopie)' })).toBeVisible();
  await page.getByRole('button', { name: 'Löschen …' }).click();
  const del = page.getByRole('dialog', { name: 'Recherche löschen?' });
  await expect(del).toBeVisible();
  await del.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Exposé (Kopie)' })).toBeVisible();
  await page.getByRole('button', { name: 'Löschen …' }).click();
  await page.getByRole('dialog', { name: 'Recherche löschen?' }).getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page).toHaveURL(/\/recherche$/);
  await expect(page.getByRole('link', { name: /Exposé \(Kopie\)/ })).toHaveCount(0);
  // Nur freie Dokumente zählen (Auftrags-Entwürfe hängen vom gezogenen Auftrag und damit vom Datum ab).
  await expect(page.locator('a[href*="/recherche/r-"]')).toHaveCount(1);
  expect(await axe(page), 'Liste nach Löschen').toEqual([]);
});

test('Recherche-Hub: Entwurf eines Auftrags erscheint in der Liste, „Zum Auftrag“ führt zurück', async ({ page }) => {
  await page.goto('/recherche?seed=e2e-research-1');
  const row = page.getByRole('main').getByRole('link', { name: /Auftrag #1/ });
  await expect(row).toBeVisible();
  await page.getByLabel('Recherchen durchsuchen').fill('zzz-nichts');
  await expect(page.getByText('Nichts gefunden')).toBeVisible();
  await page.getByLabel('Recherchen durchsuchen').fill('');
  await row.click();
  await expect(page).toHaveURL(/\/recherche\/auftrag\/A01\//);
  await page.getByRole('link', { name: 'Zum Auftrag' }).click();
  await expect(page).toHaveURL(/\/auftraege\/A01$/);
});
