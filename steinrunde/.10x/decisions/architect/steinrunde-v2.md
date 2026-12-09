# Architect – steinrunde-v2 (2026-12-08)
- ADR-003 Pflichtziehen im Zugwechsel (Server), ADR-004 Raster/Slots, ADR-005 Render-Performance.
- Module neu: client/game/layout.ts (Tischraster, pur), rack.ts (Slots, pur), merge in shared/rules.ts (mergeRuns, von Server und Client genutzt), Board/Rack/Clock/useDrag-Komponenten.
- Protokoll: 'draw' entfällt; commit/draft mit optional pos; View mit turn.drawn (nur eigene Sicht) und tablePos.
- Fehlerfälle: Hinweise außerhalb des Rasters → Fallback-Platzierung; alte Räume (v1) werden beim Laden migriert.
