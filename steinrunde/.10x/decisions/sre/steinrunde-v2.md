# SRE – steinrunde-v2 (2026-12-09)

- Ziel Client: 60 FPS auf Mittelklasse-Handy beim Zuschauen und Ziehen; erreicht in Emulation (iPhone 13, CPU 4×): p95 16,8 ms, 0 Ruckler, 0 lange Tasks.
- Server-Last sinkt: Live-Entwürfe werden im Browser pro Frame gebündelt; keine zusätzlichen Nachrichten durch Pflichtziehen (passiert im ohnehin gesendeten Zugwechsel).
- Überwachung: `/api/health`; Fehler alter Clients sichtbar als `error/unknown` (Hinweis „Seite neu laden“).
- Messung wiederholbar: `tests/perf/measure.mjs URL --rate 4 --json …`.
