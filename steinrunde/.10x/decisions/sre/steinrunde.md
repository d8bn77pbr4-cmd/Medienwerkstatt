# SRE – steinrunde (2026-12-08)

- Verfügbarkeit: Edge-Worker, Raumzustand pro DO; Ausfall eines Raums betrifft nur diesen.
- Beobachtbarkeit: `observability.enabled` (Workers Logs). Health-Endpunkt `/api/health`.
- Grenzen Free-Tarif: 100 000 Worker-Anfragen/Tag; WebSocket-Nachrichten mit Hibernation günstig; Ping per Auto-Response weckt das DO nicht.
- Clients: Reconnect mit exponentiellem Backoff + Jitter, bei `online`/`visibilitychange` sofort.
- Runbook: Raum hängt → Gastgeber kann Zug überspringen; Fehler live → `wrangler tail`, ggf. `wrangler rollback`.
