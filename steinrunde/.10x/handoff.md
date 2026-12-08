# Handoff
Stand 2026-12-08: live und getestet. Nächste sinnvolle Arbeiten: Rate-Limit für Raumanlage, GameScreen aufteilen, Test auf echten Geräten.
Wichtig: Spiellogik nur in `src/shared` ändern (Server und Browser nutzen sie gemeinsam), danach `npm test` und `npm run test:e2e`.
