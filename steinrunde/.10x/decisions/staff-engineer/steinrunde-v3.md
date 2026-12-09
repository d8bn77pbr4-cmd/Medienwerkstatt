# Staff Engineer – steinrunde-v3 (2026-12-09)
- Reine Funktionen für Zoom und Layout-Operationen mit Unit-Tests (Node test runner), wie v2.
- Keine React-Renders beim Ziehen und Zoomen; Zoom = eine Transform-Eigenschaft am Container.
- Regeln nur in `shared/` (Client-Vorabprüfung nutzt dieselben Funktionen wie der Server).
- Test-Hooks ausschließlich hinter `TEST_HOOKS === '1'` (lokal), live wirkungslos (Live-Test prüft das).
- Namen/Texte deutsch in der UI, Code-Kommentare englisch (bestehende Konvention).
