# Steinrunde v2 – Design (2026-12-08)

Auftrag: Nutzerfeedback nach dem ersten Spielen (Lag, Zugablauf, Sortieren, Reihen, Optik). Prioritäten verbindlich in dieser Reihenfolge.

## 1. Pflichtziehen zu Zugbeginn (ADR-003)
- Ablauf: ZUG BEGINNT → STEIN ZIEHEN → SPIELEN → „ICH BIN FERTIG“ → NÄCHSTER.
- Der Server zieht beim Aktivieren eines Spielers im selben atomaren Zustandswechsel einen Stein für ihn (Zufall aus dem verdeckten Vorrat). Kein Client-Befehl „ziehen“ mehr; der Server lehnt ihn ab. Damit: kein doppeltes Ziehen (auch nicht bei Reconnect/Reload), keine Umgehung per manipulierter Anfrage.
- `turn.drawn` = gezogener Stein (nur in der eigenen Sicht), für Animation und Markierung.
- „ICH BIN FERTIG“ ohne Änderung ist erlaubt (Stein wurde schon gezogen). Leerer Vorrat: kein Ziehen; wer dann nichts legt, passt. Passen alle nacheinander bei leerem Vorrat → Runde endet (niedrigste Restsumme gewinnt).
- Entfernt: Ziehen-Knopf, Regeln „Ziehen beendet den Zug“ und „Steine bei Zeitablauf ziehen“.
- Zeitablauf: Tisch zurück auf Zugbeginn, optional Strafsteine, nächster Spieler.
- UI: Spielerbereich leuchtet, Hinweis „Du ziehst …“, Stein fliegt aus dem Beutel in die Bank und bleibt markiert; Tisch nach max. 600 ms freigegeben (bei „Bewegung reduzieren“ sofort).

## 2. Performance (ADR-005)
Gemessen (iPhone-13-Emulation, CPU ×4): Zuschauen eines Gegnerzugs 2112 Stilberechnungen, 474 ms Layout, 1283 ms Paint, 12 Ruckler > 50 ms in 5,6 s. Ursachen:
1. FLIP misst nach JEDEM Render alle Steine (`getBoundingClientRect`) und startet Animationen neu.
2. Jeder Entwurf und jeder Uhrtakt (4×/s) rendert den ganzen Spieltisch.
3. Teure Malerei: SVG-`feTurbulence` als Hintergrund jedes Steins, mehrlagige Schatten, `filter`, `backdrop-filter`.
Lösung: Positionen werden berechnet statt gemessen (Raster), Steine absolut mit `transform` + CSS-Transition; Animationen nur für die betroffenen Steine; Uhr als eigene Komponente mit CSS-Animation; Ziehen per Pointer Events ohne React-Updates, Geometrie einmal beim Start gecacht; Holz als vorgerendertes Bild; Steine mit wenigen Schatten, ohne Filter; `contain`.
Abnahme: gleiche Messung danach, Ziel deutlich weniger Layout/Stil/Paint und keine Ruckler.

## 3. Freies Sortieren (ADR-004)
- Bank: Slots mit Lücken (lineare Slotnummer, Spaltenzahl je Gerät). Ablegen auf freien Slot = genau dort; auf belegten = einschieben (Nachbarn rücken bis zur nächsten Lücke). Gespeichert pro Raum im Browser, überlebt Ziehen, Zugende, Reload. Sortieren nur auf Knopfdruck.
- Tisch: Zellenraster; ein Satz = waagrecht zusammenhängende Steine. Stein auf freie Zelle = neuer Satz dort; neben einen Satz = anlegen; auf einen Stein = einschieben; Stein aus der Mitte einer Reihe ziehen = Reihe teilt sich, bei Gruppen schließt sich die Lücke. Langes Drücken (400 ms) hebt den ganzen Satz an.
- Getrennt: (1) Bank-Anordnung (nur lokal), (2) Drag-Zustand (nur DOM), (3) lokaler Zugentwurf, (4) Serverzustand (Sätze), (5) Tisch-Anordnung (Positionen als Hinweis, kosmetisch).

## 4. Reihen zusammenführen
- Zwei gültige Reihen gleicher Farbe, die zusammen eine gültige Reihe ergeben (inkl. Joker, max. 13, Wrap nur mit Hausregel), werden zusammengeführt: lokal nach jedem Ablegen (nie während des Ziehens), serverseitig nach jedem gültigen Zug (kanonischer Tisch).
- Vor dem ersten Auslegen werden eigene neue Sätze nicht mit Tischsätzen verschmolzen (sonst wäre der Zug regelwidrig).

## 5.–8. Optik und Animation
- Steine: cremeweiß, Glanzkante, Fase, Dicke, weicher Schatten; Farben Schwarz #121212, Rot #d3121f, Blau #0a4fd0, Orange #f27a00; optionale Farbsymbole.
- Tisch: große Holzfläche (vorgerendert), warmes Licht, vertiefte Spielfläche, Raster nur beim Ziehen sichtbar; kompakte Holzbank.
- Animationen kurz (150–350 ms), nur `transform`/`opacity`.

## Nicht-Ziele
Konten, Chat, KI-Gegner.
