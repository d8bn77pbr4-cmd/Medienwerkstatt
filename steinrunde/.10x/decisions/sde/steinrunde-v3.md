# SDE – steinrunde-v3 (2026-12-09)

## Gebaut
- `src/client/game/zoom.ts` (neu): logische Zelle 56×76 / 60×88, Stufen sMax·0,9^k bis sMin, `chooseZoom` (heraus sofort, herein nur mit Reserve +2 Spalten/+1 Zeile), `zoomAt` (Ausrichtung, Scroll-Rückfall bei sMin), `contentOf`.
- `Board.tsx` neu: eine `.board-plane` mit `translate3d + scale`, Übergang 280 ms; Herein-Zoom nach 700 ms Ruhe und nie bei `body.is-dragging`; meldet `{cap, wrap}`. `geometry.cellAt` rechnet mit Skalierung und Versatz.
- `layout.ts`: `wrap` (sichtbare Breite) für `findSpot`, `validInOrder`, `ordered`, `addSet`, `removeTiles`, `splitSet`, `jokerSwapOk`, `swapJoker`, `dropTiles` (Joker-Tausch → gültige Stelle nächst dem Zeiger → beliebige gültige Ordnung → am Zeiger; Lücke zwischen zwei Sätzen verbindet; Magnet bis 2 Felder), `mergeLayoutRuns(…, focus)`.
- `useDrag.ts`: Quelle `tiles` (Block), Gruppe = Auswahl, langer Druck hebt Satz bzw. Rest ab dem Stein, Markierung `good/bad/swap`, Ziel-Skalierung mit Zoom.
- `GameScreen.tsx`: Mehrfachauswahl, Tipp-Bedienung für Blöcke, „Trennen“, freie Joker (Leuchten, automatisch ausgewählt, Hinweis), Layout-Klassen `desk/phone/phone-land`, Sitzplätze links/oben/rechts, eigener Platz, Vollbild, History-Guard mit Dialog, Sicherung `sr.work.CODE` und Wiederherstellung.
- Regeln: `jokerStrict` (settings, Profil „Streng“, Editor-Schalter), `strictJokerError` in `shared/rules.ts`, geprüft in `validateMove` (Server) und `analyze` (Browser).
- Worker: `POST /api/rooms/:code/test` nur mit `TEST_HOOKS=1` (Szenarien für Tests).
- CSS: Zoom-Ebene, Vorschau-Farben, Desktop-Raster (3 Spalten, Bereiche je Sitzzahl), Handy-Querformat als Klasse statt Media-Query, Randabstand gegen die Zurück-Geste.

## Abweichungen vom Plan
- Auto-Zusammenfügen im Browser nur für den geänderten Satz (sonst würde „Trennen“ sofort rückgängig gemacht); der Server fügt beim Abschluss weiter alle zusammen.
- Neue Sätze per „+ Neuer Satz“ an der ersten freien Stelle oben links (kompakter Tisch, weniger Herauszoomen).
- Kein `beforeunload`-Dialog: der Zug übersteht den Reload ohnehin.

## Technische Schulden
- `GameScreen.tsx` ist groß (≈ 650 Zeilen); Auswahl-/Ablage-Logik könnte in einen Hook.
- Hereinzoomen ist zeitgesteuert; ein expliziter Zoom-Knopf fehlt (bewusst, YAGNI).
