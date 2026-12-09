# DevOps – steinrunde-v3 (2026-12-09)

- Deploy: `npm run build` und `CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID%%.*}" npx wrangler deploy` → Version 0d28f9b4-9dc8-4925-b4d4-ee0277a69a88.
- Prüfung nach Deploy: Asset-Hashes live = Build, Test-Hook live 404, Protokoll/Browser/v3-live grün.
- Rückweg: `npx wrangler rollback d58a9e5f…` (v2) oder Branch-Stand b6e029a bauen und deployen. Keine Datenmigration nötig (`jokerStrict` wird ergänzt, alte Clients ignorieren das Feld).
- `npm run test:e2e` startet jetzt zusätzlich `tests/e2e/v3.mjs`; `tests/e2e/v3-live.mjs URL` für deployte Fassungen.
