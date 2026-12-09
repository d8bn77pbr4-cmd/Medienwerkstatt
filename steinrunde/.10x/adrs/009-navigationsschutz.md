# ADR-009: Schutz vor versehentlichem Verlassen, Wiederherstellung des Zugs

**Status:** Accepted · **Date:** 2026-12-09 · **Feature:** steinrunde-v3 · **Author:** 10x-Team

## Context
Auf dem Handy führt ein Wischen vom linken Rand (Zurück-Geste) aus dem Spiel ins Hauptmenü – besonders beim Ziehen von Steinen. Die System-Geste lässt sich im Browser nicht zuverlässig abschalten (iOS Safari).

## Decision
- **History-Schutz:** Während einer laufenden Partie legt das Spiel einen zusätzlichen History-Eintrag mit derselben Adresse an. Eine Zurück-Navigation (Geste, Taste, Android-Zurück) landet auf demselben Spiel; das Spiel legt den Schutz neu an und zeigt „Spiel verlassen?“ (Weiterspielen / Zur Startseite). Die Route ändert sich nicht.
- **Ränder:** Spielfläche und Bank halten Abstand zum Bildschirmrand (≥ 14 px + Safe Area); `overscroll-behavior: none` für das Dokument im Spiel (verhindert Pull-to-Refresh und Wisch-Navigation durch Overscroll in Chrome); `touch-action: none` auf Tisch, Bank und Steinen.
- **Zug sichern:** Der laufende Zug (Tisch-Layout + Bankplätze) wird lokal (`localStorage`, je Raum, mit Zugnummer) gespeichert und nach Reload/Rückkehr wiederhergestellt, wenn es noch derselbe Zug ist und alle Steine zusammenpassen.
- „Raum verlassen“ im Menü fragt während einer Partie nach.
- Keine aggressiven Touch-Blocker auf Dokumentebene.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| `touchstart.preventDefault()` am Rand | blockt in manchen Browsern die Geste | unzuverlässig in iOS, bricht Klicks | Auftrag: keine aggressiven Handler |
| `beforeunload`-Dialog | Standard | auf iOS wirkungslos, nervt bei Reload | Wiederherstellung ist nützlicher |
| Entwurf serverseitig speichern | geräteübergreifend | viele Schreibzugriffe (Kosten), Hibernation | lokale Sicherung genügt für Reload/Navigation |

## Consequences
Positiv: Zurück-Geste verlässt das Spiel nicht mehr unbemerkt; Reload verliert nichts. Negativ: ein zusätzlicher History-Eintrag. Risiko: Browser, die beim ersten Laden keine Navigation zulassen (direkt geöffnete Seite) → Schutz wird beim ersten Antippen angelegt (User-Aktivierung).
