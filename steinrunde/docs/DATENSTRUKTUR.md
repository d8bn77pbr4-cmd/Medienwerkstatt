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
turn         { n, idx, startedAt, deadline, drew } – n verhindert doppelte Züge
turnCounter, passes, round, startIdx, seq
events[]     letzte 30 Ereignisse (Zug, Ziehen, Strafe, Zeit, Rauswurf …)
result       Rundenergebnis mit Punkten je Spieler
createdAt, updatedAt
```

## Steine

Ein Stein ist nur eine Zahl: `0…103` sind Zahlensteine (`Kopie = id / 52`, `Farbe = (id % 52) / 13`, `Wert = id % 13 + 1`), ab `104` Joker. So lassen sich Steine nicht fälschen und Prüfungen bleiben einfach.

## Sicht pro Spieler (`viewFor`)

Jeder Socket bekommt: eigene Bank, Tisch, Anzahl der Steine der anderen, Anzahl im Beutel, Zug, Regeln, Ereignisse. Nicht enthalten: Beutel, fremde Bänke, Tokens. Bei fremden Ereignissen (Ziehen, Strafe) werden Steinnummern geschwärzt.

## Im Browser (localStorage)

Name, Sitzungen je Raum (`code`, `token`, `playerId`), eigene Regelprofile, Anzeige-Einstellungen, Reihenfolge der eigenen Bank. Keine personenbezogenen Daten auf dem Server außer dem frei gewählten Anzeigenamen.

## API

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/health` | Lebenszeichen |
| POST | `/api/rooms` | Raum anlegen `{ name, rules }` → `{ code, playerId, token }` |
| POST | `/api/rooms/:code/join` | beitreten `{ name }` |
| GET | `/api/rooms/:code/info` | Vorschau für Einladungen |
| GET (WS) | `/api/rooms/:code/ws?token=` | Echtzeit; Nachrichten siehe `src/shared/protocol.ts` |
