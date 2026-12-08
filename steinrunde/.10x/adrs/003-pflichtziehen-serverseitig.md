# ADR-003: Pflichtziehen zu Zugbeginn, serverseitig im Zugwechsel

**Status:** Accepted · **Date:** 2026-12-08 · **Feature:** steinrunde-v2 · **Author:** 10x-Team

## Context
Neuer Ablauf: jeder Zug beginnt mit genau einem gezogenen Stein. Muss manipulationssicher, reconnect-fest und ohne Doppelziehen sein.

## Decision
Der Server zieht im selben Zustandswechsel, der den Spieler aktiviert (`startTurn`), und speichert `turn.drawn`. Es gibt keinen Client-Befehl zum Ziehen. Ein Zug endet nur über `commit` (auch ohne Änderung) oder Zeitablauf.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Client tippt „Ziehen“, Server prüft `drew` | Spieler löst aus | zusätzlicher Schritt, Wartezustand, Reconnect-Kanten (Antwort verloren) | mehr Fehlerfälle, langsamer |
| Ziehen beim ersten Commit-Versuch | einfach | Ziehen erst nach dem Zug – ausdrücklich verboten | widerspricht Auftrag |

## Consequences
+ Doppelziehen unmöglich (ein Zustandswechsel, idempotent durch `turn.n`), Reload zeigt den gespeicherten Zustand.
+ Kein Wartezustand, keine zusätzliche Runde zum Server.
− Der Spieler „sieht“ das Ziehen nur als Animation; ausgelöst wird es vom Server.
Risiko: leerer Vorrat → `drawn = null`, Passen-Logik zählt nur dann.
