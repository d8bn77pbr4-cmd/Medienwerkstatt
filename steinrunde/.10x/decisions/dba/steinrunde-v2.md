# DBA – steinrunde-v2 (2026-12-09)

- `STATE_VERSION = 2`. Neu: `tablePos: ([r,c]|null)[]`, `turn.drawn: number|null` (ersetzt `turn.drew`).
- Migration beim Laden (`migrateState`): idempotent, v1 → v2 ohne Datenverlust; entfallene Regelfelder per `sanitizeRules` entfernt. Kein Rückweg nötig (v1-Code ist nicht mehr deployt).
- `tablePos` wird bei jedem Commit aus `cleanPos` (Ganzzahlen 0–199, Länge = Anzahl Sätze) neu gebildet und bei Rundenstart geleert.
- Browser: `sr.slots.CODE` (Stein → Platz) ersetzt `sr.order.CODE`; wird mit der Sitzung gelöscht, kaputte Daten werden repariert (rack.test.ts).
