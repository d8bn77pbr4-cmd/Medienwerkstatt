# Staff Engineer – steinrunde
- Shared-Code ohne Laufzeit-Abhängigkeiten, nur „erasable“ TypeScript (node --experimental-strip-types), Importe mit `.ts`.
- Fehler als `GameError(code, deutsche Meldung)`. Alle Eingaben werden im Server begrenzt (Namen, Regeln, Tischgröße).
- Animationen nur über transform/opacity (FLIP mit Web Animations API), `prefers-reduced-motion` respektiert.
