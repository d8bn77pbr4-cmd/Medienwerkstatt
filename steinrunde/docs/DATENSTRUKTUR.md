# Datenstruktur

Es gibt keine zentrale Datenbank. Jeder Raum ist ein eigenes Durable Object (Name = Raumcode) mit eigenem SQLite-Speicher. Die Spielregeln laufen nur dort; der Browser bekommt eine gefilterte Sicht.

## Speicher eines Raums (Schlüssel → Wert)

| Schlüssel | Inhalt |
|---|---|
| `game` | `GameState` (siehe unten), nach jeder Änderung vollständig geschrieben |
| `auth` | `{ [sha256(token)]: playerId }` – Tokens selbst werden nie gespeichert |
| `seed` | nur mit `TEST_HOOKS=1`: fester Mischwert für Tests |

Alarm: Zeitlimit des laufenden Zugs bzw. Aufräumen nach 14 Tagen ohne Änderung (dann `deleteAll`).

## GameState (`src/shared/game.ts`)

```
v, code, phase: 'lobby' | 'playing' | 'ended', hostId
rules        Schnappschuss der Regeln (beim Start eingefroren, während der Runde unveränderlich)
players[]    { id, name, rack: number[], melded, total }
pool         verdeckte Steine (nur im Server)
table        number[][] – Sätze auf dem Tisch
tablePos     ([Zeile, Spalte] | null)[] – nur kosmetischer Platzhinweis je Satz (v2)
turn         { n, idx, startedAt, deadline, drawn } – n verhindert doppelte Züge,
             drawn = zu Zugbeginn gezogener Stein (null bei leerem Beutel)
turnCounter, passes, round, startIdx, seq
events[]     letzte 30 Ereignisse (Zug, Ziehen, Strafe, Zeit, Rauswurf …)
result       Rundenergebnis mit Punkten je Spieler
createdAt, updatedAt
```

## Steine

Ein Stein ist nur eine Zahl: `0…103` sind Zahlensteine (`Kopie = id / 52`, `Farbe = (id % 52) / 13`, `Wert = id % 13 + 1`), ab `104` Joker. So lassen sich Steine nicht fälschen und Prüfungen bleiben einfach.

## Sicht pro Spieler (`viewFor`)

Jeder Socket bekommt: eigene Bank, Tisch mit Platzhinweisen, Anzahl der Steine der anderen, Anzahl im Beutel, Zug, Regeln, Ereignisse. Den gezogenen Stein (`turn.drawn`) sieht nur, wer am Zug ist. Nicht enthalten: Beutel, fremde Bänke, Tokens. Bei fremden Ereignissen (Ziehen, Strafe) werden Steinnummern geschwärzt.

## Im Browser (localStorage)

Name, Sitzungen je Raum (`code`, `token`, `playerId`), eigene Regelprofile, Anzeige-Einstellungen, Plätze der eigenen Bank (`sr.slots.CODE`: Stein → Platznummer, Lücken erlaubt), der eigene Zug in Arbeit (`sr.work.CODE`: `{ n, round, cols, sets: [{ r, c, ids }], slots }`, nur während des eigenen Zugs; nach einem Reload nur übernommen, wenn Zugnummer, Runde und Steine genau passen). Beides wird beim Verlassen des Raums gelöscht. Keine personenbezogenen Daten auf dem Server außer dem frei gewählten Anzeigenamen.

## API

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/health` | Lebenszeichen |
| POST | `/api/rooms` | Raum anlegen `{ name, rules }` → `{ code, playerId, token }` |
| POST | `/api/rooms/:code/join` | beitreten `{ name }` |
| GET | `/api/rooms/:code/info` | Vorschau für Einladungen |
| GET (WS) | `/api/rooms/:code/ws?token=` | Echtzeit; Nachrichten siehe `src/shared/protocol.ts` |
| POST | `/api/rooms/:code/test` | **nur lokal mit `TEST_HOOKS=1`**: Tisch, Bänke, Auslage-Status und Zug für Testszenarien setzen; sonst 404 |

Regelprofil (v3): neues Feld `jokerStrict` (bool, Standard `false`); fehlt es in älteren Räumen, ergänzt `sanitizeRules` den Standard.

## Versionen und Migration

`STATE_VERSION = 2` (2026-12-09). Beim Laden eines Raums ruft der Server `migrateState` auf: v1-Räume bekommen `tablePos = []`, `turn.drew` wird zu `turn.drawn = null`, entfallene Regeln werden über `sanitizeRules` entfernt. Laufende Partien spielen danach nach den v2-Regeln weiter (ab dem nächsten Zug mit Pflichtziehen).

Protokoll v2: es gibt kein `draw` mehr (ein alter Client bekommt `error/unknown` mit der Bitte neu zu laden); `commit` und `draft` tragen optional `pos` (Platzhinweise, werden geprüft und gekürzt, haben keinen Einfluss auf die Regeln).
