# Handoff → DevOps/SRE (2026-12-09)
v3 lokal fertig und geprüft (siehe decisions/qa/steinrunde-v3.md, security/steinrunde-v3.md). Deploy mit `npx wrangler deploy` (Account-ID ohne Suffix), danach live: Protokoll `--live`, Browsertest, v3-Kernprüfungen ohne Test-Hook (Zurück-Geste, Layout-Klassen, kein Seitenscroll), `/api/rooms/X/test` muss 404 liefern.
