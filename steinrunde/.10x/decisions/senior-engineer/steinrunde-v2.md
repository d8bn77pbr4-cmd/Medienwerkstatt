# Senior – steinrunde-v2 (2026-12-08)
- startTurn(state, idx, now) als einziger Ort für Zugbeginn (Start, Weiter, Timeout, Skip, Kick).
- Layout: Satz = {k, r, c, ids}; Ablegen berechnet Ziel aus Zelle + Seite; Kollisionen werden durch Verschieben des Nachbarn in eine freie Stelle gelöst.
- Drag: Overlay-Element, rAF, Zielmarke als ein absolut positioniertes Element; erst beim Loslassen ein State-Update.
