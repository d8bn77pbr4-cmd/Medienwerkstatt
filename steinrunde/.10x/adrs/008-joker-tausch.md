# ADR-008: Joker tauschen und freigeben

**Status:** Accepted · **Date:** 2026-12-09 · **Feature:** steinrunde-v3 · **Author:** 10x-Team

## Context
Ein Joker auf dem Tisch soll durch den passenden Zahlenstein ersetzt und wiederverwendet werden können, intuitiv und regelkonform. Nutzerentscheid: der freie Joker bleibt neben der Reihe liegen; Grundregel plus wählbare Hausregel „streng“.

## Decision
- **Regel (Server):** Joker-Freigabe ist ein Sonderfall des freien Umbauens: nach dem ersten Auslegen dürfen Tischsteine umgelegt werden, kein Tischstein darf in die Bank, am Ende muss der Tisch gültig sein. Daraus folgt die Grundregel automatisch: der freie Joker muss im selben Zug in einen gültigen Satz.
- **Hausregel `jokerStrict`:** Ein Joker gilt als freigegeben, wenn sein neuer Satz keinen Stein seines alten Satzes mehr enthält. Dann muss dieser neue Satz mindestens zwei Steine enthalten, die der Spieler in diesem Zug aus der Bank gelegt hat. Sonst lehnt der Server den Zug ab (mit Erklärung).
- **Bedienung (Client):** Wird ein Zahlenstein auf einen Joker gezogen (oder bei Auswahl angetippt) und ergibt der Satz mit dem Stein an genau der Jokerstelle eine gültige Reihe in dieser Reihenfolge bzw. eine gültige Gruppe, tauscht das Spiel: Stein an die Stelle, Joker als loser Stein rechts neben den Satz (eine Zelle Abstand; sonst nächster freier Platz). Vorschau markiert den Joker; der Joker leuchtet kurz und erhält den Hinweis „muss in diesem Zug gelegt werden“.
- Vor dem ersten Auslegen kein Tausch (Tischsteine sind dann gesperrt).

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Eigener Server-Befehl „Joker tauschen“ | explizit | zweiter Zustandsweg neben dem Tisch-Commit, Zwischenstände serverseitig | Commit-Modell prüft schon alles; ein Weg ist robuster |
| Joker in die Bank | einfach wiederzuverwenden | widerspricht „kein Tischstein in die Bank“ | Nutzer wählte „neben die Reihe“ |
| Lockere Positionsdeutung (R4 oder R7 bei R5-R6-J) | weniger Ablehnung | nicht die Position, die der Joker darstellt | Auftrag: exakt die vertretene Stelle |

## Consequences
Positiv: kein neuer Protokollweg, Server bleibt alleinige Instanz. Negativ: „freigegeben“ in der strengen Regel ist eine Heuristik (kein Stein des alten Satzes mehr dabei) – dokumentiert in REGELN.md.
