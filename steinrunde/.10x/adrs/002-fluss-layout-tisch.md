# ADR-002: Fluss-Layout statt festem Raster für den Tisch

**Status:** Accepted · **Date:** 2026-12-08 · **Feature:** steinrunde

## Context
PROMPT_V2 wünscht freie Platzierung. Alle Spieler müssen denselben Tisch sehen, Bildschirme reichen vom iPhone hochkant bis zum Desktop.

## Decision
Der Tisch ist eine Liste von Sätzen. Jeder Client ordnet sie im Fluss an (Umbruch nach Breite). Steine rasten an der
Zeigerposition in Sätze ein; freie Fläche erzeugt einen neuen Satz. Reihenfolge innerhalb eines Satzes bestimmt der Spieler,
der Server normalisiert Reihen nach dem Zug.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Gemeinsames Raster (z. B. 20×8) | echte freie Platzierung | auf Handys 19 px breite Steine, Zoomen nötig | schlecht bedienbar |
| Freie Koordinaten | wie echter Tisch | Überlappung, unterschiedliche Bildschirme | uneinheitlich |

## Consequences
+ Gut lesbar auf allen Geräten, einfache Server-Prüfung (Sätze statt Geometrie).
− Keine pixelgenaue freie Ablage.
