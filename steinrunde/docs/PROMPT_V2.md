# Rummikub Online – überarbeitete Spezifikation (v2)

## 1. Ziel
Eine private Online-Rummikub-App für 2 bis 4 Freunde. Sie wirkt wie eine installierte App und fühlt sich an wie ein Abend am echten Holztisch: gemütlich, warm beleuchtet, mit echt wirkenden Steinen.

## 2. Priorität
1. Gemütliches, hochwertiges Design (Wohnzimmer, Holztisch).
2. Realistische Steine, die sich wie Kunststoffsteine anfühlen.
3. Flüssige Bewegungen, besonders beim Ziehen und Ablegen.
4. Vollständig korrekte Regeln, serverseitig geprüft.
5. Zuverlässiger Multiplayer.
6. Speicherbare Hausregeln.
7. Einfache Bedienung auf Handy, Tablet und Mac.
8. Kostenlose Infrastruktur.

## 3. Technik (verbindlich)
- Frontend: React, TypeScript, CSS. Installierbar als PWA.
- Hosting: Cloudflare Workers mit statischen Assets (Subdomain `workers.dev`).
- Backend: Supabase (Postgres, Realtime, Row Level Security). Kein eigener Server.
- Keine kostenpflichtigen Dienste, keine KI-APIs, kein Service-Role-Key im Browser.
- Die Zugprüfung läuft in Postgres-Funktionen (atomar, mit Zugnummer).
- Die Regellogik existiert einmal als TypeScript (Referenz und Tests) und einmal in SQL. Beide werden durch dieselben Testfälle geprüft.

## 4. Spielsteine und Aufbau
- 106 Steine: 4 Farben, Zahlen 1 bis 13, jede Kombination zweimal, 2 Joker (einstellbar).
- Jeder Spieler erhält 14 Steine. Der Rest liegt verdeckt im Sack.
- Kein Spieler sieht fremde Steine oder den Sackinhalt. Der Sack zeigt nur seine Anzahl.

## 5. Legen von Steinen (neu)
Das ist die wichtigste Bedienanforderung:
- **Drag and Drop:** Steine werden aus der persönlichen Steinebank per Ziehen auf den Tisch gelegt. Unterstützt werden Maus, Trackpad und Touch.
- **Freie Platzierung:** Der Tisch ist eine große Fläche. Steine landen dort, wo man sie ablegt, und rasten an einer Gruppe oder Reihe ein, wenn sie passen.
- **Gruppen:** gleiche Zahl, verschiedene Farben (3 oder 4 Steine).
- **Reihen (Farbfolgen):** aufeinanderfolgende Zahlen derselben Farbe, mindestens 3 Steine. Der Spieler legt die Reihe in einer Farbe, von Zahl zu Zahl, nebeneinander.
- Steine auf dem Tisch können während des Zugs wieder verschoben werden, aber nur bis zum Zugende.
- Jeder Zug kann vollständig zurückgesetzt werden.

## 6. Zugregeln
- Erste Auslage: 30, 40 oder 50 Punkte oder individueller Wert, nur mit eigenen Steinen.
- Nach der ersten Auslage darf man bestehende Kombinationen verändern.
- Am Zugende ist jeder Tischstein Teil einer gültigen Kombination.
- Pro Zug mindestens ein eigener Stein gelegt, oder ein Stein gezogen.
- Ungültige Züge werden nicht gespeichert und mit verständlicher Meldung abgewiesen.
- Joker können durch den passenden Stein ersetzt werden und müssen dann im selben Zug wieder gelegt werden.

## 7. Zahlenfolge über 13 hinaus (Option, Standard aus)
Wenn aktiviert, sind 12-13-1 und 13-1-2 gültig. Keine doppelten Positionen, maximal 13 Steine pro Reihe.

## 8. Multiplayer
- Private Räume mit Spielcode und Einladungslink.
- Host startet, sobald 2 bis 4 Spieler da sind.
- Echtzeit-Sync über Supabase Realtime.
- Verbindungsabbruch: Platz bleibt 120 Sekunden reserviert, danach darf der Host den Platz freigeben.
- Regeln einer laufenden Partie sind unveränderlich.

## 9. Regel-Editor
- Hausregel-Profile dauerhaft speichern, duplizieren, bearbeiten.
- Jede Einstellung wirkt auf die Spielmechanik. Laufende Spiele behalten ihre Regelkopie.

## 10. Design
- Holztisch mit Maserung und weichen Schatten. Ruhige Erdtöne, warmes Licht.
- Steine: Elfenbein-Kunststoff, leichter Glanz, erhöhte Kanten, große Zahlen.
- Steinebank: angewinkelt, mit Holzleiste, Steine verschiebbar und sortierbar.
- Animationen: nur GPU-Eigenschaften (transform, opacity), 60 FPS, `prefers-reduced-motion` respektieren.

## 11. Abnahme (Definition of Done)
Eine Phase ist fertig, wenn:
- die Tests der Phase grün laufen,
- die Funktion im Browser ausprobiert wurde,
- nicht vorhandene Funktionen klar als offen markiert sind.

## 12. Offene Fragen an den Auftraggeber
Siehe Nachricht. Bis zur Antwort gelten die markierten Annahmen.
