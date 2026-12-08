# SDE – steinrunde (2026-12-08)

## Gebaut
- `src/shared`: tiles, rules (checkSet/checkTable), settings (Rules, sanitize, describe), game (Zustandsmaschine, viewFor), protocol.
- `src/worker`: index (Routing, Raumcode-Vergabe mit 5 Versuchen), room (Durable Object, Hibernation-WebSockets, Alarm, Draft-Relay mit 60 ms Drossel).
- `src/client`: Router, Store (localStorage), API + RoomConnection (Backoff), Screens, GameScreen mit useDrag (Pointer-Events, rAF-Overlay) und useFlip (WAAPI), workState (lokale Zuglogik + Analyse).
- PWA über Vite-Plugin (sw.js mit Precache-Liste und Build-Version), Icons per Playwright aus SVG.

## Abweichungen vom Plan
- `webSocketClose` schließt den Socket aktiv (sonst hängt der Close-Handshake beim Client); im Protokolltest gefunden.
- Tests getrennt typgeprüft (`tsconfig.test.json`), weil die Client-Konfiguration bewusst keine Node-Typen kennt.
- Playwright ist keine feste Abhängigkeit (Skripte suchen es zur Laufzeit).

## Technische Schulden
- GameScreen.tsx ist groß (~600 Zeilen); Sheets/Seats könnten eigene Komponenten werden.
- Kein Rate-Limit für POST /api/rooms.
