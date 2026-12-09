# Architect – steinrunde
Komponenten: `src/shared` (Steine, Regeln, Profile, Spielzustand, Protokoll) · `src/worker` (Routing, DO Room) · `src/client` (React).
Datenfluss: Client-Aktion → WS → Room prüft mit `game.ts` → speichert → sendet je Socket `viewFor(pid)`.
Fehlerfälle: Doppelklick (Zugnummer), Verbindungsabbruch (Auto-Reconnect, Token), Zeitüberschreitung (DO-Alarm), Spieler weg (Host entfernt/überspringt).
