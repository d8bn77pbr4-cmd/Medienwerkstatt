import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DEFAULT_PX_PER_SEC, ROW_H, RULER_H, frameToX, viewOf } from '../../src/features/werkstatt/timelineCanvas';

// Feste Uhr wie in werkstatt.spec.ts: Auftrag #1 (Seed e2e-film) ist ein Video-Auftrag, 1920×1080 bei 25 fps.
const FIXED = '2026-11-23T12:00:00+01:00';
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const FPS = 25;
const VIEW = viewOf(DEFAULT_PX_PER_SEC, FPS, 0);
const Y_V1 = RULER_H + ROW_H.video * 1.5;
const Y_A1 = RULER_H + 2 * ROW_H.video + ROW_H.audio * 0.5;

test.use({ timezoneId: 'Europe/Berlin', locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
});

const clipList = (page: Page) => page.getByRole('list', { name: 'Clips in der Timeline' }).getByRole('button');
const seqLength = (page: Page) => page.getByTestId('seq-length');
const switcher = (page: Page) => page.getByRole('group', { name: 'Linke Leiste' });
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true });
const transitionEntry = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name} V1 · \\d+ Bilder$`) });
const slider = (page: Page, label: string) => page.getByLabel(label, { exact: true });

async function openWerkstatt(page: Page, query = '') {
  await page.goto(`/auftraege/A01?seed=e2e-film${query ? `&${query}` : ''}`);
  await page.getByRole('button', { name: 'In der Werkstatt öffnen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Auftrag #1');
}

/** Clip 1: 0–2 s (3 s Überhang hinten), Clip 2: 2–6 s (ab Quelle 1 s, also 1 s Überhang vorn); Schnitt bei Bild 50. */
async function twoClips(page: Page) {
  const bin = page.getByRole('region', { name: 'Medienbibliothek' });
  await bin.getByRole('button', { name: 'Importieren' }).click();
  await bin.getByRole('button', { name: 'e2e-clip.webm', exact: true }).dblclick();
  await page.keyboard.press('i');
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('o');
  await page.keyboard.press(',');
  await bin.getByRole('button', { name: 'e2e-clip2.webm', exact: true }).dblclick();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('i');
  await page.keyboard.press(',');
  await expect(seqLength(page)).toHaveText('00:00:06:00');
}

/** Ein Eintrag der Clip-Liste (nur für Tastatur und Vorlesen sichtbar): fokussieren und mit Enter wählen. */
async function choose(page: Page, name: RegExp) {
  const entry = page.getByRole('list', { name: 'Clips in der Timeline' }).getByRole('button', { name });
  await entry.focus();
  await page.keyboard.press('Enter');
}

async function openEffects(page: Page) {
  await switcher(page).getByRole('button', { name: 'Effekte' }).click();
  await expect(page.getByRole('tree', { name: 'Effekte' })).toBeVisible();
}

async function timelinePoint(page: Page, frame: number, y: number) {
  const box = await page.getByTestId('timeline-canvas').boundingBox();
  if (!box) throw new Error('keine Timeline');
  return { x: box.x + frameToX(frame, VIEW), y: box.y + y };
}

/** Ziehen per Maus (HTML5 bzw. Zeiger-Weg), `check` läuft vor dem Loslassen. */
async function dragEffect(page: Page, source: Locator, to: { x: number; y: number }, check?: () => Promise<void>) {
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  if (!from) throw new Error('kein Effekt');
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + from.height / 2 + 12, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await check?.();
  await page.mouse.up();
}

test('Bedienfeld „Effekte“: Ordner, Suche, Baum mit Tastatur, Suchfeld per / und ⌘F', async ({ page }) => {
  await openWerkstatt(page);
  await expect(switcher(page).getByRole('button', { name: 'Medienbibliothek' })).toHaveAttribute('aria-pressed', 'true');
  await openEffects(page);
  await expect(switcher(page).getByRole('button', { name: 'Effekte' })).toHaveAttribute('aria-pressed', 'true');
  // Der Medienbereich bleibt im Hintergrund erhalten, ist aber verborgen.
  await expect(page.getByRole('region', { name: 'Medienbibliothek' })).toBeHidden();

  const folders = ['Videoübergänge', 'Looks', 'Belichtung', 'Soundeffekte', 'Eigene (Importiert)'];
  for (const f of folders) await expect(page.getByRole('treeitem', { name: f, exact: true })).toBeVisible();
  for (const n of ['Kreuzblende', 'Blende über Schwarz', 'Blende über Weiß', 'Wischen links', 'Wischen rechts', 'Wischen oben', 'Wischen unten', 'Schieben links', 'Schieben rechts', 'Kreis auf', 'Kreis zu', 'Auflösen']) {
    await expect(item(page, n)).toBeVisible();
  }
  for (const n of ['Warm', 'Kalt', 'Teal & Orange', 'Schwarzweiß', 'Kontrast+', 'Vintage', 'Nacht', 'Entsättigt']) await expect(item(page, n)).toBeVisible();
  for (const n of ['+1 Blende', '−1 Blende', '+½ Blende', '−½ Blende', 'Auto-Kontrast leicht']) await expect(item(page, n)).toBeVisible();
  for (const n of ['Whoosh', 'Swoosh', 'Klick', 'Pop', 'Impact', 'Riser', 'Ding', 'Raumton']) await expect(item(page, n)).toBeVisible();

  // Suche: findet über Namen und Hinweise, ohne Treffer eine ruhige Meldung.
  const search = page.getByRole('searchbox', { name: 'Effekte durchsuchen' });
  await search.fill('wischen');
  await expect(page.getByTestId('fx-item')).toHaveCount(4);
  await search.fill('schwarz');
  await expect(item(page, 'Blende über Schwarz')).toBeVisible();
  await expect(item(page, 'Schwarzweiß')).toBeVisible();
  await search.fill('qwertz');
  await expect(page.getByText('Keine Effekte für „qwertz“.')).toBeVisible();
  await search.fill('');
  await expect(item(page, 'Warm')).toBeVisible();

  // Baum mit der Tastatur: Pfeile bewegen, ← klappt zu, → klappt auf.
  await page.getByRole('treeitem', { name: 'Videoübergänge', exact: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('treeitem', { name: 'Videoübergänge', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(item(page, 'Wischen links')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(item(page, 'Wischen links')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Kreuzblende')).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('treeitem', { name: 'Eigene (Importiert)', exact: true })).toBeFocused();

  // `/` und ⌘F springen ins Suchfeld (auch aus der Timeline und vom Medienbereich aus).
  await page.getByRole('treeitem', { name: 'Looks', exact: true }).focus();
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await switcher(page).getByRole('button', { name: 'Medienbibliothek' }).click();
  await expect(page.getByRole('region', { name: 'Medienbibliothek' })).toBeVisible();
  await page.keyboard.press('Meta+f');
  await expect(search).toBeFocused();
  await expect(page.getByRole('tree', { name: 'Effekte' })).toBeVisible();
});

for (const way of ['html5', 'zeiger'] as const) {
  test(`Übergang auf den Schnitt ziehen (${way}): Zielmarke, ein Schritt Rückgängig`, async ({ page }) => {
    await openWerkstatt(page, way === 'zeiger' ? 'dnd=zeiger' : '');
    await twoClips(page);
    await openEffects(page);
    const cut = await timelinePoint(page, 50, Y_V1);
    // Mitten im Clip gilt der Übergang nicht: keine Zielmarke, nichts passiert.
    const middle = await timelinePoint(page, 25, Y_V1);
    await dragEffect(page, item(page, 'Wischen links'), middle, async () => {
      await expect(page.getByTestId('fx-target')).toHaveCount(0);
    });
    await expect(transitionEntry(page, 'Wischen links')).toHaveCount(0);

    await dragEffect(page, item(page, 'Wischen links'), { x: cut.x + 4, y: cut.y }, async () => {
      await expect(page.getByTestId('fx-target')).toHaveAttribute('data-kind', 'cut');
      if (way === 'zeiger') await expect(page.locator('.mw-drag-ghost')).toHaveText('Wischen links');
    });
    await expect(page.getByTestId('fx-target')).toHaveCount(0);
    await expect(transitionEntry(page, 'Wischen links')).toHaveAccessibleName('Wischen links V1 · 25 Bilder');
    // Ein Schritt Rückgängig nimmt den Übergang weg, Wiederholen bringt ihn zurück.
    await page.keyboard.press('Meta+z');
    await expect(transitionEntry(page, 'Wischen links')).toHaveCount(0);
    await page.keyboard.press('Meta+Shift+z');
    await expect(transitionEntry(page, 'Wischen links')).toHaveCount(1);
  });
}

test('Übergang auf den Rand eines Clips ziehen: dort, wo ein Nachbar anstößt', async ({ page }) => {
  await openWerkstatt(page);
  await twoClips(page);
  await openEffects(page);
  // Ende von Clip 1 (Bild 50) liegt am Schnitt: knapp links davon, im Clip, aber nahe dem Ende.
  const nearEnd = await timelinePoint(page, 47, Y_V1);
  await dragEffect(page, item(page, 'Kreis auf'), nearEnd, async () => {
    await expect(page.getByTestId('fx-target')).toHaveAttribute('data-kind', 'cut');
  });
  await expect(transitionEntry(page, 'Kreis auf')).toHaveCount(1);
  // Anfang von Clip 1 hat keinen Nachbarn: keine Zielmarke.
  const start = await timelinePoint(page, 1, Y_V1);
  await dragEffect(page, item(page, 'Auflösen'), start, async () => {
    await expect(page.getByTestId('fx-target')).toHaveCount(0);
  });
  await expect(transitionEntry(page, 'Auflösen')).toHaveCount(0);
});

test('⌘D und Doppelklick: Standardübergang, Stil auf gewähltem Übergang wechseln, Auswahl am Clip', async ({ page }) => {
  await openWerkstatt(page);
  await twoClips(page);
  await openEffects(page);
  // ⌘D: Kreuzblende am nächsten Schnitt.
  await page.keyboard.press('Meta+d');
  await expect(transitionEntry(page, 'Überblendung')).toHaveAccessibleName('Überblendung V1 · 25 Bilder');
  // Übergang wählen, Doppelklick auf „Schieben links“ ersetzt den Stil (Dauer bleibt).
  await choose(page, /^Überblendung V1/);
  await item(page, 'Schieben links').dblclick();
  await expect(transitionEntry(page, 'Schieben links')).toHaveAccessibleName('Schieben links V1 · 25 Bilder');
  await expect(page.getByLabel('Übergang', { exact: true })).toHaveValue('pushLeft');
  // Der Stil lässt sich auch im Inspektor ändern.
  await page.getByLabel('Übergang', { exact: true }).selectOption('circleClose');
  await expect(transitionEntry(page, 'Kreis zu')).toHaveCount(1);
  await page.keyboard.press('Meta+z');
  await expect(transitionEntry(page, 'Schieben links')).toHaveCount(1);
  // Mit gewähltem Clip: Enter im Baum wendet auf den Schnitt am Clip-Ende an.
  await choose(page, /^V1 · e2e-clip\.webm/);
  await item(page, 'Blende über Weiß').focus();
  await page.keyboard.press('Enter');
  await expect(transitionEntry(page, 'Blende über Weiß')).toHaveCount(1);
});

test('Look auf einen Clip: Doppelklick auf die Auswahl und Ziehen, im Inspektor sichtbar, ein Schritt Rückgängig', async ({ page }) => {
  await openWerkstatt(page);
  await twoClips(page);
  await openEffects(page);
  // Ohne Auswahl: ruhiger Hinweis.
  await item(page, 'Warm').dblclick();
  await expect(page.getByRole('status').filter({ hasText: 'Wähle zuerst einen oder mehrere Clips' })).toBeVisible();
  await choose(page, /^V1 · e2e-clip\.webm/);
  await item(page, 'Warm').dblclick();
  await page.getByRole('tab', { name: 'Farbe' }).click();
  await expect(slider(page, 'Temperatur (Temperature)')).toHaveValue('30');
  await expect(slider(page, 'Sättigung (Saturation)')).toHaveValue('8');
  // Belichtung addiert zu den vorhandenen Werten.
  await item(page, '+1 Blende').dblclick();
  await expect(slider(page, 'Belichtung (Exposure)')).toHaveValue('1.05');
  await item(page, '+1 Blende').dblclick();
  await expect(slider(page, 'Belichtung (Exposure)')).toHaveValue('2');
  // Ziehen auf den zweiten Clip (er ist nicht gewählt): Look ersetzt dort die Farbe.
  const second = await timelinePoint(page, 100, Y_V1);
  await dragEffect(page, item(page, 'Schwarzweiß'), second, async () => {
    await expect(page.getByTestId('fx-target')).toHaveAttribute('data-kind', 'clip');
  });
  await choose(page, /^V1 · e2e-clip2\.webm/);
  await expect(slider(page, 'Sättigung (Saturation)')).toHaveValue('-100');
  // Rückgängig: genau ein Schritt je Anwendung.
  await page.keyboard.press('Meta+z');
  await expect(slider(page, 'Sättigung (Saturation)')).toHaveValue('0');
  await choose(page, /^V1 · e2e-clip\.webm/);
  await expect(slider(page, 'Belichtung (Exposure)')).toHaveValue('2');
  await page.keyboard.press('Meta+z');
  await expect(slider(page, 'Belichtung (Exposure)')).toHaveValue('1.05');
  await page.keyboard.press('Meta+z');
  await expect(slider(page, 'Belichtung (Exposure)')).toHaveValue('0.05');
  await expect(slider(page, 'Temperatur (Temperature)')).toHaveValue('30');
  await page.keyboard.press('Meta+z');
  await expect(slider(page, 'Temperatur (Temperature)')).toHaveValue('0');
  await expect(slider(page, 'Belichtung (Exposure)')).toHaveValue('0');
});

for (const way of ['html5', 'zeiger'] as const) {
  test(`Soundeffekt (${way}): auf die Tonspur ziehen und per Doppelklick am Abspielkopf einfügen, wird Projektmedium`, async ({ page }) => {
    await openWerkstatt(page, way === 'zeiger' ? 'dnd=zeiger' : '');
    await twoClips(page);
    await openEffects(page);
    const at = await timelinePoint(page, 3 * FPS, Y_A1);
    await dragEffect(page, item(page, 'Whoosh'), at, async () => {
      await expect(page.getByTestId('drop-hint')).toContainText('Überschreiben · A1 · 00:00:03:00');
    });
    await expect(clipList(page).filter({ hasText: 'A1 · Whoosh.wav' })).toHaveCount(1);
    await expect(clipList(page).filter({ hasText: 'A1 · Whoosh.wav · 00:00:03:00 bis 00:00:04:05' })).toHaveCount(1);
    // Es steht als Medium im Projekt (wie ein Import).
    await switcher(page).getByRole('button', { name: 'Medienbibliothek' }).click();
    await expect(page.getByRole('region', { name: 'Medienbibliothek' }).getByRole('button', { name: 'Whoosh.wav', exact: true })).toBeVisible();
    await page.keyboard.press('Meta+z');
    await expect(clipList(page).filter({ hasText: 'Whoosh.wav' })).toHaveCount(0);
    // Doppelklick: am Abspielkopf (nach dem Einfügen der Clips bei 6 s) auf der Zielspur A1; das Medium wird wiederverwendet.
    await openEffects(page);
    await item(page, 'Whoosh').dblclick();
    await expect(clipList(page).filter({ hasText: 'A1 · Whoosh.wav · 00:00:06:00 bis 00:00:07:05' })).toHaveCount(1);
    await switcher(page).getByRole('button', { name: 'Medienbibliothek' }).click();
    await expect(page.getByRole('region', { name: 'Medienbibliothek' }).getByRole('button', { name: /^Whoosh/ })).toHaveCount(1);
  });
}

test('Eigene: LUT und Sound importieren, anwenden, entfernen (mit Bestätigung)', async ({ page }) => {
  await openWerkstatt(page);
  await twoClips(page);
  await openEffects(page);
  await expect(page.getByText('Noch nichts importiert.')).toBeVisible();
  await page.getByRole('button', { name: 'LUT importieren …' }).click();
  await expect(item(page, 'e2e-look')).toBeVisible();
  await page.getByRole('button', { name: 'Sound importieren …' }).click();
  await expect(item(page, 'e2e-ton')).toBeVisible();

  // LUT auf den gewählten Clip: erscheint im Inspektor › Farbe, ein Schritt Rückgängig.
  await choose(page, /^V1 · e2e-clip\.webm/);
  await item(page, 'e2e-look').dblclick();
  await page.getByRole('tab', { name: 'Farbe' }).click();
  await expect(page.getByTestId('custom-lut')).toContainText('Eigene LUT: e2e-look');
  await page.keyboard.press('Meta+z');
  await expect(page.getByTestId('custom-lut')).toHaveCount(0);
  await page.keyboard.press('Meta+Shift+z');
  await expect(page.getByTestId('custom-lut')).toBeVisible();
  await page.getByRole('button', { name: 'LUT entfernen' }).click();
  await expect(page.getByTestId('custom-lut')).toHaveCount(0);

  // Eigener Sound: Doppelklick legt ihn am Abspielkopf auf A1.
  await item(page, 'e2e-ton').dblclick();
  await expect(clipList(page).filter({ hasText: 'A1 · e2e-ton.wav' })).toHaveCount(1);

  // Entfernen verlangt eine Bestätigung; Abbrechen lässt alles, Bestätigen nimmt den Eintrag aus der Bibliothek.
  await page.getByRole('button', { name: '„e2e-look“ aus Bibliothek entfernen' }).click();
  await expect(page.getByRole('group', { name: 'Aus Bibliothek entfernen' })).toContainText('Dateien, die schon in Projekten liegen, bleiben dort');
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(item(page, 'e2e-look')).toBeVisible();
  await page.getByRole('button', { name: '„e2e-look“ aus Bibliothek entfernen' }).click();
  await page.getByRole('button', { name: 'Aus Bibliothek entfernen', exact: true }).click();
  await expect(item(page, 'e2e-look')).toHaveCount(0);
  // Der Sound im Projekt bleibt.
  await expect(clipList(page).filter({ hasText: 'A1 · e2e-ton.wav' })).toHaveCount(1);
});

/** Programm-Bild auf 64×36 verkleinert: Farbe an normierten Stellen (x, y ∈ 0…1). */
const sampleProgram = (page: Page, points: [number, number][]) =>
  page.evaluate((pts) => {
    const src = document.querySelector<HTMLElement>('[aria-label="Programm-Monitor"], section[aria-label="Programm-Monitor"]')?.querySelector<HTMLCanvasElement>('canvas.monitor-canvas')
      ?? Array.from(document.querySelectorAll<HTMLCanvasElement>('canvas.monitor-canvas')).pop()!;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 36;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(src, 0, 0, 64, 36);
    return pts.map(([x, y]) => Array.from(ctx.getImageData(Math.floor(x * 64), Math.floor(y * 36), 1, 1).data.slice(0, 3)));
  }, points);

async function seek(page: Page, frame: number) {
  const box = await page.getByTestId('timeline-canvas').boundingBox();
  if (!box) throw new Error('keine Timeline');
  await page.mouse.click(box.x + frameToX(frame, VIEW), box.y + RULER_H / 2);
  const f = (n: number) => String(n).padStart(2, '0');
  await expect(page.getByRole('region', { name: 'Programm-Monitor' }).getByRole('timer')).toHaveText(`00:00:${f(Math.floor(frame / FPS))}:${f(frame % FPS)}`.replace(/^00:00:00:/, '00:00:00:'));
}

test('Vorschau: Wischen und eigene LUT sind im Programm-Monitor zu sehen (WebGL)', async ({ page }) => {
  await openWerkstatt(page);
  await twoClips(page);
  await openEffects(page);
  await choose(page, /^V1 · e2e-clip\.webm/);
  await item(page, 'Wischen links').dblclick();
  await expect(transitionEntry(page, 'Wischen links')).toHaveCount(1);
  const P: [number, number][] = [[0.2, 0.12], [0.8, 0.12]];
  await seek(page, 70);
  await page.waitForTimeout(600);
  const [bLeft, bRight] = await sampleProgram(page, P);
  // Bild 50 liegt in der Mitte der Blende: rechts schon das zweite Bild (Testbild-Balken), links noch das erste.
  await seek(page, 50);
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  await expect.poll(async () => dist((await sampleProgram(page, P))[1], bRight), { message: 'rechts: zweites Bild' }).toBeLessThan(30);
  await expect.poll(async () => dist((await sampleProgram(page, P))[0], bLeft), { message: 'links: noch das erste Bild' }).toBeGreaterThan(40);
  // Eigene LUT (R halbiert, B angehoben) auf das zweite Clip: im Programm sichtbar.
  await page.getByRole('button', { name: 'LUT importieren …' }).click();
  await expect(item(page, 'e2e-look')).toBeVisible();
  await seek(page, 70);
  const bars: [number, number][] = [0.07, 0.21, 0.36, 0.5, 0.64, 0.79, 0.93].map((x) => [x, 0.12]);
  const before = await sampleProgram(page, bars);
  await choose(page, /^V1 · e2e-clip2\.webm/);
  await item(page, 'e2e-look').dblclick();
  await expect(page.getByRole('tab', { name: 'Farbe' })).toBeVisible();
  await expect
    .poll(async () => {
      const after = await sampleProgram(page, bars);
      return after.some((c, i) => before[i][0] > 100 && Math.abs(c[0] - before[i][0] * 0.5) < 14 && c[2] >= 120);
    })
    .toBe(true);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`keine axe-Verstöße im Bedienfeld „Effekte“ (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWerkstatt(page);
    await twoClips(page);
    await openEffects(page);
    await page.getByRole('button', { name: 'LUT importieren …' }).click();
    await expect(item(page, 'e2e-look')).toBeVisible();
    await page.getByRole('button', { name: '„e2e-look“ aus Bibliothek entfernen' }).click();
    const results = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}
