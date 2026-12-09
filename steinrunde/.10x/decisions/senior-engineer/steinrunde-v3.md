# Senior Engineer – steinrunde-v3 (2026-12-09)
- Board: `.board` (misst W×H) > `.board-plane` (logische Größe, transform translate+scale, transition transform 280ms). Tiles behalten logische Koordinaten → kein Re-Render beim Zoom.
- Zoom-Entscheidung im Board per `useLayoutEffect` auf [layout-Ausdehnung, W, H]; Timer für Herein-Zoom; `geo.dragging` friert ein.
- `cols` an GameScreen = sichtbare Spalten; Kapazität (cols bei sMin) für reconcile-Hinweise. reconcile nutzt vorherige Positionen auch bei anderer Spaltenzahl.
- Einrasten in `simulate()`: Ziel auf Satz → Joker-Tausch? → gültige Ordnung (insertBest)? → sonst Zeigerstelle. Leerzelle bis 2 Spalten neben Satzende, die den Satz gültig verlängert → an das Ende.
- Mehrfachauswahl: `selected: number[]`; DragSrc `tiles {ids, grab}`; Block wird als zusammenhängende Folge eingefügt.
- Strenge Jokerregel im Server: alte Sätze je Joker vergleichen; eigene gelegte Steine = Bank vorher ∩ Tisch nachher.
