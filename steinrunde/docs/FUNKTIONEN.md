# Funktionen

## Räume
- Raum erstellen ohne Konto: Name eingeben, Regeln wählen. Code mit 6 Zeichen (ohne verwechselbare Zeichen 0/O/1/I), Einladungslink `/r/CODE`, Teilen-Knopf.
- 2–4 Spieler. Der Gastgeber startet, wählt Regeln, wirft Spieler raus und kann den Zug abwesender Spieler überspringen. Verlässt der Gastgeber den Raum, übernimmt der Nächste.
- Wiederverbinden: Sitzung bleibt im Browser; nach Reload, Netzwechsel oder App-Wechsel verbindet sich der Client selbst (Backoff mit Zufallsanteil). Anwesenheit der anderen wird angezeigt.
- Räume bleiben 14 Tage nach der letzten Aktion erhalten, danach werden sie gelöscht.

## Spieltisch
- Holztisch, Steine als gezeichnete 3D-Bauteile (CSS, keine Bilder). 6 und 9 unterstrichen. Joker mit eigenem Narrenkappen-Motiv.
- Ziehen und Ablegen mit Maus, Finger oder Stift: Stein hebt sich, neigt sich mit der Bewegung, Einfügemarke zeigt die Stelle. Alternativ antippen und dann Ziel antippen.
- Tastatur: Tab zu einem Stein, Enter wählt aus, Enter auf einem Satz legt an; Strg/Cmd+Z rückgängig, Esc bricht ab.
- Sortieren der Bank nach Zahlen (777) oder Farben (789), Reihenfolge bleibt pro Raum gespeichert.
- Rückgängig, „Neu“ (alles zurück), „Stein ziehen“, „ICH BIN FERTIG“ (leuchtet, sobald der Zug gültig ist).
- Mitspieler sehen den Zug des aktiven Spielers live entstehen.
- Animationen: Ziehen aus dem Beutel, Einrasten, Sortieren, Steine der anderen fliegen von ihrem Platz, Zugwechsel mit Banner und Zeitring. Bei „Bewegung reduzieren“ (System oder Einstellung) werden sie abgeschaltet.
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
