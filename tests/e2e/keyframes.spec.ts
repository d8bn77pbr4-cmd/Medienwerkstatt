import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Wie werkstatt.spec.ts: Auftrag #1 (Seed e2e-film) ist ein Video-Auftrag, 1920×1080 bei 25 fps.
const FIXED = '2026-11-23T12:00:00+01:00';

test.use({ timezoneId: 'Europe/Berlin', locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
});

const clipList = (page: Page) => page.getByRole('list', { name: 'Clips in der Timeline' }).getByRole('button');
const panel = (page: Page) => page.getByRole('tabpanel');
const row = (page: Page, name: string) => panel(page).getByRole('group', { name, exact: true });
const lane = (page: Page, name: string) => panel(page).getByRole('group', { name: `Keyframes ${name}`, exact: true });
const ruler = (page: Page) => panel(page).getByRole('slider', { name: 'Abspielkopf im Clip' });
const scaleNum = (page: Page) => row(page, 'Skalierung').getByRole('spinbutton');

async function openWithClip(page: Page) {
  await page.goto('/auftraege/A01?seed=e2e-film');
  await page.getByRole('button', { name: 'In der Werkstatt öffnen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Auftrag #1');
  const bin = page.getByRole('region', { name: 'Medienbibliothek' });
  await bin.getByRole('button', { name: 'Importieren' }).click();
  await bin.getByRole('button', { name: 'e2e-clip.webm', exact: true }).dblclick();
  await expect(page.getByRole('region', { name: 'Quelle-Monitor' })).toContainText('e2e-clip.webm');
  await page.keyboard.press(',');
  await expect(clipList(page)).toHaveCount(2);
  await clipList(page).filter({ hasText: /^V1/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'Effekteinstellungen' })).toHaveAttribute('aria-selected', 'true');
}

/** Abspielkopf auf Bild `f` über das Zeitlineal des Clips (Scrubben). */
async function seek(page: Page, f: number) {
  await ruler(page).fill(String(f));
  await expect(ruler(page)).toHaveValue(String(f));
}

test('Skalierung: zwei Keyframes, Scrubben, Abschnitt bearbeiten, Rückgängig', async ({ page }) => {
  await openWithClip(page);
  await seek(page, 0);
  await row(page, 'Skalierung').getByRole('button', { name: 'Animation ein/aus: Skalierung' }).click();
  await expect(row(page, 'Skalierung').getByRole('button', { name: 'Animation ein/aus: Skalierung' })).toHaveAttribute('aria-pressed', 'true');
  await expect(lane(page, 'Skalierung').getByRole('button')).toHaveCount(1);
  await expect(row(page, 'Skalierung').getByRole('button', { name: 'Keyframe entfernen' })).toBeVisible();

  // Zweiter Keyframe: Abspielkopf auf 2 s, Wert eintippen (Stoppuhr an → Keyframe dort).
  await seek(page, 50);
  await expect(row(page, 'Skalierung').getByRole('button', { name: 'Keyframe hinzufügen' })).toBeVisible();
  await scaleNum(page).fill('150');
  await scaleNum(page).blur();
  await expect(lane(page, 'Skalierung').getByRole('button')).toHaveCount(2);

  // Scrubben: dazwischen interpoliert der Inspektor (linear: 1 s → 125 %).
  await seek(page, 25);
  await expect(scaleNum(page)).toHaveValue('125');
  await seek(page, 10);
  await expect(scaleNum(page)).toHaveValue('110');
  // Navigator: ▶ springt zum nächsten Keyframe.
  await row(page, 'Skalierung').getByRole('button', { name: 'Nächster Keyframe' }).click();
  await expect(ruler(page)).toHaveValue('50');
  await expect(scaleNum(page)).toHaveValue('150');
  await expect(clipList(page).filter({ hasText: /^V1/ })).toContainText('mit Keyframes');

  // Abschnitt: Klick zwischen die beiden Rauten wählt ihn; der Regler setzt dann beide Ränder.
  await seek(page, 25);
  const box = (await lane(page, 'Skalierung').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height / 2);
  await expect(row(page, 'Skalierung').getByRole('button', { name: 'Abschnitt' })).toHaveAttribute('aria-pressed', 'true');
  await scaleNum(page).fill('80');
  await scaleNum(page).blur();
  await expect(scaleNum(page)).toHaveValue('80');
  await page.getByRole('button', { name: 'Abschnitt' }).click(); // Abschnitt aufheben: Wert am Abspielkopf
  await seek(page, 10);
  await expect(scaleNum(page)).toHaveValue('80');
  await expect(lane(page, 'Skalierung').getByRole('button', { name: /80,0 %/ })).toHaveCount(2);

  // Rückgängig: die Abschnitts-Änderung ist ein Schritt.
  await page.getByRole('heading', { name: 'Inspektor' }).click();
  await page.keyboard.press('Meta+z');
  await expect(scaleNum(page)).toHaveValue('110');
  await page.keyboard.press('Meta+Shift+z');
  await expect(scaleNum(page)).toHaveValue('80');
  await page.keyboard.press('Meta+z');
  await expect(scaleNum(page)).toHaveValue('110');
});

test('Rauten: wählen, F9 (Easy Ease), Rechtsklick-Menü, ⌫ löscht nur den Keyframe; Stoppuhr aus mit Rückfrage; axe', async ({ page }) => {
  await openWithClip(page);
  await seek(page, 0);
  const watch = row(page, 'Deckkraft').getByRole('button', { name: 'Animation ein/aus: Deckkraft' });
  await watch.click();
  await seek(page, 60);
  const num = row(page, 'Deckkraft').getByRole('spinbutton');
  await num.fill('20');
  await num.blur();
  const diamonds = lane(page, 'Deckkraft').getByRole('button');
  await expect(diamonds).toHaveCount(2);

  // Klick wählt, F9 setzt Easy Ease.
  await diamonds.first().click();
  await expect(diamonds.first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('F9');
  await expect(diamonds.first()).toHaveAccessibleName(/Easy Ease/);

  // Rechtsklick: Interpolation „Halten“.
  await diamonds.last().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Interpolation' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitemradio', { name: 'Halten' }).click();
  await expect(menu).toBeHidden();
  await expect(diamonds.last()).toHaveAccessibleName(/Halten/);

  // ⌫ löscht den gewählten Keyframe, nicht den Clip.
  await diamonds.last().click();
  await page.keyboard.press('Backspace');
  await expect(diamonds).toHaveCount(1);
  await expect(clipList(page)).toHaveCount(2);

  const results = await new AxeBuilder({ page }).include('.insp').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
  // Werkstatt-Regel: keine Schrift unter 12 px, auch in den Effekteinstellungen.
  const small = await page.locator('.insp').evaluate((root) =>
    [...root.querySelectorAll('*')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12).length,
  );
  expect(small).toBe(0);

  // Stoppuhr aus: Rückfrage, dann sind die Keyframes weg (ein Schritt, ⌘Z holt sie zurück).
  await watch.click();
  const dialog = page.getByRole('dialog', { name: 'Animation ausschalten?' });
  await expect(dialog).toContainText('„Deckkraft“');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(diamonds).toHaveCount(1);
  await watch.click();
  await page.getByRole('dialog', { name: 'Animation ausschalten?' }).getByRole('button', { name: 'Keyframes löschen' }).click();
  await expect(lane(page, 'Deckkraft')).toHaveCount(0);
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Meta+z');
  await expect(diamonds).toHaveCount(1);
});
