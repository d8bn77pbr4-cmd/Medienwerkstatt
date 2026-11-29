import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Bildprogramm „Bild“ (Phase 2, Teil D) im Mock-Modus mit echtem Canvas (Chromium).
const FIXED = '2026-11-28T12:00:00+01:00';
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.use({ timezoneId: 'Europe/Berlin', locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
});

async function settle(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}
async function axe(page: Page) {
  await settle(page);
  const v = (await new AxeBuilder({ page }).withTags(AXE).analyze()).violations;
  return v.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`);
}

/** „Neues Projekt“ → Bild → Vorlage; landet im Bildprogramm. */
async function createBild(page: Page, name: string, template = 'YouTube-Thumbnail · 1280×720', background?: string) {
  await page.getByRole('button', { name: 'Neues Projekt' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Neues Projekt' });
  await sheet.getByRole('radio', { name: 'Bild', exact: true }).check();
  await sheet.getByRole('radio', { name: template }).check();
  if (background) await sheet.getByRole('radio', { name: background }).check();
  await sheet.getByLabel('Name').fill(name);
  await sheet.getByLabel('Name').press('Enter');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Werkzeuge' })).toBeVisible();
  await waitSaved(page);
}

async function waitSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveText(/^Gespeichert/, { timeout: 10_000 });
}

/** Punkt im Dokument → Bildschirm (über Zoom und Lage der Ansicht in der Statuszeile nicht ablesbar: aus dem Canvas). */
async function docToScreen(page: Page, x: number, y: number, docW: number, docH: number) {
  const box = (await page.getByTestId('bild-canvas').boundingBox())!;
  const zoomText = (await page.getByTestId('bild-zoom').textContent())!;
  const zoom = Number(zoomText.replace(/[^\d,]/g, '').replace(',', '.')) / 100;
  // Ansicht beim Öffnen: eingepasst und mittig.
  const ox = box.x + (box.width - docW * zoom) / 2;
  const oy = box.y + (box.height - docH * zoom) / 2;
  return { x: ox + x * zoom, y: oy + y * zoom };
}

/** Farbe des zusammengesetzten Bildes an einem Bildschirmpunkt (aus dem sichtbaren Canvas). */
async function pixelAt(page: Page, p: { x: number; y: number }) {
  return page.evaluate(({ x, y }) => {
    const c = document.querySelector<HTMLCanvasElement>('.bild-canvas')!;
    const r = c.getBoundingClientRect();
    const k = c.width / r.width;
    const d = c.getContext('2d')!.getImageData(Math.round((x - r.left) * k), Math.round((y - r.top) * k), 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }, p);
}

async function frames(page: Page) {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

const layerNames = (page: Page) => page.getByRole('list', { name: 'Ebenen, oberste zuerst' }).locator('.bild-layer-name');

test('Bild-Projekt aus Vorlage: App-Leiste, Werkzeuge, Ebenen und Protokoll; axe ohne Befund', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Thumbnail');
  await expect(page.getByTestId('bild-size')).toHaveText('1280×720 px · 72 ppi');
  const appbar = page.getByRole('group', { name: 'Programme der Werkstatt' });
  await expect(appbar.getByRole('button', { name: 'Bild' })).toHaveAttribute('aria-pressed', 'true');
  await expect(appbar.getByRole('button', { name: 'Ton' })).toHaveAttribute('aria-pressed', 'false');
  await expect(appbar.getByRole('button', { name: 'Motion' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Pinsel (B)' })).toHaveAttribute('aria-pressed', 'true');
  await expect(layerNames(page)).toHaveText(['Ebene 1']);
  await page.keyboard.press('v');
  await expect(page.getByRole('button', { name: 'Verschieben (V)' })).toHaveAttribute('aria-pressed', 'true');
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: 'test-results/bild-start.png' });
});

/** Ziehen mit der Maus in Dokument-Koordinaten. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, doc = { w: 1280, h: 720 }, mods: ('Shift' | 'Alt')[] = []) {
  const a = await docToScreen(page, from.x, from.y, doc.w, doc.h);
  const b = await docToScreen(page, to.x, to.y, doc.w, doc.h);
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
  await frames(page);
}
const steps = (page: Page) => page.getByRole('list', { name: 'Protokollschritte, ältester zuerst' }).getByRole('button');

test('Pinselstrich malen und mit ⌘Z rückgängig machen; Protokoll-Klick; [ ] ändern die Größe', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Skizze');
  await page.keyboard.press('b');
  await page.keyboard.press(']');
  await expect(page.getByRole('toolbar', { name: 'Werkzeugoptionen' }).getByLabel('Größe')).toHaveValue('40');
  await drag(page, { x: 200, y: 300 }, { x: 900, y: 300 });
  const mid = await docToScreen(page, 550, 300, 1280, 720);
  expect((await pixelAt(page, mid)).slice(0, 3)).toEqual([0, 0, 0]);
  await expect(steps(page)).toHaveText(['Öffnen', 'Pinsel']);
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect((await pixelAt(page, mid)).slice(0, 3)).toEqual([255, 255, 255]);
  await expect(steps(page).nth(1)).toHaveClass(/is-future/);
  // Wiederholen über das Protokoll
  await steps(page).nth(1).click();
  await frames(page);
  expect((await pixelAt(page, mid)).slice(0, 3)).toEqual([0, 0, 0]);
  await page.keyboard.press('Shift+Meta+z');
  // Radiergummi löscht wieder (Ebene durchsichtig über weißem Hintergrund)
  await page.keyboard.press('e');
  await drag(page, { x: 500, y: 300 }, { x: 600, y: 300 });
  expect((await pixelAt(page, mid)).slice(0, 3)).toEqual([255, 255, 255]);
  await expect(steps(page)).toHaveText(['Öffnen', 'Pinsel', 'Radiergummi']);
});

test('Textebene und Form anlegen, Ebenen per Ziehen umsortieren, Sichtbarkeit und Deckkraft', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Plakat');
  // Text: Klick ins Bild, tippen, ⌘↩ übernimmt
  await page.keyboard.press('t');
  const p = await docToScreen(page, 100, 100, 1280, 720);
  await page.mouse.click(p.x, p.y);
  const edit = page.getByRole('textbox', { name: /Text eingeben/ });
  await expect(edit).toBeFocused();
  await edit.pressSequentially('Hallo Welt');
  await edit.press('Meta+Enter');
  await expect(edit).toHaveCount(0);
  await expect(layerNames(page)).toHaveText(['Hallo Welt', 'Ebene 1']);
  // Form: Rechteck aufziehen
  await page.keyboard.press('u');
  await drag(page, { x: 600, y: 300 }, { x: 900, y: 500 });
  await expect(layerNames(page)).toHaveText(['Rechteck 1', 'Hallo Welt', 'Ebene 1']);
  const inside = await docToScreen(page, 750, 400, 1280, 720);
  expect((await pixelAt(page, inside)).slice(0, 3)).toEqual([0, 0, 0]);
  await expect(steps(page)).toHaveText(['Öffnen', 'Textebene', 'Rechteck']);
  // Esc verwirft einen neuen Text
  await page.keyboard.press('t');
  const q = await docToScreen(page, 100, 500, 1280, 720);
  await page.mouse.click(q.x, q.y);
  await page.getByRole('textbox', { name: /Text eingeben/ }).pressSequentially('weg');
  await page.keyboard.press('Escape');
  await expect(layerNames(page)).toHaveCount(3);

  // Umsortieren per Ziehen: „Rechteck 1“ unter „Ebene 1“
  const rows = page.getByTestId('bild-layer');
  const from = (await rows.nth(0).boundingBox())!;
  const to = (await rows.nth(2).boundingBox())!;
  await page.mouse.move(from.x + 120, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 120, to.y + to.height - 2, { steps: 8 });
  await page.mouse.up();
  await expect(layerNames(page)).toHaveText(['Hallo Welt', 'Ebene 1', 'Rechteck 1']);
  await expect(steps(page).last()).toHaveText('Ebenenreihenfolge');
  // ⌘] holt sie eine Stufe nach oben
  await page.keyboard.press('Meta+]');
  await expect(layerNames(page)).toHaveText(['Hallo Welt', 'Rechteck 1', 'Ebene 1']);

  // Auge blendet aus, Deckkraft wirkt auf die aktive Ebene
  await page.getByRole('button', { name: 'Ebene „Rechteck 1“ sichtbar' }).click();
  await expect(page.getByRole('button', { name: 'Ebene „Rechteck 1“ sichtbar' })).toHaveAttribute('aria-pressed', 'false');
  await frames(page);
  expect((await pixelAt(page, inside)).slice(0, 3)).toEqual([255, 255, 255]);
  await page.keyboard.press('Meta+z');
  await page.getByRole('button', { name: /^Rechteck 1/ }).click();
  await page.getByLabel('Deckkraft', { exact: true }).fill('50');
  await frames(page);
  const half = (await pixelAt(page, inside))[0];
  expect(half).toBeGreaterThan(110);
  expect(half).toBeLessThan(145);
  expect(await axe(page)).toEqual([]);
});

test('Freistellen: Rahmen ziehen, Enter wendet an; Esc setzt zurück', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Zuschnitt', 'Instagram Quadrat · 1080×1080');
  await page.keyboard.press('c');
  await expect(page.getByTestId('crop-size')).toHaveText('1080 × 1080 px');
  // rechte untere Ecke nach innen
  await drag(page, { x: 1080, y: 1080 }, { x: 800, y: 600 }, { w: 1080, h: 1080 });
  await expect(page.getByTestId('crop-size')).toHaveText('800 × 600 px');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crop-size')).toHaveText('1080 × 1080 px');
  await drag(page, { x: 1080, y: 1080 }, { x: 800, y: 600 }, { w: 1080, h: 1080 });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('bild-size')).toHaveText('800×600 px · 72 ppi');
  await expect(steps(page).last()).toHaveText('Freistellen');
  await page.keyboard.press('Meta+z');
  await expect(page.getByTestId('bild-size')).toHaveText('1080×1080 px · 72 ppi');
  await page.keyboard.press('Shift+Meta+z');
  await expect(page.getByTestId('bild-size')).toHaveText('800×600 px · 72 ppi');
  // Die Übersicht zeigt die neue Größe
  await waitSaved(page);
  await page.getByRole('button', { name: 'Projekte' }).click();
  await expect(page.getByRole('button', { name: /^Zuschnitt/ })).toContainText('800×600 px · 72 ppi');
  await expect(page.getByRole('button', { name: /^Zuschnitt/ })).toContainText('Bild');
});

test('Exportieren als PNG schreibt Bytes in Export/; JPG mit Qualität', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Export Test');
  await page.keyboard.press('Shift+Alt+Meta+w');
  const sheet = page.getByRole('dialog', { name: 'Exportieren als' });
  await expect(sheet).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(sheet.getByTestId('bild-export-done')).toContainText('„Export-Test.png“');
  await expect(sheet.getByRole('button', { name: 'Im Finder zeigen' })).toBeVisible();
  const png = await page.evaluate(() => {
    const m = (window as unknown as { __mwMock: { filesEndingWith(s: string): string[]; fileBytes(p: string): Uint8Array | null } }).__mwMock;
    const [path] = m.filesEndingWith('/Export/Export-Test.png');
    const b = path ? m.fileBytes(path) : null;
    return b ? Array.from(b.subarray(0, 4)).concat([b.length]) : null;
  });
  expect(png).not.toBeNull();
  expect(png!.slice(0, 4)).toEqual([137, 80, 78, 71]);
  expect(png![4]).toBeGreaterThan(100);
  await sheet.getByRole('radio', { name: 'JPG' }).check();
  await sheet.getByRole('radio', { name: 'Eigene Skalierung' }).check();
  await expect(sheet).toContainText('Ergebnis: 640×360 px');
  await sheet.getByRole('button', { name: 'Exportieren', exact: true }).click();
  await expect(sheet.getByTestId('bild-export-done')).toContainText('„Export-Test.jpg“');
});

test('Neuladen stellt Dokument, Ebenen und Pixel wieder her; App-Leiste wechselt zwischen Schnitt und Bild', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await page.getByRole('button', { name: 'Neues Projekt' }).click();
  const sheet = page.getByRole('dialog', { name: 'Neues Projekt' });
  await sheet.getByLabel('Name').fill('Film');
  await sheet.getByLabel('Name').press('Enter');
  await expect(page.getByTestId('timeline-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Projekte' }).click();
  await createBild(page, 'Merkbild', 'Story · 1080×1920', 'Transparent');
  await page.keyboard.press('b');
  await drag(page, { x: 200, y: 900 }, { x: 800, y: 900 }, { w: 1080, h: 1920 });
  await page.keyboard.press('t');
  const t = await docToScreen(page, 100, 200, 1080, 1920);
  await page.mouse.click(t.x, t.y);
  await page.getByRole('textbox', { name: /Text eingeben/ }).pressSequentially('Bleibt');
  await page.keyboard.press('Meta+Enter');
  await waitSaved(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Merkbild' })).toBeVisible();
  await expect(layerNames(page)).toHaveText(['Bleibt', 'Ebene 1']);
  await expect(page.getByTestId('bild-size')).toHaveText('1080×1920 px · 72 ppi');
  await frames(page);
  const mid = await docToScreen(page, 500, 900, 1080, 1920);
  await expect.poll(async () => (await pixelAt(page, mid)).slice(0, 3)).toEqual([0, 0, 0]);
  // App-Leiste: Schnitt öffnet das Film-Projekt, Bild wieder das Bild
  const appbar = page.getByRole('group', { name: 'Programme der Werkstatt' });
  await appbar.getByRole('button', { name: 'Schnitt' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Film' })).toBeVisible();
  await expect(appbar.getByRole('button', { name: 'Schnitt' })).toHaveAttribute('aria-pressed', 'true');
  await appbar.getByRole('button', { name: 'Bild' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Merkbild' })).toBeVisible();
  // Übersicht: Filter „Bild“ zeigt nur Bild-Projekte
  await page.getByRole('button', { name: 'Projekte' }).click();
  await page.getByRole('group', { name: 'Nach Programm filtern' }).getByRole('button', { name: 'Bild' }).click();
  await expect(page.locator('.proj-open')).toHaveCount(1);
  await expect(page.locator('.proj-open')).toContainText('Merkbild');
});

test('Auswahl: Rechteck aufziehen, ⌫ löscht nur darin, ⌘J kopiert die Auswahl; Füllen, Verlauf und Pipette', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Auswahl');
  // ⌥⌫ ohne Auswahl füllt die ganze Ebene mit der Vordergrundfarbe (Schwarz)
  await page.keyboard.press('Alt+Backspace');
  await frames(page);
  const a = await docToScreen(page, 100, 100, 1280, 720);
  const b = await docToScreen(page, 400, 300, 1280, 720);
  expect((await pixelAt(page, a)).slice(0, 3)).toEqual([0, 0, 0]);
  // Auswahlrechteck und löschen
  await page.keyboard.press('m');
  await drag(page, { x: 300, y: 200 }, { x: 500, y: 400 });
  await page.keyboard.press('Backspace');
  await frames(page);
  expect((await pixelAt(page, b)).slice(0, 3)).toEqual([255, 255, 255]);
  expect((await pixelAt(page, a)).slice(0, 3)).toEqual([0, 0, 0]);
  await expect(steps(page).last()).toHaveText('Löschen');
  // ⌘J mit Auswahl: neue Ebene nur aus der Auswahl
  await page.keyboard.press('Meta+j');
  await expect(layerNames(page)).toHaveText(['Ebene 2', 'Ebene 1']);
  await expect(steps(page).last()).toHaveText('Ebene durch Kopie');
  await page.keyboard.press('Meta+d');
  // Füllwerkzeug mit Toleranz: weißes Loch in Ebene 1 rot füllen
  await page.getByRole('button', { name: /^Ebene 1/ }).click();
  await page.getByRole('button', { name: 'Vordergrundfarbe #000000 – ändern' }).click();
  const color = page.getByRole('dialog', { name: 'Vordergrundfarbe' });
  await color.getByLabel('Hex').fill('#ff0000');
  await color.getByLabel('Hex').press('Enter');
  await expect(color).toHaveCount(0);
  await page.keyboard.press('g');
  await page.mouse.click(b.x, b.y);
  await frames(page);
  expect((await pixelAt(page, b)).slice(0, 3)).toEqual([255, 0, 0]);
  expect((await pixelAt(page, a)).slice(0, 3)).toEqual([0, 0, 0]);
  // Pipette: ⌥-Klick nimmt Schwarz als Hintergrundfarbe
  await page.keyboard.press('i');
  await page.keyboard.down('Alt');
  await page.mouse.click(a.x, a.y);
  await page.keyboard.up('Alt');
  await expect(page.getByRole('button', { name: 'Hintergrundfarbe #000000 – ändern' })).toBeVisible();
  // Verlauf (⇧G) von Rot nach Schwarz über die ganze Ebene
  await page.keyboard.press('Shift+g');
  await expect(page.getByRole('button', { name: 'Verlaufswerkzeug (G)' })).toHaveAttribute('aria-pressed', 'true');
  await drag(page, { x: 0, y: 360 }, { x: 1280, y: 360 });
  const left = await pixelAt(page, await docToScreen(page, 20, 600, 1280, 720));
  const right = await pixelAt(page, await docToScreen(page, 1260, 600, 1280, 720));
  expect(left[0]).toBeGreaterThan(230);
  expect(right[0]).toBeLessThan(25);
  await expect(steps(page).last()).toHaveText('Verlauf');
  // D und X
  await page.keyboard.press('d');
  await page.keyboard.press('x');
  await expect(page.getByRole('button', { name: 'Vordergrundfarbe #ffffff – ändern' })).toBeVisible();
});

test('Bild platzieren, Verschieben mit Pfeiltasten, ⌘S und „Ältere Version …“ holen den Stand zurück; Tastenkürzel-Übersicht', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Collage');
  await page.getByRole('button', { name: 'Bild platzieren …' }).click();
  await expect(layerNames(page)).toHaveText(['frame', 'Ebene 1']);
  await expect(steps(page).last()).toHaveText('Bild platzieren');
  await page.keyboard.press('v');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(steps(page)).toHaveText(['Öffnen', 'Bild platzieren', 'Verschieben']);
  await page.keyboard.press('Meta+s');
  await waitSaved(page);
  // danach löschen und die Version zurückholen
  await page.getByRole('button', { name: 'Ebene löschen' }).click();
  await expect(layerNames(page)).toHaveText(['Ebene 1']);
  await page.getByRole('button', { name: 'Ältere Version …' }).click();
  const ver = page.getByRole('dialog', { name: 'Ältere Version' });
  await ver.getByRole('button', { name: /wiederherstellen$/ }).first().click();
  await ver.getByRole('button', { name: 'Wiederherstellen' }).click();
  await expect(ver).toHaveCount(0);
  await expect(layerNames(page)).toHaveText(['frame', 'Ebene 1']);
  await expect(page.getByRole('status').filter({ hasText: 'geladen' })).toBeVisible();
  await expect(steps(page)).toHaveText(['Version geladen']);
  // Tastenkürzel-Übersicht (⌘/)
  await page.keyboard.press('Meta+/');
  const keys = page.getByRole('dialog', { name: 'Tastenkürzel – Bild' });
  await expect(keys).toContainText('Auswahl aufheben');
  await expect(keys).toContainText('⌥⌘0');
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(keys).toHaveCount(0);
});
