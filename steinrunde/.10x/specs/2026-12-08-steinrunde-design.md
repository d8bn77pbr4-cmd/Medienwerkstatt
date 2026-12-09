# Steinrunde – Entwurf (2026-12-08)

Grundlage: Master-Prompt des Auftraggebers (Chat 2026-12-08) und `docs/PROMPT_V2.md`.

## Produkt
Online-Zahlenstein-Rommé für 2–4 Freunde: private Räume, Einladungslink, Echtzeit, Hausregel-Profile, installierbar als PWA.
Name „Steinrunde“ (eigener Name; keine fremde Marke, kein Nachbau von Logo, Schrift oder Joker-Motiv des Originals).

## Architektur (Kurz)
- Ein Cloudflare Worker: liefert die statische React-App (Workers Static Assets) und `/api/*`.
- Pro Spielraum ein Durable Object `Room` (SQLite-Speicher, kostenloser Tarif): hält den Spielzustand, prüft jeden Zug
  mit derselben TypeScript-Regel-Engine wie der Client, verteilt den Zustand über WebSockets (Hibernation API).
- Spieler sind anonym: Beim Beitreten gibt der Raum ein Zufallstoken aus (im Browser gespeichert, im Raum nur als SHA-256-Hash).
- Jeder Spieler bekommt eine eigene Sicht: fremde Bänke nur als Anzahl, Sack nur als Anzahl.
- Regelprofile liegen im Browser (localStorage); beim Spielstart wird eine Kopie im Raum eingefroren.

## Spielablauf (Server)
Ziehen | Legen mit „ICH BIN FERTIG“ (ganzer Tisch wird geprüft) | Zeitlimit per DO-Alarm | Passen bei leerem Sack |
Ende bei leerer Bank oder blockiertem Spiel | Wertung | Nächste Runde mit Gesamtpunkten.

## Tisch-Interaktion
Sätze liegen als „magnetische“ Reihen im Fluss-Layout (passt sich jeder Bildschirmbreite an). Steine rasten in einen Satz ein
(Einfügeposition nach Zeigerposition) oder bilden einen neuen Satz. Herausziehen aus der Mitte einer Reihe teilt sie.
Antippen als Alternative zu Drag-and-drop, Tastatur über Fokus und Enter.

## Tests
Unit (node:test): Steine, Sätze, Joker, Auslage, Umbau, Wertung, Regelprofile, Sicht-Filter, Zuglogik des Clients.
E2E (Playwright gegen `wrangler dev`): Raum, Beitritt, Start, Zug, Synchronisierung, Wiederverbindung, Datenschutz der Bänke, PWA.
