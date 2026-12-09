# Steinrunde

Online-Spiel mit Zahlensteinen für 2–4 Personen: private Räume mit Code oder Einladungslink, Echtzeit, Hausregeln, installierbar als App (PWA).

**Live:** https://steinrunde.d8bn77pbr4.workers.dev

Name, Steine und Joker-Motiv sind eigene Gestaltung. Die Seite lehnt sich an das bekannte Spielprinzip an, übernimmt aber keine Marke und kein Logo.

## Schnellstart

```bash
npm install
npm run build          # Vite → dist/
npm run serve          # wrangler dev auf http://localhost:8787 (Worker + Durable Object + Seite)
```

Für schnelles Arbeiten an der Oberfläche zusätzlich `npm run dev` (Vite auf :5173, leitet `/api` an :8787 weiter).

## Befehle

| Befehl | Zweck |
|---|---|
| `npm run typecheck` | TypeScript für Seite, Worker und Tests |
| `npm test` | Unit-Tests: Spiellogik, Tisch-Raster, Bank-Plätze, Zuganalyse (Node Test Runner, 60 Tests) |
| `npm run test:e2e` | baut, startet `wrangler dev` mit Testschalter, Protokolltest + 2 Browsertests (2 Spieler) + v3-Abnahme |
| `npm run test:e2e -- https://…` | Browsertest gegen eine deployte Adresse |
| `npm run icons` | rendert `public/icons/icon.svg` in die PNG-Größen |
| `npm run textures` | rendert die Holztexturen nach `public/tex/` (einmalig, nicht zur Laufzeit) |
| `node --experimental-strip-types tests/e2e/v3.mjs URL` | v3-Abnahme: Zoom ohne Scrollen, Joker-Tausch, Trennen, Zurück-Schutz, Reload (braucht `TEST_HOOKS=1`) |
| `node --experimental-strip-types tests/perf/measure.mjs URL --rate 4` | Leistungsmessung (iPhone-13-Emulation, CPU gedrosselt, auch voller Tisch) |
| `npm run deploy` | baut und veröffentlicht auf Cloudflare |

## Aufbau

```
src/shared/   Spiellogik (eine Quelle für Server und Browser): Steine, Sätze, Regeln, Spielzustand, Protokoll
src/worker/   Cloudflare Worker (HTTP-API) und Durable Object `Room` (ein Raum = ein Objekt, WebSockets)
src/client/   React-Oberfläche: Startseite, Lobby, Spieltisch, Regel-Editor, Einstellungen, Anleitung
  game/       Spieltisch v2: Raster-Layout, Bank-Plätze, Ziehen (useDrag), Positions-Steine, Animationen
public/       Manifest, Icons, Holztexturen, Sicherheitsheader
tests/e2e/    Protokoll- und Browsertests
tests/perf/   Leistungsmessung (Frames, lange Tasks, Malen)
.10x/         Entscheidungen, ADRs, Reviews (Team-Protokoll)
```

## Dokumentation

- [Installation](docs/INSTALLATION.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Datenstruktur](docs/DATENSTRUKTUR.md)
- [Regeln und Regel-Editor](docs/REGELN.md)
- [Funktionen](docs/FUNKTIONEN.md)
- [Projektstand](PROJECT_STATUS.md)
