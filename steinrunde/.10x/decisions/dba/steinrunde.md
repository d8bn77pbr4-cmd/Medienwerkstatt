# DBA – steinrunde (2026-12-08)

- Kein relationales Schema: ein Durable Object pro Raum, Key-Value im SQLite-Backend (`game`, `auth`, `seed`). Begründung ADR-001.
- Schreibmuster: kompletter `GameState` nach jeder Änderung (< 10 KB) in einem `put({game, auth})` – atomar, keine Teilzustände.
- Ein Raum = eine Instanz = serielle Verarbeitung; keine Sperren nötig. Zugnummer `turn.n` schützt vor doppelten/veralteten Zügen.
- Aufbewahrung: Alarm löscht nach 14 Tagen Inaktivität (`deleteAll`). Keine personenbezogenen Daten außer Anzeigename.
- Migration: `v1` `new_sqlite_classes: ["Room"]`. Formatwechsel über Feld `v` im GameState.
- Details: `docs/DATENSTRUKTUR.md`.
