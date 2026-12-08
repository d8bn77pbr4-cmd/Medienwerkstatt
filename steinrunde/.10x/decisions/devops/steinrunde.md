# DevOps – steinrunde (2026-12-08)

- Hosting: Cloudflare Workers (Free) mit Static Assets, `run_worker_first: ["/api/*"]`, SPA-Fallback.
- Deploy: `npm run deploy` (lokal/Session). Kein CI-Workflow im Repo, weil der Ordner nur auf dem Sandbox-Branch liegt.
- Konto-ID aus der Umgebung muss auf 32 Zeichen gekürzt werden, falls ein Zusatz anhängt (dokumentiert).
- Rollback: `wrangler rollback`. Versionen sichtbar als „Seitenversion“ im Fuß.
- Live-Prüfung: `/api/health`, Protokolltest `--live`, Browsertest gegen URL.
