# Projektstand – Steinrunde

Stand: 2026-12-09 (v2) · Live: https://steinrunde.d8bn77pbr4.workers.dev (öffentlich, ohne Anmeldung)

## Fertig
- Spiellogik in TypeScript (`src/shared`), vom Server und vom Browser gemeinsam genutzt: Steine, Gruppen, Reihen, Joker, erstes Auslegen, Umbauen, Strafen, Zeitlimit, Passen, Wertung, Hausregeln.
- Server: Cloudflare Worker + Durable Object pro Raum, WebSockets mit Hibernation, Zustand im SQLite-Speicher, Alarm für Zeitlimit und Aufräumen.
- Räume mit Code und Link, 2–4 Spieler, Gastgeberrechte (Start, Regeln, Rauswurf, Überspringen), Wiederverbinden, Gastgeberwechsel.
- Oberfläche: Startseite, Raum erstellen, Einladung, Lobby, Spieltisch mit Drag and Drop, Tippen und Tastatur, Live-Entwurf, Rundenergebnis, Regel-Editor mit Profilen, Einstellungen, Anleitung.
- PWA: Manifest, Icons, Service Worker, Offline-Hülle.
- Doku: README, `docs/`, `.env.example`, Entscheidungen in `.10x/`.

### v2 (2026-12-09)
- Pflichtziehen zu Zugbeginn im Server (kein Knopf „Stein ziehen“ mehr), sicher bei Reconnect und gegen Doppelziehen; Ansage, Flug in die Bank, Hervorhebung, Tisch erst nach der Animation frei.
- Lag behoben: Steine absolut positioniert, Animationen nur `transform`/`opacity`, Ziehen ohne React-Renders, Live-Entwürfe pro Frame gebündelt, keine Laufzeit-Filter. Zuschauen: 32 → 60 FPS, lange Tasks 1,1 s → 0 (iPhone 13, CPU 4× gedrosselt).
- Freie Anordnung: Bank mit Lücken und gespeicherten Plätzen, Tisch im Raster (verschieben, teilen, verbinden, ganze Sätze per langem Druck).
- Reihen gleicher Farbe werden nach dem Ablegen automatisch zusammengefügt (auch mit Joker), im Browser und im Server.
- Neues Aussehen: glänzende Kunststoffsteine mit Fase, Holztisch mit warmem Licht, kompakte Bank.

## Tests (zuletzt 2026-12-09)
| Test | Ergebnis |
|---|---|
| `npm run typecheck` | ohne Fehler |
| `npm test` (Unit: Spiellogik, Tisch-Raster, Bank-Plätze, Zuganalyse) | 60/60 |
| Protokolltest lokal (`wrangler dev`) | 20/20 |
| Browsertest lokal, Desktop beginnt (Ziehen per Maus) | 13/13 |
| Browsertest lokal, Handy beginnt (Antippen) | 13/13 |
| Protokolltest live (`--live`) | 19/19 |
| Browsertest live (ohne festen Startwert) | 11/11 |
| Performance (`tests/perf/measure.mjs`, iPhone 13, CPU 4×) | 59,6–59,8 FPS, 0 Ruckler, 0 ms lange Tasks |

Browsertests prüfen: Laden, Manifest, Service Worker, Offline-Start, Raum erstellen, per Link beitreten, Start, Bänke getrennt (auch in den WebSocket-Frames), erstes Auslegen per Drag und per Tippen, Live-Entwurf beim Gegenüber, Pflichtziehen (Banner, markierter Stein, kein Ziehknopf), Zug ohne Legen, Reload behält Platz und freie Bankordnung, kein horizontales Überlaufen auf Handy/Tablet/Desktop, keine Skriptfehler.

## Offen / bekannte Grenzen
- Kein Konto: Der Platz hängt am Browser. Auf ein anderes Gerät wechseln geht während einer Runde nicht.
- Eigene Regelprofile liegen nur im Browser des Erstellers (der Raum speichert den Schnappschuss).
- Kein eigenes Rate-Limit für das Anlegen von Räumen (nur Cloudflare-Standardschutz).
- Auf echten iPhones/Android-Geräten nicht getestet, nur in Geräteemulation.
- Screenreader-Bedienung des Spieltischs grundlegend (ARIA-Labels, Tastatur), aber nicht mit echten Screenreadern geprüft.
- Zeitleiste: Chrome rechnet pro Frame einen Style neu (≈6 ms/s ungedrosselt), Malen bleibt bei 0 – bewusst so gelassen.
- Live kann der Test „erstes Auslegen“ nicht laufen (Startwerte sind live absichtlich aus); er läuft lokal.

## Manuelle Schritte
- Keine nötig. Optional: eigene Domain in Cloudflare auf den Worker legen.
