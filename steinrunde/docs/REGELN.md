# Regeln und Regel-Editor

## Grundregeln (Profil „Klassisch“)

- 106 Steine: Zahlen 1–13 in vier Farben (Schwarz, Rot, Blau, Orange), je zweimal, dazu 2 Joker.
- Jeder bekommt 14 Steine. Wer beginnt, wird in Runde 1 ausgelost, danach reihum.
- **Gruppe:** 3–4 Steine gleicher Zahl, alle Farben verschieden.
- **Reihe:** mindestens 3 aufeinanderfolgende Zahlen einer Farbe (13 → 1 nur mit Hausregel „Reihen über 13 hinaus“).
- **Joker** ersetzt jeden Stein. Ein Satz nur aus Jokern ist ungültig. Joker zählt beim Auslegen wie der ersetzte Stein, in der Endabrechnung 30 Punkte.
- **Erstes Auslegen:** zusammen mindestens 30 Punkte, nur aus eigenen Steinen, ohne Tischsteine umzulegen.
- **Danach:** Tisch beliebig umbauen, solange am Ende alle Sätze gültig sind, mindestens ein eigener Stein gelegt wurde und kein Tischstein in die eigene Bank zurückwandert.
- Wer nicht legen kann oder will: einen Stein ziehen (Zug endet). Ist der Beutel leer: passen. Passen alle nacheinander, endet die Runde (niedrigste Restsumme gewinnt).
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
| Steine bei Zeitablauf ziehen | 0–3 | 1 |
| Strafsteine bei Zeitablauf | 0–5 | 0 |
| Strafsteine für ungültigen Zug (statt Rücknahme) | 0–5 | 0 |
| Rückgängig erlaubt | an/aus | an |
| Ziehen beendet den Zug | an/aus | an |
| Reihen über 13 hinaus (12-13-1) | an/aus | aus |
| Notiz (eigene Hausregeln als Text) | bis 300 Zeichen | leer |

## Profile

Fest eingebaut: **Klassisch**, **Mit Zeitlimit** (60 s), **Locker** (kein Mindestwert, nach dem Ziehen darf man weiterlegen), **Streng** (90 s, Strafsteine, kein Rückgängig). Eingebaute Profile sind schreibgeschützt; „Als eigenes Profil kopieren“ erzeugt eine bearbeitbare Kopie.

Eigene Profile: anlegen, bearbeiten, duplizieren, löschen (Menü „Hausregeln“). Sie liegen im Browser. Der Gastgeber wählt das Profil in der Lobby; beim Start wird ein unveränderlicher Schnappschuss im Raum gespeichert. Spätere Änderungen am Profil betreffen laufende Partien nicht.
