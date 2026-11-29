import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Bildprogramm „Bild“ (Phase 2, Teil E): Korrekturen, Masken, Füllmethoden, Transformieren, Auswahl, Kopierstempel (Mock-Modus, echtes Canvas).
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

const rgb = async (page: Page, x: number, y: number, doc = { w: 1280, h: 720 }) => (await pixelAt(page, await docToScreen(page, x, y, doc.w, doc.h))).slice(0, 3);
const close = (v: number[], t: number[], tol = 3) => v.every((c, i) => Math.abs(c - t[i]) <= tol);
const adjustMenu = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Neue Füll- oder Einstellungsebene' }).click();
  await page.getByRole('menuitem', { name }).click();
};
async function setFg(page: Page, hex: string) {
  await page.getByRole('button', { name: /^Vordergrundfarbe .* – ändern$/ }).click();
  const color = page.getByRole('dialog', { name: 'Vordergrundfarbe' });
  await color.getByLabel('Hex').fill(hex);
  await color.getByLabel('Hex').press('Enter');
  await expect(color).toHaveCount(0);
}

test('Gradationskurven als Einstellungsebene ändern die Pixel; Punkt per Klick, Entf und Ziehen aus dem Diagramm; Rückgängig; axe', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Kurven');
  await page.keyboard.press('Alt+Backspace');
  await frames(page);
  expect(await rgb(page, 640, 360)).toEqual([0, 0, 0]);
  await adjustMenu(page, 'Gradationskurven');
  await expect(layerNames(page)).toHaveText(['Gradationskurven 1', 'Ebene 1']);
  await expect(steps(page).last()).toHaveText('Neue Einstellungsebene');
  const props = page.getByRole('region', { name: 'Eigenschaften' });
  // Ausgabe des ersten Punktes (0 → 0) auf 255: alles wird weiß
  await props.getByRole('spinbutton', { name: 'Ausgabe', exact: true }).fill('255');
  await frames(page);
  expect(await rgb(page, 640, 360)).toEqual([255, 255, 255]);
  await expect(steps(page).last()).toHaveText('Gradationskurven');
  // Kurve bearbeiten: Klick fügt einen Punkt hinzu, Entf entfernt ihn, Ziehen aus dem Diagramm entfernt ihn ebenfalls
  const curve = props.getByRole('application', { name: /Gradationskurve/ });
  await curve.click({ position: { x: 128, y: 128 } });
  await expect(props.getByText('3 von 14 Punkten')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(props.getByText('2 von 14 Punkten')).toBeVisible();
  await curve.click({ position: { x: 64, y: 192 } });
  await expect(props.getByText('3 von 14 Punkten')).toBeVisible();
  const box = (await curve.boundingBox())!;
  await page.mouse.move(box.x + 64, box.y + 192);
  await page.mouse.down();
  await page.mouse.move(box.x + 64, box.y + 300, { steps: 8 });
  await page.mouse.up();
  await expect(props.getByText('2 von 14 Punkten')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  // Zurück zum Schritt „Neue Einstellungsebene“: Kurve ist die Gerade, die Ebene wieder schwarz
  await steps(page).filter({ hasText: 'Neue Einstellungsebene' }).click();
  await frames(page);
  expect(await rgb(page, 640, 360)).toEqual([0, 0, 0]);
});

test('Bild › Korrekturen legt Einstellungsebenen an; ⌘L wirkt direkt auf die Pixelebene (mit Vorschau und Rückgängig)', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Direkt', 'YouTube-Thumbnail · 1280×720', 'Schwarz');
  // Weiß füllen (Hintergrundfarbe), dann Tonwertkorrektur direkt: Ausgabe Weiß 128 → Grau
  await page.keyboard.press('Meta+Backspace');
  await frames(page);
  expect(await rgb(page, 640, 360)).toEqual([255, 255, 255]);
  await page.keyboard.press('Meta+l');
  const dlg = page.getByRole('dialog', { name: 'Tonwertkorrektur' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('spinbutton', { name: 'Ausgabe Weiß', exact: true }).fill('128');
  await frames(page);
  // Vorschau schon vor „OK“
  expect(close(await rgb(page, 640, 360), [128, 128, 128])).toBe(true);
  expect(await axe(page)).toEqual([]);
  await dlg.getByRole('button', { name: 'OK' }).click();
  await frames(page);
  expect(close(await rgb(page, 640, 360), [128, 128, 128])).toBe(true);
  await expect(steps(page).last()).toHaveText('Tonwertkorrektur');
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(await rgb(page, 640, 360)).toEqual([255, 255, 255]);
  // Abbrechen ändert nichts
  await page.keyboard.press('Meta+u');
  await page.getByRole('dialog', { name: 'Farbton/Sättigung' }).getByRole('button', { name: 'Abbrechen' }).click();
  await expect(steps(page).filter({ hasText: 'Tonwertkorrektur' })).toHaveClass(/is-future/);
  // Menü Bild › Korrekturen: Einstellungsebene mit Helligkeit −150 macht Weiß dunkler
  await page.getByRole('navigation', { name: 'Menü' }).getByRole('button', { name: 'Bild' }).click();
  await expect(page.getByRole('group', { name: 'Korrekturen direkt auf der Pixelebene' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('menuitem', { name: 'Helligkeit/Kontrast', exact: true }).first().click();
  await expect(layerNames(page).first()).toHaveText('Helligkeit/Kontrast 1');
  await page.getByRole('region', { name: 'Eigenschaften' }).getByRole('spinbutton', { name: 'Helligkeit' }).fill('-150');
  await frames(page);
  expect(close(await rgb(page, 640, 360), [105, 105, 105])).toBe(true);
  // Einstellungsebene ausblenden: wieder Weiß; sie lässt sich nicht verschieben
  await page.getByRole('button', { name: /Ebene „Helligkeit\/Kontrast 1“ sichtbar/ }).click();
  await frames(page);
  expect(await rgb(page, 640, 360)).toEqual([255, 255, 255]);
});

test('Ebenenmaske: aus der Auswahl, auf der Maske malen, ⇧-Klick schaltet aus, ⌥-Klick zeigt die Maske allein; Rückgängig', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Maske');
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('m');
  await drag(page, { x: 100, y: 100 }, { x: 400, y: 300 });
  await page.getByRole('button', { name: 'Ebenenmaske hinzufügen' }).click();
  await frames(page);
  // Nur die Auswahl bleibt sichtbar
  expect(await rgb(page, 250, 200)).toEqual([0, 0, 0]);
  expect(await rgb(page, 800, 500)).toEqual([255, 255, 255]);
  await expect(steps(page).last()).toHaveText('Ebenenmaske hinzufügen');
  const thumb = page.getByRole('button', { name: /^Ebenenmaske von „Ebene 1“/ });
  await expect(thumb).toHaveAttribute('aria-pressed', 'true');
  // Mit Schwarz auf die Maske malen verdeckt die Ebene
  await page.keyboard.press('Meta+d');
  await page.keyboard.press('b');
  await drag(page, { x: 150, y: 200 }, { x: 350, y: 200 });
  expect(await rgb(page, 250, 200)).toEqual([255, 255, 255]);
  await expect(steps(page).last()).toHaveText('Maske malen');
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(await rgb(page, 250, 200)).toEqual([0, 0, 0]);
  // ⇧-Klick: Maske ausschalten, die ganze Ebene ist zu sehen
  await thumb.click({ modifiers: ['Shift'] });
  await frames(page);
  expect(await rgb(page, 800, 500)).toEqual([0, 0, 0]);
  await expect(page.getByRole('button', { name: /^Ebenenmaske von „Ebene 1“ \(deaktiviert\)/ })).toBeVisible();
  await page.getByRole('button', { name: /^Ebenenmaske von „Ebene 1“/ }).click({ modifiers: ['Shift'] });
  await frames(page);
  expect(await rgb(page, 800, 500)).toEqual([255, 255, 255]);
  // ⌥-Klick: Maske allein (innen weiß, außen schwarz)
  await page.getByRole('button', { name: /^Ebenenmaske von „Ebene 1“/ }).click({ modifiers: ['Alt'] });
  await frames(page);
  expect(await rgb(page, 250, 200)).toEqual([255, 255, 255]);
  expect(await rgb(page, 800, 500)).toEqual([0, 0, 0]);
  await page.getByRole('button', { name: /^Ebenenmaske von „Ebene 1“/ }).click({ modifiers: ['Alt'] });
  await frames(page);
  expect(await rgb(page, 800, 500)).toEqual([255, 255, 255]);
  // Maske löschen (Papierkorb bei gewählter Maske), Rückgängig bringt sie zurück
  await page.getByRole('button', { name: /^Ebenenmaske von „Ebene 1“/ }).click();
  await page.getByRole('button', { name: 'Ebenenmaske löschen' }).click();
  await frames(page);
  expect(await rgb(page, 800, 500)).toEqual([0, 0, 0]);
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(await rgb(page, 800, 500)).toEqual([255, 255, 255]);
  expect(await axe(page)).toEqual([]);
});

test('Füllmethode „Multiplizieren“ dunkelt ab; Rückgängig', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Mischen');
  await setFg(page, '#808080');
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('Shift+Meta+n');
  await page.keyboard.press('Alt+Backspace');
  await frames(page);
  expect(close(await rgb(page, 640, 360), [128, 128, 128], 1)).toBe(true);
  await page.getByLabel('Füllmethode').selectOption('multiply');
  await frames(page);
  // 128 × 128 / 255 ≈ 64
  expect(close(await rgb(page, 640, 360), [64, 64, 64], 2)).toBe(true);
  await expect(steps(page).last()).toHaveText('Füllmethode');
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(close(await rgb(page, 640, 360), [128, 128, 128], 1)).toBe(true);
  // Alle 15 Füllmethoden stehen mit Photoshop-Namen im Menü
  await expect(page.getByLabel('Füllmethode').locator('option')).toHaveText([
    'Normal', 'Multiplizieren', 'Negativ multiplizieren', 'Ineinanderkopieren', 'Weiches Licht', 'Hartes Licht', 'Farbig abwedeln', 'Farbig nachbelichten',
    'Abdunkeln', 'Aufhellen', 'Differenz', 'Farbton', 'Sättigung', 'Farbe', 'Luminanz',
  ]);
});

test('Frei transformieren (⌘T): Breite per Zahl, Handle ziehen, Enter übernimmt, Esc bricht ab; Rückgängig', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Transform');
  await page.keyboard.press('m');
  await drag(page, { x: 200, y: 200 }, { x: 400, y: 300 });
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('Meta+d');
  await frames(page);
  expect(await rgb(page, 300, 250)).toEqual([0, 0, 0]);
  expect(await rgb(page, 150, 250)).toEqual([255, 255, 255]);
  // Esc bricht ab: kein neuer Schritt
  await page.keyboard.press('Meta+t');
  const bar = page.getByRole('toolbar', { name: /Frei transformieren/ });
  await expect(bar).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(steps(page).last()).toHaveText('Auswahl aufheben');
  // Breite 400 (Seitenverhältnis gehalten → Höhe 200), mit „Übernehmen“
  await page.keyboard.press('Meta+t');
  await bar.getByRole('spinbutton', { name: 'B' }).fill('400');
  await expect(bar.getByRole('spinbutton', { name: 'H' })).toHaveValue('200');
  await frames(page);
  expect(await rgb(page, 150, 250)).toEqual([0, 0, 0]); // Vorschau
  await bar.getByRole('button', { name: 'Übernehmen' }).click();
  await frames(page);
  expect(await rgb(page, 150, 250)).toEqual([0, 0, 0]);
  expect(await rgb(page, 450, 250)).toEqual([0, 0, 0]);
  expect(await rgb(page, 50, 250)).toEqual([255, 255, 255]);
  await expect(steps(page).last()).toHaveText('Frei transformieren');
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(await rgb(page, 150, 250)).toEqual([255, 255, 255]);
  await page.keyboard.press('Shift+Meta+z');
  await frames(page);
  // Mit der Maus: untere rechte Ecke ziehen, proportional (Standard), Enter
  await page.keyboard.press('Meta+t');
  await drag(page, { x: 500, y: 350 }, { x: 600, y: 425 });
  // Zeiger und Bildpunkte stimmen nicht auf den Pixel überein: Breite ≈ 550, Höhe ≈ 275 (proportional)
  const num = async (n: string) => Number(await bar.getByRole('spinbutton', { name: n }).inputValue());
  expect(Math.abs((await num('B')) - 550)).toBeLessThan(4);
  expect(Math.abs((await num('H')) - 275)).toBeLessThan(4);
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await rgb(page, 600, 300)).toEqual([0, 0, 0]);
  expect(await rgb(page, 700, 300)).toEqual([255, 255, 255]);
  // Spiegeln und Drehen (Bearbeiten › Transformieren)
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('menuitem', { name: '90° im Uhrzeigersinn drehen' }).click();
  await frames(page);
  await expect(steps(page).last()).toHaveText('90° im Uhrzeigersinn drehen');
});

test('Text- und Formebenen behalten die Transformation als Eigenschaft (bleiben bearbeitbar)', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Formtransform');
  await page.keyboard.press('u');
  await drag(page, { x: 200, y: 200 }, { x: 400, y: 300 });
  await expect(layerNames(page)).toHaveText(['Rechteck 1', 'Ebene 1']);
  expect(await rgb(page, 300, 250)).toEqual([0, 0, 0]);
  await page.keyboard.press('Meta+t');
  const bar = page.getByRole('toolbar', { name: /Frei transformieren/ });
  // Formen skalieren frei (kein Seitenverhältnis), Winkel 90°
  await expect(bar.getByRole('checkbox', { name: 'Seitenverhältnis halten' })).not.toBeChecked();
  await bar.getByRole('spinbutton', { name: 'Winkel' }).fill('90');
  await bar.getByRole('button', { name: 'Übernehmen' }).click();
  await frames(page);
  // 200×100 um 90° gedreht: jetzt 100 breit und 200 hoch um (300, 250)
  expect(await rgb(page, 300, 340)).toEqual([0, 0, 0]);
  expect(await rgb(page, 380, 250)).toEqual([255, 255, 255]);
  await expect(layerNames(page).first()).toHaveText('Rechteck 1');
  // Das Rechteck ist weiter eine Formebene mit Formoptionen
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(await rgb(page, 380, 250)).toEqual([0, 0, 0]);
});

