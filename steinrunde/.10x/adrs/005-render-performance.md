# ADR-005: Berechnete Positionen statt FLIP-Messung, isolierte Updates

**Status:** Accepted · **Date:** 2026-12-08 · **Feature:** steinrunde-v2

## Context
Messung zeigt Layout-/Stil-Stürme durch globales FLIP nach jedem Render, Vollrender bei Entwürfen/Uhr, teure Malerei (SVG-Filter je Stein).

## Decision
Steine absolut positioniert (`translate3d`) aus dem Layoutmodell, Bewegung per CSS-Transition; Eintritts-Animation nur für Steine mit Herkunftshinweis (Ablegen, Ziehen, Gegner). Drag aktualisiert nur das Overlay per rAF, Ziel aus gecachter Geometrie. Uhr eigenständig mit CSS-Animation. Eingehende Entwürfe pro Frame zusammengefasst. Holz/Steine ohne Filter, Texturen vorgerendert.

## Alternatives Considered
| Alternative | Why Not |
|---|---|
| FLIP mit Memo-Optimierung | misst weiter O(n) bei jedem Wechsel, Transform-Messung mitten in Animation erzeugt Sprünge |
| Canvas/WebGL-Tisch | Barrierefreiheit, Tastatur, Aufwand; DOM reicht bei ≤ 106 Steinen |
| Drag-and-drop-Bibliothek | eigene Lösung ist kleiner und raster-spezifisch; Bibliotheken rendern oft React pro Bewegung |
