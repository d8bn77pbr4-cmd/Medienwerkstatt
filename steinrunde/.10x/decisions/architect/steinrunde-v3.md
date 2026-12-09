# Architect – steinrunde-v3 (2026-12-09)
Komponenten:
- `client/game/zoom.ts` (neu, rein): `chooseZoom(viewport, content, prev, opts)` → Stufe, sichtbare Spalten/Reihen, Versatz.
- `Board.tsx`: Ebene + Transform, Zoom-Zustand mit Hysterese, meldet `cols` und Kapazität; registriert Geometrie inkl. Skalierung.
- `geometry.ts`: `cellAt` mit Skalierung/Versatz; Board-Metriken logisch.
- `layout.ts`: + `splitSet`, `placeTiles` (Block einfügen), `smartPlace` (Einrasten), `jokerSwap`, `findSpot` mit Vorzugsbreite, `reconcile` mit Kapazität.
- `useDrag.ts`: Quelle `tiles` (Mehrfachauswahl), Satz ab Stein (Tail), Markierung mit Gültigkeit, Zoom-Freeze.
- `GameScreen.tsx`: Mehrfachauswahl, Trennen, Joker-Tausch, Zug-Sicherung, Navigationsschutz, Layout-Klasse.
- Server `game.ts`: Regel `jokerStrict` in `validateMove`; Test-Hook (nur TEST_HOOKS) für Tisch-Szenarien.
Datenfluss unverändert: Client baut Entwurf → Draft (Vorschau für andere) → Commit → Server prüft → Zustand an alle.
Fehlerfälle: Zoom während Drag eingefroren; gesicherter Zug passt nicht mehr → verwerfen; strenge Jokerregel verletzt → Server-Fehlermeldung, Client-Hinweis vorab.
ADRs: 006 (Zoom), 007 (Layouts), 008 (Joker), 009 (Navigation).