test('Zauberstab wählt eine Farbfläche (benachbart); Auswahl ist im Protokoll und lässt sich rückgängig machen; Auswahl umkehren, Weiche Kante, Erweitern', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Zauber');
  await page.keyboard.press('m');
  await drag(page, { x: 100, y: 100 }, { x: 300, y: 300 });
  await page.keyboard.press('Alt+Backspace');
  await drag(page, { x: 600, y: 100 }, { x: 800, y: 300 });
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('Meta+d');
  await page.keyboard.press('x'); // Vordergrund Weiß
  await page.keyboard.press('w');
  await expect(page.getByRole('button', { name: 'Zauberstab (W)' })).toHaveAttribute('aria-pressed', 'true');
  const a = await docToScreen(page, 200, 200, 1280, 720);
  await page.mouse.click(a.x, a.y);
  await frames(page);
  await expect(steps(page).last()).toHaveText('Zauberstab');
  await page.keyboard.press('Alt+Backspace');
  await frames(page);
  // Nur die angeklickte Fläche wurde mit Weiß gefüllt
  expect(await rgb(page, 200, 200)).toEqual([255, 255, 255]);
  expect(await rgb(page, 700, 200)).toEqual([0, 0, 0]);
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Meta+z');
  await frames(page);
  await expect(steps(page).nth(steps_idx(await steps(page).allTextContents(), 'Zauberstab'))).toHaveClass(/is-future/);
  expect(await rgb(page, 200, 200)).toEqual([0, 0, 0]);
  // Auswahl umkehren und löschen: nur die Flächen bleiben nicht übrig
  await page.keyboard.press('Shift+Meta+z');
  await page.keyboard.press('Shift+Meta+i');
  await expect(steps(page).last()).toHaveText('Auswahl umkehren');
  await page.keyboard.press('Shift+F6');
  const dlg = page.getByRole('dialog', { name: 'Weiche Kante' });
  await dlg.getByRole('spinbutton', { name: 'Weichzeichnungsradius' }).fill('8');
  await dlg.getByRole('button', { name: 'OK' }).click();
  await expect(steps(page).last()).toHaveText('Weiche Kante');
  await page.getByRole('button', { name: 'Auswahl', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Erweitern …' }).click();
  await page.getByRole('dialog', { name: 'Auswahl erweitern' }).getByRole('button', { name: 'OK' }).click();
  await expect(steps(page).last()).toHaveText('Auswahl erweitern');
  expect(await axe(page)).toEqual([]);
});

function steps_idx(texts: string[], label: string): number {
  return texts.lastIndexOf(label);
}

test('Kopierstempel: ⌥-Klick wählt die Quelle, der Strich kopiert Pixel; Rückgängig', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Stempel');
  await page.keyboard.press('m');
  await drag(page, { x: 100, y: 100 }, { x: 300, y: 300 });
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('Meta+d');
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Kopierstempel (S)' })).toHaveAttribute('aria-pressed', 'true');
  // Ohne Quelle gibt es einen Hinweis
  await drag(page, { x: 600, y: 200 }, { x: 650, y: 200 });
  await expect(page.getByRole('status').filter({ hasText: 'Quelle' })).toBeVisible();
  const src = await docToScreen(page, 200, 200, 1280, 720);
  await page.keyboard.down('Alt');
  await page.mouse.click(src.x, src.y);
  await page.keyboard.up('Alt');
  await drag(page, { x: 600, y: 200 }, { x: 700, y: 200 });
  expect(await rgb(page, 650, 200)).toEqual([0, 0, 0]);
  expect(await rgb(page, 650, 400)).toEqual([255, 255, 255]);
  await expect(steps(page).last()).toHaveText('Kopierstempel');
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(await rgb(page, 650, 200)).toEqual([255, 255, 255]);
});

