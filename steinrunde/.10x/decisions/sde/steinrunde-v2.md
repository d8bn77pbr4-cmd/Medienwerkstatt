# SDE – steinrunde-v2 (2026-12-09)

Gebaut (Reihenfolge wie engineering-manager/steinrunde-v2.md):
1. Pflichtziehen (ADR-003): `startTurn` zieht im Server, `turn.drawn` nur in der eigenen Sicht; `draw`-Nachricht entfernt (alter Client bekommt `error/unknown`). Zug ohne Legen beendet den Zug, bei leerem Beutel = Passen. `mergeRuns` nach jedem gültigen Commit.
2. Layout (ADR-004): `client/game/layout.ts` (Raster, reconcile, reflow, placeTile, moveSet, mergeLayoutRuns, insertBest), `rack.ts` (Plätze mit Lücken, localStorage `sr.slots.CODE`), `analysis.ts` (Zugbewertung, joinGuard).
3. Rendering (ADR-005): `PosTile` (translate3d + WAAPI je Stein), `Board`, `Rack`, `geometry.ts`, `useDrag.ts` (Overlay per rAF, keine React-Renders beim Ziehen, flushSync beim Ablegen), `motion.ts` (Flug-Hinweise, buzz nur nach Nutzeraktivierung), `TurnClock` (Zeitleiste als CSS-Animation). `GameScreen` neu geschrieben, `flip.ts`/`workState.ts` entfernt.
4. Optik: Steine (Creme, Glanz, Fase, 4 klare Farben), Holztexturen vorgerendert (`scripts/textures.mjs`, Jahresringe per Dreieckswelle über Rauschen), neues Grid-Layout des Spieltischs, Kopfzeile mit dunklem Verlauf, „Fertig“-Leuchten nur über opacity.

Abweichungen: keine fachlichen. Tisch-Hinweise (`tablePos`) sind rein kosmetisch; jeder Client darf sie bei Platzmangel neu legen.
Tech-Debt: `GameScreen.tsx` ist groß (Zuglogik + Markup) – bei weiterem Ausbau Zuglogik in einen Hook ziehen. Zeitleiste verursacht 1 Style-Recalc pro Frame (vernachlässigbar).
