# EM – steinrunde-v3 (2026-12-09)
Reihenfolge:
1. zoom.ts + Board-Ebene + geometry (P1) – Unit-Tests chooseZoom.
2. Layout-Klassen desk/phone/phone-land + CSS + Vollbild (P1).
3. Layout-Operationen: Einrasten, Mehrfach, Trennen, Tail-Lift (P2) – Unit-Tests.
4. Joker-Tausch Client + jokerStrict Server + Regel-Editor (P3) – Unit-Tests.
5. Navigationsschutz + Zug-Sicherung + Ränder (P4).
6. Leistung messen (inkl. großer Tisch), Optik-Feinschliff (P5).
7. E2E (Zoom/kein Scroll auf 5 Desktop-Größen, Joker, Zurück, Reload) lokal → Deploy → Live-Test → Doku/State → Commit/PR.
Risiken: Zoom-Pendeln (Hysterese), Drag-Geometrie mit Skalierung, Test-Szenarien brauchen Hook.
