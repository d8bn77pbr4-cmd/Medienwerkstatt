# Security – steinrunde-v3 (2026-12-09)

- Neuer Endpunkt `/api/rooms/:code/test`: doppelt abgesichert (Worker und Durable Object prüfen `TEST_HOOKS === '1'`), sonst 404. Live ist `TEST_HOOKS` nicht gesetzt – live geprüft (404).
- Joker-Regeln werden serverseitig geprüft (`validateMove`); der Browser zeigt nur Hinweise. Ein manipulierter Client kann keinen Joker auf die Bank holen (Tisch-Steine müssen auf dem Tisch bleiben) und die Hausregel nicht umgehen.
- `sr.work.CODE` enthält nur eigene Stein-IDs und den Tisch; keine fremden Bänke. Beim Wiederherstellen wird gegen Server-Tisch + eigene Bank geprüft.
- History-Guard nutzt dieselbe URL, keine fremden Ziele; kein Eingriff in Browser-Sicherheitsmechanismen.
- Keine neuen Geheimnisse, keine neuen Abhängigkeiten.
