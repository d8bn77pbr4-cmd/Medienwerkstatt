# Projektstand – Steinrunde

Stand: 2026-12-08 · Live: https://steinrunde.d8bn77pbr4.workers.dev (öffentlich, ohne Anmeldung)

## Fertig
- Spiellogik in TypeScript (`src/shared`), vom Server und vom Browser gemeinsam genutzt: Steine, Gruppen, Reihen, Joker, erstes Auslegen, Umbauen, Strafen, Zeitlimit, Passen, Wertung, Hausregeln.
- Server: Cloudflare Worker + Durable Object pro Raum, WebSockets mit Hibernation, Zustand im SQLite-Speicher, Alarm für Zeitlimit und Aufräumen.
- Räume mit Code und Link, 2–4 Spieler, Gastgeberrechte (Start, Regeln, Rauswurf, Überspringen), Wiederverbinden, Gastgeberwechsel.
- Oberfläche: Startseite, Raum erstellen, Einladung, Lobby, Spieltisch mit Drag and Drop, Tippen und Tastatur, Live-Entwurf, Rundenergebnis, Regel-Editor mit Profilen, Einstellungen, Anleitung.
- PWA: Manifest, Icons, Service Worker, Offline-Hülle.
- Doku: README, `docs/`, `.env.example`, Entscheidungen in `.10x/`.

## Tests (zuletzt 2026-12-08)
| Test | Ergebnis |
|---|---|
| `npm run typecheck` | ohne Fehler |
| `npm test` (Unit, Spiellogik + Browser-Zuglogik) | 38/38 |
| Protokolltest lokal (`wrangler dev`) | 19/19 |
| Browsertest lokal, Desktop beginnt (Ziehen per Maus) | 12/12 |
| Browsertest lokal, Handy beginnt (Antippen) | 12/12 |
| Protokolltest live (`--live`, prüft u. a. dass Test-Startwerte ignoriert werden) | 18/18 |
| Browsertest live (ohne festen Startwert) | 11/11 |

Browsertests prüfen: Laden, Manifest, Service Worker, Offline-Start, Raum erstellen, per Link beitreten, Start, Bänke getrennt (auch in den WebSocket-Frames), erstes Auslegen per Drag und per Tippen, Live-Entwurf beim Gegenüber, Ziehen, Reload behält Platz und Bank, kein horizontales Überlaufen auf Handy/Tablet/Desktop, keine Skriptfehler.

## Offen / bekannte Grenzen
- Kein Konto: Der Platz hängt am Browser. Auf ein anderes Gerät wechseln geht während einer Runde nicht.
- Eigene Regelprofile liegen nur im Browser des Erstellers (der Raum speichert den Schnappschuss).
- Kein eigenes Rate-Limit für das Anlegen von Räumen (nur Cloudflare-Standardschutz).
- Auf echten iPhones/Android-Geräten nicht getestet, nur in Geräteemulation.
- Screenreader-Bedienung des Spieltischs grundlegend (ARIA-Labels, Tastatur), aber nicht mit echten Screenreadern geprüft.
- Live kann der Test „erstes Auslegen“ nicht laufen (Startwerte sind live absichtlich aus); er läuft lokal.

## Manuelle Schritte
- Keine nötig. Optional: eigene Domain in Cloudflare auf den Worker legen.
