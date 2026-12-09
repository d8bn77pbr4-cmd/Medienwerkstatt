# ADR-007: Eigene Layouts für Desktop, Handy hoch und Handy quer

**Status:** Accepted · **Date:** 2026-12-09 · **Feature:** steinrunde-v3 · **Author:** 10x-Team

## Context
Die Desktop-Ansicht war eine vergrößerte Handy-Ansicht (alles untereinander, große Bank). Gefordert: eigenständige Desktop-Ansicht mit Spielern um den Tisch, Bank unten, Aktionen griffbereit, Vollbild, kein Scrollen; Handy mit kompakter Bank und Safe Areas.

## Decision
- Eine Komponente, drei CSS-Grid-Anordnungen über eine Klasse am Spiel-Container (`desk`, `phone`, `phone-land`), gesetzt per ResizeObserver auf dem Fenster (nicht per Media Query allein, damit JS-Metriken dieselbe Einteilung nutzen).
- `desk` (≥ 900×600): Spalten `Sitz | Tisch | Sitz`, Zeilen `Leiste | Tisch | Bank`; Gegner nach Anzahl auf `left/top/right` verteilt; unten: eigener Platz | Bank | Aktionen. Steingröße der Bank aus der Fensterhöhe (36–58 px).
- `phone` (hoch): wie bisher untereinander, Gegnerleiste kompakt, Bank 2 Reihen mit 30–40 px Steinen.
- `phone-land` (quer, Höhe < 600): Tisch links groß, rechts schmale Spalte mit Gegnern und Aktionen, Bank unten.
- Vollbild: Knopf, wenn `document.fullscreenEnabled`; sonst (iPhone) Hinweis auf „Zum Home-Bildschirm“ (Standalone).
- Alle Höhen aus `100dvh` und `env(safe-area-inset-*)`; `overflow: hidden` am Spiel-Container.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Getrennte Komponenten je Gerät | volle Freiheit | doppelte Logik, Drift | eine Spiellogik, nur Anordnung unterscheidet sich |
| Nur Media Queries | kein JS | Metriken (Bankgröße, Zoom-Grenzen) brauchen dieselbe Einteilung | Klasse aus JS hält beides synchron |

## Consequences
Positiv: Desktop nutzt die Breite, Tisch bekommt den meisten Platz. Negativ: mehr CSS. Risiko: Randfälle (Tablet hoch) → fallen auf `phone` mit größeren Steinen zurück.
