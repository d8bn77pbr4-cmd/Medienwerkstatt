# ADR-001: Durable Objects statt Supabase für Spielzustand und Echtzeit

**Status:** Accepted · **Date:** 2026-12-08 · **Feature:** steinrunde

## Context
Züge müssen serverseitig vollständig geprüft werden, fremde Bänke dürfen nie sichtbar sein, alles kostenlos.
Bisheriger Plan (PROMPT_V2): Supabase mit Postgres-Funktionen; Regeln doppelt (TypeScript + SQL).

## Decision
Ein Durable Object pro Raum (SQLite-Backend, im Free-Tarif enthalten) hält den Zustand und prüft Züge mit der
TypeScript-Engine aus `src/shared`. WebSockets mit Hibernation. Hosting im selben Worker wie die statische App.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Supabase + Postgres-Funktionen | Postgres, Realtime | Regeln doppelt in SQL, RLS-Fehlerquellen, zweites Konto, Projekt pausiert nach 7 Tagen Inaktivität (Free) | Mehr Risiko, mehr Aufwand |
| Supabase Realtime + Edge Function | eine Sprache | Latenz, Realtime-Broadcast trotzdem ohne Sicht-Filter | Hidden Info schwer sauber |
| Peer-to-peer (Host-Browser) | kein Server | Host sieht alles, kein Schutz | verletzt Datenschutz der Bänke |

## Consequences
+ Eine Regel-Engine für Client und Server, atomare Züge (Single-Thread pro Raum), personalisierte Sicht je Socket.
+ Cloudflare-Zugang ist bereits vorhanden.
− Free-Tarif-Grenzen: 100 000 Requests/Tag (Worker), DO-Limits; für Freundesrunden ausreichend.
− Kein Konto-System: Profile nur pro Gerät.
