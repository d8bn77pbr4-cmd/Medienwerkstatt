# Deployment

Hosting: Cloudflare Workers (kostenloser Tarif) mit statischen Dateien und einem SQLite-basierten Durable Object pro Raum.

## Einmalig

1. Cloudflare-Konto, API-Token mit „Workers Scripts: Edit“.
2. Token und Konto-ID als Umgebungsvariablen setzen (siehe `.env.example`), nicht in Dateien des Repos.

## Veröffentlichen

```bash
npm run deploy           # = npm run build && wrangler deploy
```

Die erste Veröffentlichung legt die Durable-Object-Klasse `Room` per Migration `v1` (`new_sqlite_classes`) an. Adresse danach: `https://steinrunde.<subdomain>.workers.dev`.

Prüfen:

```bash
curl -s https://…/api/health            # {"ok":true}
npm run test:e2e -- https://…            # Browsertest gegen live
node --experimental-strip-types tests/e2e/protocol.mjs https://… --live
```

## Hinweise

- `TEST_HOOKS` darf in Produktion nicht gesetzt sein (der Live-Protokolltest prüft, dass Startwerte ignoriert werden).
- Steht in der Umgebung eine Konto-ID mit Zusatz (z. B. `….access`), nimmt wrangler sie nicht. Dann nur den 32-stelligen Teil übergeben.
- Neue Fassung: Der Service Worker bekommt bei jedem Build eine neue Version und lädt die neue Hülle beim nächsten Öffnen. Die Fassung steht unten auf der Startseite als „Seitenversion“.
- Rückrollen: `npx wrangler rollback` (vorherige Version) oder im Dashboard unter Deployments.
