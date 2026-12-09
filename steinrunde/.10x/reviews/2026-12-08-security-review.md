# Security-Review – 2026-12-08

Geprüft: Datenfluss Browser ↔ Worker ↔ DO, Nachrichten in `protocol.ts`, `viewFor`, Token-Handling, Header.

- OK: Keine fremden Bänke/Beutel/Tokens in Frames (automatisiert geprüft, lokal und live).
- OK: Jeder Zug serverseitig validiert, Zugnummer, Rechteprüfung Gastgeber.
- OK: Test-Seed live wirkungslos (Live-Test).
- OK: CSP ohne `unsafe-eval`, keine Fremdskripte; Frame-Schutz.
- Offen (niedrig): Rate-Limit für Raumanlage; Token steht in der WebSocket-URL (nur TLS, landet nicht in Drittlogs, aber in Worker-Logs möglich) – akzeptiert, Alternative wäre Ticket-Austausch.
