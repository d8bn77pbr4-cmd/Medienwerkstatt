# Installation (lokal)

Voraussetzungen: Node.js 22 oder neuer, npm. Für Icons und Browsertests zusätzlich Playwright mit Chromium (`npm i --no-save playwright && npx playwright install chromium`; bewusst keine feste Projektabhängigkeit).

```bash
cd steinrunde
npm install
npm run typecheck && npm test
npm run build
npm run serve            # http://localhost:8787
```

`wrangler dev` simuliert Worker, Durable Objects (inkl. SQLite-Speicher) und die statischen Dateien lokal. Es braucht dafür kein Cloudflare-Konto.

Zwei Spieler lokal ausprobieren: zwei Browserfenster, eins davon privat (getrennter Speicher), Raum im einen erstellen, Link im anderen öffnen.

## App installieren

- **iPhone/iPad (Safari):** Teilen → „Zum Home-Bildschirm“.
- **Android (Chrome):** Menü → „App installieren“ bzw. Knopf „Als App installieren“ auf der Startseite.
- **Desktop (Chrome/Edge):** Installieren-Symbol in der Adressleiste.

Die App-Hülle startet auch offline; spielen braucht natürlich eine Verbindung.
