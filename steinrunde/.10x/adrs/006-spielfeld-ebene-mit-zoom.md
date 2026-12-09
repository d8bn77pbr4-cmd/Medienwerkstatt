# ADR-006: Spielfeld-Ebene mit automatischem Zoom

**Status:** Accepted · **Date:** 2026-12-09 · **Feature:** steinrunde-v3 · **Author:** 10x-Team (Architect + Staff Engineer)
Ergänzt ADR-004 (Raster) und ADR-005 (Rendering).

## Context
Der Tisch hatte feste Steingrößen und scrollte, sobald mehr Reihen lagen, als in die Höhe passten (MacBook: ab 4 Reihen). Gefordert: das ganze Spielfeld immer sichtbar, automatisch herauszoomen, Positionen unabhängig vom Zoom, ruhiges Verhalten, 60 FPS.

## Decision
- Steine liegen auf einer **Ebene** (`.board-plane`) in logischen Zellen mit fester Größe (Stein 56×76, Zelle 60×88, Rand 12 – logische px). Positionen sind (Zeile, Spalte) – wie bisher pro Satz `r, c`.
- Die Ebene wird als Ganzes mit `transform: translate(x, y) scale(s)` dargestellt. Zoomstufen `s = sMax · 0,9^k` bis `sMin` (Steinbreite Desktop 20–62 px, Handy 24–46 px).
- Gewählt wird die größte Stufe, bei der `Spalten(s) ≥ belegte Spalten + 1` und `Reihen(s) ≥ belegte Reihen + 1` (eine freie Reihe zum Ablegen). Mindestens so viele Spalten wie der längste Satz.
- **Ruhe:** herauszoomen 120 ms nach einer Änderung, hineinzoomen nur, wenn es auch mit zusätzlicher Reserve (+1 Reihe, +2 Spalten) passt und 700 ms nichts passiert ist. Während eines Ziehvorgangs ist der Zoom eingefroren.
- Die sichtbaren Spalten der aktuellen Stufe sind die Rasterbreite des Layouts (`cols`); Platzhinweise anderer Spieler werden bis zur Kapazität bei `sMin` übernommen – der Zoom passt sich an, statt Sätze umzulegen.
- Reicht `sMin` nicht (nur Handy hoch), scrollt ausschließlich der Tisch vertikal.
- Reine Funktion `chooseZoom()` (testbar), Messung des Tisches per ResizeObserver, keine Layout-Lesungen beim Ziehen.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Steingröße per CSS-Variable neu berechnen und alle Steine neu positionieren | scharfe Darstellung ohne Transform | jeder Zoom rendert alle Steine neu, WAAPI-Flug für jeden Stein, Ruckler | widerspricht ADR-005 (keine Massen-Renders) |
| Festes gemeinsames Raster (z. B. 24 Spalten) für alle Geräte | identische Anordnung überall | Handy hoch: 15 px Steine; Desktop verschenkt Breite | unlesbar bzw. Platzverschwendung |
| Freies Pan/Pinch-Zoom durch den Spieler | volle Kontrolle | Zusatzbedienung, Konflikt mit Drag, Gefahr „Steine außerhalb“ | Auftrag will automatische Übersicht; Pan nur als Handy-Fallback |

## Consequences
- Positiv: kein Scrollen auf Desktop, ein einziger Compositor-Übergang pro Zoom, Positionen bleiben, Hinweise der anderen werden respektiert.
- Negativ: Text wird während des Übergangs skaliert (kurz weicher); Zeiger → Zelle braucht Skalierung (in `geometry.cellAt`).
- Risiken: Zoom-Pendeln → Hysterese + Ruhezeit; Drag während Übergang → Geometrie nutzt Zielwerte.

## Dependencies
ADR-004 (Raster, reconcile), ADR-005 (absolut positionierte Steine, Drag-Overlay).
