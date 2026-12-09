# SRE – steinrunde-v3 (2026-12-09)

- SLO unverändert: Spieltisch ≥ 58 FPS, p95 ≤ 17 ms auf Mittelklasse-Handy (Messung `reviews/2026-12-09-perf-v3.json`, auch mit 21 Sätzen).
- Neue Last: keine (Zoom und Einrasten laufen im Browser). Server prüft zusätzlich `strictJokerError` – linear in der Zahl der Steine.
- Runbook: „Tisch scrollt am Desktop“ → `data-zoom` am `.board` prüfen, Fenster ≥ 900×600 = Desktop-Aufbau; „Zug nach Reload weg“ → `sr.work.CODE` im localStorage (verworfen, wenn Steine nicht passen, z. B. nach Zeitablauf). „Zurück verlässt das Spiel“ → nur außerhalb der Phase `playing` gewollt.
