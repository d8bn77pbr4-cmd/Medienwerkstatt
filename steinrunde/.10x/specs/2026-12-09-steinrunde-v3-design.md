# Steinrunde v3 – Dynamisches Spielfeld, Bedienung, Joker, Navigationsschutz

Datum: 2026-12-09 · Auftrag: Master-Prompt v3 des Nutzers (Chat, 2026-12-09; Prioritäten 1–5 wie unten) · Vorgänger: v2-Spec vom 2026-12-08

## Entscheidungen des Nutzers (Rückfrage 2026-12-09)
- Referenz-Screenshots kamen nicht an → übliche Aufteilung (Tisch mittig, Mitspieler rund um den Tisch, Bank unten, Aktionen rechts); später nachjustierbar.
- Freigegebener Joker bleibt **neben der Reihe auf dem Tisch** liegen (loser Stein, muss im selben Zug eingebaut werden).
- Jokerregel: Grundregel (erst nach dem ersten Auslegen, im selben Zug wieder legen) + wählbare Hausregel **„Joker streng“** (freigegebener Joker nur mit zwei eigenen Steinen in einem Satz).
- Handy: Hoch- und Querformat; Zoom nur bis zu einer lesbaren Steingröße, danach Verschieben innerhalb des Tisches.

## Ursachen (Analyse)
- Scrollen auf dem MacBook: Der Tisch ist ein Scroll-Container mit fester Steingröße (Raster 13–30 Spalten nach Breite); Kopf, Spielerleiste, Bank (2 Reihen à ~82 px) und Aktionsleiste lassen ihm bei 1440×780 nur ~370 px → ab der 4. Reihe Scrollen. Es gibt keinen Zoom.
- Koordination: Spaltenzahl hängt von der Breite ab → beim Ändern der Breite wandern Sätze (Reflow); Ablegen auf einen Satz fügt stur an der Zeigerstelle ein (oft ungültig); Trennen nur durch Herausziehen; ganze Sätze nur per langem Druck.
- Joker: Freigeben ist regeltechnisch durch freies Umbauen erlaubt, aber die Bedienung kennt keinen Tausch.
- Wischen: `history`-Navigation ohne Schutz; Zurück-Geste wechselt die Route auf `/`.

## Lösung
1. **Spielfeld-Ebene mit Zoom (ADR-006):** Steine liegen in festen logischen Zellen (Zeile, Spalte) auf einer Ebene mit fester logischer Zellgröße. Die Ebene wird per `transform: translate() scale()` (GPU, 280 ms Übergang) so skaliert, dass die Bounding Box aller Sätze plus eine freie Reihe und Spalte sichtbar ist. Zoomstufen ×0,9; herauszoomen sofort nach dem Ablegen (nie während des Ziehens), hineinzoomen nur mit Reserve und 700 ms Ruhe. Mindest-Steinbreite: Desktop 20 px, Handy 24 px; reicht das nicht, scrollt nur der Tisch (Handy-Fallback). Positionen ändern sich durch Zoom nie.
2. **Eigenes Desktop-Layout (ADR-007):** ab 900×600: Mitspieler um den Tisch (1 Gegner oben, 2 links/rechts, 3 links/oben/rechts), Bank unten mittig, Aktionen rechts daneben, eigener Platz links unten, Beutel und Vollbild oben rechts. Handy hoch/quer mit eigenen Anordnungen. Nie Seiten-Scroll.
3. **Bedienung:** Einrasten (Ablegen auf/neben einen Satz setzt den Stein an die gültige Stelle, Vorschau grün/rot), Mehrfachauswahl (Tippen markiert mehrere, Ziehen nimmt alle mit), Trennen (Knopf „Trennen“ an der gewählten Stelle; langes Drücken nimmt den Satz ab diesem Stein mit – am ersten Stein den ganzen Satz), Reihen zusammenführen nach dem Ablegen (wie v2).
4. **Joker (ADR-008):** Zahlenstein auf einen Joker ziehen → passt er exakt (Reihe: genau die Position; Gruppe: fehlende Farbe), tauscht das Spiel: Zahlenstein rein, Joker als loser Stein rechts neben den Satz. Server bleibt Schiedsrichter (freies Umbauen + Tischprüfung); Hausregel „Joker streng“ serverseitig.
5. **Navigationsschutz und Wiederherstellung (ADR-009):** Schutz-Eintrag in der History während einer Partie; Zurück-Geste/-Taste öffnet „Spiel verlassen?“ statt zu navigieren. Laufender Zug (Tisch + Bank) wird lokal gesichert und nach Reload wiederhergestellt. Ränder: Abstand zum Bildschirmrand, `overscroll-behavior: none`, `touch-action: none` auf Spielflächen.
6. **Leistung:** Zoom nur über eine Transform-Eigenschaft; keine Tile-Renders beim Zoomen; Messung wie v2 plus Szenario „großer Tisch“.

## Akzeptanzkriterien
- MacBook-Größen 1280×800, 1440×900, 1512×982, 1728×1117 (Browser-Innenmaße abzüglich UI) und 1024×768: kein Seiten- oder Tisch-Scroll, auch mit 20 Sätzen.
- Mit wachsendem Tisch kleinere Zoomstufe; Steinpositionen (Zeile/Spalte) unverändert.
- Handy 390×844: Zurück (history.back) verlässt das Spiel nicht, Dialog erscheint; Reload im Zug stellt den Entwurf wieder her.
- Joker-Tausch: R5-J-R7 + R6 → R5-R6-R7 und J lose daneben; Zug nur gültig, wenn J verbaut ist; „streng“: J nur mit 2 eigenen Steinen.
- 60 FPS (p95 ≤ 17 ms) beim Zuschauen, Ziehen und Zoomen in der Emulation (iPhone 13, CPU 4×).
