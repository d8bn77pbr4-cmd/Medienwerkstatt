# Rummikub Online – Projektstatus

## Entscheidungen
- Zugprüfung serverseitig in Postgres-Funktionen (Option A). Noch nicht umgesetzt.
- Regelkern in TypeScript (`src/game/`) ist die Referenz und wird später in SQL gespiegelt.

## Meine Entscheidungen (bitte prüfen)
- Sets aus nur Jokern sind ungültig.
- Joker in einer Reihe füllen zuerst Lücken, dann das hohe Ende, dann das niedrige.
- Bei aktivierter Zahlenfolge über 13 hinaus wird der erste gültige Startpunkt verwendet.

## Erledigt
- Phase 1: Projektgerüst (package.json, tsconfig), Steinmodell, Verteilung.
- Phase 2 (Kern): Gruppen, Reihen, Joker, Zahlenfolge über 13, Erste Auslage, Endwertung.
- Tests: 24, alle grün (`npm test`).

## Offen
- Supabase-Schema mit RLS (Sack und Steinebänke verborgen).
- Zugfunktionen in Postgres (atomar, mit Zugnummer).
- Phasen 3 bis 9: Design, Interaktion, Regel-Editor, Multiplayer, Animationen, PWA, Deployment.
