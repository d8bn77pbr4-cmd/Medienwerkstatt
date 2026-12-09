# Security-Review v3 – 2026-12-09

- **Test-Hook:** nur mit `TEST_HOOKS=1` (geprüft im Worker und im Durable Object); live 404 bestätigt. Keine Eingaben außer Ganzzahl-Listen; nur Testumgebung.
- **Spielregeln serverseitig:** Joker-Tausch und Hausregel `jokerStrict` in `validateMove`; Tisch-Steine dürfen nie auf die Bank (bestehende Prüfung). Der Browser rechnet nur vor.
- **Lokale Sicherung (`sr.work.CODE`):** enthält nur Tisch und eigene Steine; Wiederherstellung nur bei exakt passender Zugnummer, Runde und Steinmenge; gelöscht beim Verlassen.
- **Navigation:** History-Guard mit derselben URL, keine Umleitung; Bestätigungsdialog vor dem Verlassen.
- **Geheimnisse:** keine neuen; Deploy mit vorhandenem Token, nichts ausgegeben.
- Ergebnis: keine offenen Befunde.