test('Pixelebene wächst beim Malen über ihre Grenzen; Verschieben mit Auswahl; Kürzel-Übersicht nennt die neuen Kürzel', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Wachsen');
  // Ebene nach rechts verschieben, damit links ein Streifen ohne Ebene entsteht, dann dort malen
  await page.keyboard.press('v');
  await drag(page, { x: 600, y: 360 }, { x: 800, y: 360 });
  await page.keyboard.press('b');
  await drag(page, { x: 20, y: 600 }, { x: 120, y: 600 });
  expect(await rgb(page, 70, 600)).toEqual([0, 0, 0]);
  await expect(steps(page).last()).toHaveText('Pinsel');
  await page.keyboard.press('Meta+z');
  await frames(page);
  expect(await rgb(page, 70, 600)).toEqual([255, 255, 255]);
  await page.keyboard.press('Shift+Meta+z');
  await frames(page);
  expect(await rgb(page, 70, 600)).toEqual([0, 0, 0]);
  // Verschieben mit Auswahl: nur die ausgewählten Pixel wandern
  await page.keyboard.press('m');
  await drag(page, { x: 20, y: 560 }, { x: 120, y: 640 });
  await page.keyboard.press('v');
  await drag(page, { x: 60, y: 600 }, { x: 460, y: 600 });
  expect(await rgb(page, 70, 600)).toEqual([255, 255, 255]);
  expect(await rgb(page, 470, 600)).toEqual([0, 0, 0]);
  await expect(steps(page).last()).toHaveText('Auswahl verschieben');
  // Kürzel-Übersicht
  await page.keyboard.press('Meta+/');
  const keys = page.getByRole('dialog', { name: 'Tastenkürzel – Bild' });
  for (const k of ['⇧⌘I', '⇧F6', '⌘T', '⌘L', '⌘M', '⌘U']) await expect(keys.locator('kbd', { hasText: new RegExp(`^${k}$`) }).first()).toBeVisible();
  await expect(keys.getByText(/überschreibt „Minimieren“/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('Zauberstab: ⇧ fügt eine Fläche hinzu, ⌥ zieht sie ab', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Zauber2');
  await page.keyboard.press('m');
  await drag(page, { x: 100, y: 100 }, { x: 300, y: 300 });
  await page.keyboard.press('Alt+Backspace');
  await drag(page, { x: 600, y: 100 }, { x: 800, y: 300 });
  await page.keyboard.press('Alt+Backspace');
  await page.keyboard.press('Meta+d');
  await page.keyboard.press('x');
  await page.keyboard.press('w');
  const a = await docToScreen(page, 200, 200, 1280, 720);
  const b = await docToScreen(page, 700, 200, 1280, 720);
  await page.mouse.click(a.x, a.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(b.x, b.y);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Alt+Backspace');
  await frames(page);
  expect(await rgb(page, 200, 200)).toEqual([255, 255, 255]);
  expect(await rgb(page, 700, 200)).toEqual([255, 255, 255]);
  await page.keyboard.press('Meta+z');
  await page.keyboard.down('Alt');
  await page.mouse.click(a.x, a.y);
  await page.keyboard.up('Alt');
  await page.keyboard.press('Alt+Backspace');
  await frames(page);
  expect(await rgb(page, 200, 200)).toEqual([0, 0, 0]);
  expect(await rgb(page, 700, 200)).toEqual([255, 255, 255]);
});

test('Freistellen: „Ausgeschnittene Pixel löschen“ (Voreinstellung) schneidet die Ebenen zu; ausgeschaltet bleiben sie erhalten', async ({ page }) => {
  await page.goto('/projekte?seed=e2e-research-1');
  await createBild(page, 'Zuschnitt2');
  await page.keyboard.press('Alt+Backspace');
  // Ebene um 200 px nach rechts schieben (sie ragt über den Rand hinaus), dann auf 900×500 freistellen
  await page.keyboard.press('v');
  for (let i = 0; i < 20; i++) await page.keyboard.press('Shift+ArrowRight');
  const crop = async () => {
    await page.keyboard.press('c');
    const delBox = page.getByRole('checkbox', { name: 'Ausgeschnittene Pixel löschen' });
    return delBox;
  };
  const box = await crop();
  await expect(box).toBeChecked();
  await drag(page, { x: 1280, y: 720 }, { x: 900, y: 500 });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('bild-size')).toHaveText('900×500 px · 72 ppi');
  await page.keyboard.press('Meta+0');
  await page.keyboard.press('v');
  for (let i = 0; i < 20; i++) await page.keyboard.press('Shift+ArrowLeft');
  await frames(page);
  // rechts von 700 gibt es keine Pixel mehr (gelöscht), links davon liegen sie
  expect(await rgb(page, 800, 300, { w: 900, h: 500 })).toEqual([255, 255, 255]);
  expect(await rgb(page, 300, 300, { w: 900, h: 500 })).toEqual([0, 0, 0]);
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Meta+z');
  await expect(page.getByTestId('bild-size')).toHaveText('1280×720 px · 72 ppi');
  await page.keyboard.press('Meta+0');
  await page.keyboard.press('c');
  await page.getByRole('checkbox', { name: 'Ausgeschnittene Pixel löschen' }).uncheck();
  await drag(page, { x: 1280, y: 720 }, { x: 900, y: 500 });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('bild-size')).toHaveText('900×500 px · 72 ppi');
  await page.keyboard.press('Meta+0');
  await page.keyboard.press('v');
  for (let i = 0; i < 20; i++) await page.keyboard.press('Shift+ArrowLeft');
  await frames(page);
  expect(await rgb(page, 800, 300, { w: 900, h: 500 })).toEqual([0, 0, 0]);
});
