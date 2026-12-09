# Funktionen

## Räume
- Raum erstellen ohne Konto: Name eingeben, Regeln wählen. Code mit 6 Zeichen (ohne verwechselbare Zeichen 0/O/1/I), Einladungslink `/r/CODE`, Teilen-Knopf.
- 2–4 Spieler. Der Gastgeber startet, wählt Regeln, wirft Spieler raus und kann den Zug abwesender Spieler überspringen. Verlässt der Gastgeber den Raum, übernimmt der Nächste.
- Wiederverbinden: Sitzung bleibt im Browser; nach Reload, Netzwechsel oder App-Wechsel verbindet sich der Client selbst (Backoff mit Zufallsanteil). Anwesenheit der anderen wird angezeigt.
- Räume bleiben 14 Tage nach der letzten Aktion erhalten, danach werden sie gelöscht.

## Spieltisch
- Holztisch mit warmem Licht, vorgerenderte Holztextur (kein Filter zur Laufzeit), Spielfeld mit dezentem Raster, kompakte Nussbaum-Bank mit Leisten.
- Steine aus cremefarbenem, glänzendem Kunststoff mit Fase; Farben Schwarz, Rot, Blau, Orange klar unterscheidbar. 6 und 9 unterstrichen. Joker mit eigenem Narrenkappen-Motiv.
- Zugbeginn: Banner „Du bist dran · gezogen: …“, der gezogene Stein fliegt aus dem Beutel in die Bank und leuchtet kurz; der Tisch ist erst nach der Animation (0,6 s) frei.
- Ziehen und Ablegen mit Maus, Finger oder Stift: Stein hebt sich mit Schatten, das Ziel (Feld, Satzende, Lücke in der Bank) wird markiert. Alternativ antippen und dann Ziel antippen.
- Tisch frei anordnen: Sätze liegen in einem Raster, lassen sich verschieben (lange drücken hebt den ganzen Satz), teilen (Stein herausziehen) und verbinden (anlegen). Angrenzende Reihen gleicher Farbe werden nach dem Ablegen automatisch zusammengefügt, nie während des Ziehens.
- Tastatur: Tab zu einem Stein, Enter/Leertaste wählt aus bzw. legt an, Pfeiltasten verschieben Steine in der Bank; Strg/Cmd+Z rückgängig, Esc bricht ab.
- Bank frei sortieren: Lücken erlaubt, kein automatisches Sortieren; Plätze bleiben pro Raum gespeichert (auch nach Reload). Auf Wunsch sortieren nach Zahlen (777) oder Farben (789).
- Rückgängig, „Neu“ (alles zurück), „ICH BIN FERTIG“ (leuchtet, sobald der Zug gültig ist; ohne gelegte Steine heißt es „ohne zu legen“ bzw. „passen“).
- Mitspieler sehen den Zug des aktiven Spielers live entstehen.
- Animationen kurz (150–300 ms) und nur über `transform`/`opacity` (GPU): Ziehen aus dem Beutel, Einrasten, Sortieren, Steine der anderen fliegen von ihrem Platz, Zugwechsel mit Banner und Zeitleiste. Bei „Bewegung reduzieren“ (System oder Einstellung) werden sie abgeschaltet.
- Leistung: 60 FPS auf einem emulierten iPhone 13 mit 4-facher CPU-Drosselung, auch beim Zuschauen und Ziehen (Messung in `.10x/reviews/2026-12-09-perf-v2.json`).
- Menü: Spieler und Punkte, Regeln der Partie, Verlauf, Link kopieren, Raum verlassen. Rundenergebnis mit Punkten, „Nächste Runde“ für den Gastgeber.

## App
- PWA: Manifest, Icons (inkl. maskable und Apple-Touch), Service Worker, Start im Vollbild, App-Hülle offline.
- Responsiv für Handy (hoch und quer), Tablet und Desktop.
- Einstellungen: Name, Bewegung, Steingröße, Hinweise.

## Sicherheit
- Spiellogik ausschließlich auf dem Server; der Browser schlägt nur Züge vor.
- Fremde Bänke und der Beutel verlassen nie den Server. Zufallszahlen aus `crypto.getRandomValues`.
- Zufällige Spieler-Tokens, im Raum nur als SHA-256 gespeichert. Zugnummer gegen doppelte Züge.
- Content-Security-Policy, `X-Frame-Options: DENY`, keine externen Skripte oder Schriften.
