# QA – steinrunde-v3 (2026-12-09)

## Strategie
- Unit: `zoom.test.ts` (Stufen, Hysterese, kein Scrollen auf Desktop-Flächen, Scroll-Rückfall), `layout.test.ts` (Einrasten, Block, Magnet, gültige Reihenfolge, Joker-Tausch Reihe/Gruppe, Trennen, `wrap`, Fokus-Zusammenfügen), `game.test.ts`/`rules.test.ts` (Hausregel streng, Grundregel).
- Browser `tests/e2e/v3.mjs` mit Testszenarien (`TEST_HOOKS`): 21 Sätze, 5 Desktop-Größen, Joker per Drag, Mehrfachauswahl, Trennen, langer Druck, Handy hoch/quer, Zurück-Geste, Reload.
- Bestehende Suiten (Protokoll, 2 Browsertests) unverändert grün.
- Leistung: neues Szenario „voller Tisch“ (21 Sätze).

## Ergebnis lokal
- typecheck ok, Unit 78/78, Protokoll 20/20, Browser 13/13, v3 15/15.
- Perf (iPhone 13, CPU 4×): drag 59,2 FPS p95 16,8 ms; Zuschauen 58,9 FPS; voller Tisch 58,9 FPS, 1 Ruckler, längste Task 71 ms (beim Ablegen).

## Gefundene Fehler
- Keine offenen. Testartefakt: der Test-Hook setzt nur übergebene Bänke (doppelte Steine möglich, wenn man nicht alle Bänke angibt) – nur für Tests.

## Gates
- Abnahmekriterien der Spec erfüllt (lokal). Live-Prüfung nach Deploy in `reviews/2026-12-09-v3-qa-report.md`.
