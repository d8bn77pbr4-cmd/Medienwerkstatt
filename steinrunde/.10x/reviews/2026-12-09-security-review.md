# Security-Review – Steinrunde v2 – 2026-12-09

Geprüft: Änderungen an `game.ts` (startTurn, commit, cleanPos, migrateState), `protocol.ts`, `room.ts` (Nachrichten, Draft-Relay), Client-Speicher.

- OK: Ziehen ausschließlich im Server beim Zugbeginn; es gibt keine Client-Nachricht, die zieht. Unbekannte Nachrichten werden mit Fehler beantwortet, nicht ausgeführt.
- OK: Kein Doppelziehen – an Zugnummer und gespeicherten Zustand gebunden; Reconnect/Reload liest nur.
- OK: `turn.drawn` erscheint nur in der Sicht des Spielers am Zug (Protokolltest prüft die Frames des Gegners). Fremde Bänke/Beutel weiterhin nie im Frame.
- OK: Platzhinweise `pos` (Commit und Draft) werden auf Ganzzahlen 0–199 und die Satzanzahl gekürzt; sie beeinflussen weder Gültigkeit noch Punkte.
- OK: Zusammenführen von Reihen läuft nach der Prüfung im Server auf gültigen Sätzen und wird nur übernommen, wenn das Ergebnis gültig bleibt.
- OK: Neue Assets nur same-origin (`/tex/*.webp`), CSP unverändert, keine Fremdskripte.
- Unverändert offen (niedrig): Rate-Limit für Raumanlage; Token in der WebSocket-URL.
