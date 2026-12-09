# Regeln und Regel-Editor

## Grundregeln (Profil „Klassisch“)

- 106 Steine: Zahlen 1–13 in vier Farben (Schwarz, Rot, Blau, Orange), je zweimal, dazu 2 Joker.
- Jeder bekommt 14 Steine. Wer beginnt, wird in Runde 1 ausgelost, danach reihum.
- **Zugablauf (Pflichtziehen):** Zug beginnt → der Server zieht automatisch einen Stein in die Bank → legen und umbauen → „ICH BIN FERTIG“ → nächster Spieler. Nach dem Zug wird nie mehr gezogen; einen Knopf „Stein ziehen“ gibt es nicht.
- **Gruppe:** 3–4 Steine gleicher Zahl, alle Farben verschieden.
- **Reihe:** mindestens 3 aufeinanderfolgende Zahlen einer Farbe (13 → 1 nur mit Hausregel „Reihen über 13 hinaus“).
- **Joker** ersetzt jeden Stein. Ein Satz nur aus Jokern ist ungültig. Joker zählt beim Auslegen wie der ersetzte Stein, in der Endabrechnung 30 Punkte.
- **Erstes Auslegen:** zusammen mindestens 30 Punkte, nur aus eigenen Steinen, ohne Tischsteine umzulegen.
- **Danach:** Tisch beliebig umbauen, solange am Ende alle Sätze gültig sind, mindestens ein eigener Stein gelegt wurde und kein Tischstein in die eigene Bank zurückwandert.
- Wer nicht legen kann oder will, beendet den Zug ohne zu legen (der gezogene Stein bleibt in der Bank). Ist der Beutel zu Zugbeginn leer, wird nichts gezogen und ein Zug ohne Legen zählt als Passen. Passen alle nacheinander, endet die Runde (niedrigste Restsumme gewinnt).
- **Ende:** Wer zuerst keine Steine mehr hat, gewinnt die Runde. Verlierer bekommen minus ihre Restsumme, der Gewinner die Summe davon.

Der Server prüft jeden Zug. Der Browser zeigt schon beim Legen an, welche Sätze gültig sind (grün) und welche nicht (rot), und zählt die Punkte fürs erste Auslegen mit.

## Einstellbare Werte

| Einstellung | Bereich | Standard |
|---|---|---|
| Startsteine | 7–20 | 14 |
| Mindestwert erstes Auslegen | 0–100 (0 = ohne) | 30 |
| Anzahl Joker | 0–4 | 2 |
| Strafwert Joker | 0–100 | 30 |
| Zeitlimit pro Zug | aus oder 15–600 s | aus |
| Strafsteine bei Zeitablauf (0 = der Zug endet nur) | 0–5 | 0 |
| Strafsteine für ungültigen Zug (statt Rücknahme) | 0–5 | 0 |
| Rückgängig erlaubt | an/aus | an |
| Reihen über 13 hinaus (12-13-1) | an/aus | aus |
| Joker streng tauschen | an/aus | aus |
| Notiz (eigene Hausregeln als Text) | bis 300 Zeichen | leer |

## Profile

Fest eingebaut: **Klassisch**, **Mit Zeitlimit** (60 s), **Locker** (kein Mindestwert fürs erste Auslegen), **Streng** (90 s, Strafsteine, kein Rückgängig, Joker streng tauschen). Eingebaute Profile sind schreibgeschützt; „Als eigenes Profil kopieren“ erzeugt eine bearbeitbare Kopie.

Eigene Profile: anlegen, bearbeiten, duplizieren, löschen (Menü „Hausregeln“). Sie liegen im Browser. Der Gastgeber wählt das Profil in der Lobby; beim Start wird ein unveränderlicher Schnappschuss im Raum gespeichert. Spätere Änderungen am Profil betreffen laufende Partien nicht.

## Änderungen v2 (2026-12-09)

- Pflichtziehen zu Zugbeginn, serverseitig (ADR-003). Der frühere Knopf „Stein ziehen“, die Einstellung „Ziehen beendet den Zug“ und „Steine bei Zeitablauf ziehen“ sind entfallen. Ältere Räume werden beim Laden umgestellt.
- Nach jedem gültigen Zug fügt der Server angrenzende Reihen derselben Farbe zusammen (z. B. Blau 3-4-5 und Blau 6-7-8 → 3–8), auch mit Joker, solange das Ergebnis gültig bleibt.

## Änderungen v3 (2026-12-09)

- **Joker tauschen (Grundregel):** Wer schon ausgelegt hat, darf einen Joker vom Tisch durch genau den Stein ersetzen, für den er steht (in einer Reihe die fehlende Zahl, in einer Gruppe eine fehlende Farbe). Der befreite Joker muss im selben Zug wieder in einen gültigen Satz – zurück auf die Bank darf er nie. Vor der ersten Auslage geht das nicht. Der Server prüft das wie jeden Umbau.
- **Hausregel „Joker streng tauschen“:** Ein Joker, der aus seinem Satz genommen wurde (sein neuer Satz enthält keinen anderen Stein aus dem alten), darf nur in einen Satz mit mindestens zwei Steinen, die der Spieler in diesem Zug von seiner Bank legt. Serverseitig geprüft (Fehler „joker-strict“, bei Strafregel mit Strafsteinen).
- Zwischenstände während des Zugs dürfen ungültig sein; geprüft wird erst bei „ICH BIN FERTIG“. Reihen, die sich fortsetzen, fügt der Browser nur für den gerade geänderten Satz zusammen; der Server fügt beim Abschluss wie bisher alle zusammen.
