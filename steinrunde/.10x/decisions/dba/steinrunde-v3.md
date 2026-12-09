# DBA – steinrunde-v3 (2026-12-09)

- Server-Zustand unverändert bis auf das Regelfeld `jokerStrict` (bool). Alte Räume: `sanitizeRules` ergänzt `false`; keine Migration nötig.
- `tablePos` bleibt kosmetisch. Spalten bis 199 erlaubt (`cleanPos`); die größere Kapazität bei kleinem Zoom (bis ≈ 50 Spalten) passt.
- Browser: neuer Schlüssel `sr.work.CODE` (Zug in Arbeit). Wird nur übernommen, wenn Zugnummer, Runde und die Steinmenge genau zum Server passen; beim Verlassen des Raums gelöscht; der Server prüft jeden Zug ohnehin.
