# ADR-004: Tisch als Zellenraster, Bank als Slots, Anordnung getrennt vom Spielzustand

**Status:** Accepted (ersetzt ADR-002) · **Date:** 2026-12-08 · **Feature:** steinrunde-v2

## Context
Freies Platzieren auf Tisch und Bank, intelligente Reihen, flüssige Darstellung. Das Fluss-Layout (ADR-002) ordnet Sätze automatisch an und braucht DOM-Messungen für Animationen.

## Decision
- Tisch: Raster mit gerätespezifischer Spaltenzahl (mind. 13). Sätze sind Blöcke mit Ankerzelle; waagrecht benachbarte Steine bilden einen Satz, zwischen Sätzen bleibt mind. eine freie Zelle.
- Serverzustand bleibt `table: number[][]`. Positionen sind kosmetische Hinweise (`pos: [Zeile, Spalte]` je Satz), werden mit Entwurf/Zug mitgeschickt, vom Server bereinigt gespeichert und nur genutzt, wenn sie ins eigene Raster passen; sonst stabile Platzierung (alte Position per Steinüberschneidung, sonst erste freie Stelle).
- Bank: lineare Slots mit Lücken, nur lokal gespeichert.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Fluss-Layout behalten | schon gebaut | keine freie Position, Messen für Animation | Auftrag + Performance |
| Gemeinsames festes Raster für alle | identisch überall | Handy: winzige Steine oder Scrollen in 2 Achsen | schlechte Bedienung |
| Freie Pixelpositionen | maximal frei | Sätze nicht eindeutig, Überlappungen | Regeln brauchen eindeutige Sätze |

## Consequences
+ Positionen sind berechenbar → kein Messen, Animation per CSS-Transform.
+ Sätze ergeben sich aus Nachbarschaft wie am echten Tisch.
− Geräte mit verschiedenen Spaltenzahlen sehen ggf. andere Anordnungen (Inhalt identisch).
