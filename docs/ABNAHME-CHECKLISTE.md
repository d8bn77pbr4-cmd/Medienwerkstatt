# Abnahme-Checkliste (Mac-Build)

Prüfung der Phase 1 auf dem Zielgerät (MacBook Pro 2019, Intel) mit der `.dmg` aus GitHub Actions. Die Kriterien 1–9 entsprechen Spec §12. Abhaken, Abweichungen unten notieren.

## 1. Installieren und starten
Kriterium: Die `.dmg` aus GitHub Actions lässt sich auf dem MacBook Pro 2019 installieren und starten.
- [ ] App gebaut (GitHub-Artefakt oder `scripts/build-mac-local.sh`) und installiert
- [ ] Actions → Lauf „build-mac“ → Artefakt „Medienwerkstatt-…“ laden, entpacken: `.dmg` ist größer als 60 MB (ffmpeg enthalten).
- [ ] `.dmg` öffnen, App nach „Programme“ ziehen: kopiert ohne Fehler.
- [ ] Erster Start per Rechtsklick → „Öffnen“ (bzw. „Trotzdem öffnen“): Fenster erscheint, Menüleiste „Medienwerkstatt“, kein Absturz.
- [ ] Zweiter Start per Doppelklick: öffnet ohne Meldung.
- [ ] Symbol im Dock und im Finder ist die blaue Kachel mit Klappe und Wellenform.

## 2. Erster Auftrag und Glücksrad-Takt
Kriterium: Beim ersten Start erscheint Auftrag #1 (Video oder Recherche) mit Frist; danach folgt das Glücksrad montags und donnerstags 00:00 (24 h zum Selbstdrehen, dann automatisch; höchstens 2 offene Aufträge; über Entwickler-Zeitsimulation testbar).
- [ ] Frisch gestartet (Ordner `~/Library/Application Support/Medienwerkstatt/` vorher entfernt): unter „Aufträge“ steht Auftrag #1 mit Kunde, Briefing und Frist (18:00 Ortszeit).
- [ ] Mit der Entwickler-Zeitsimulation bis zum nächsten Mo/Do vorspulen: Glücksrad „bereit“ im Chefbüro; drehen gibt Auftrag #2 aus, nach 24 h ohne Drehen automatisch.
- [ ] App beenden und neu starten: Aufträge und Fristen bleiben erhalten.

## 3. Import, Proxies, Vorschau
Kriterium: iPhone-Clips (HEVC/H.264, auch HDR) lassen sich importieren; Proxies werden erzeugt; Vorschau 1080p läuft flüssig (≥ 25 fps).
- [ ] iPhone-Clip (HEVC, 1080p 25 fps) importieren: erscheint in der Medienbibliothek mit Dauer und Auflösung.
- [ ] H.264-Clip („Kompatibel“-Aufnahme) importieren: gleiches Ergebnis.
- [ ] HDR-Clip importieren: Hinweis „Am Handy HDR-Video ausschalten“; Proxy sieht nicht ausgewaschen aus (SDR-Tonemapping).
- [ ] Proxy-Fortschritt wird angezeigt und endet; `Proxies/` im Projektordner enthält 720p-Dateien.
- [ ] Ein 30-fps-Clip in einer 25-fps-Sequenz: Bildraten-Warnung erscheint.
- [ ] 1080p-Material auf der Zeitleiste abspielen (Proxies aus und an): Wiedergabe flüssig, Bild und Ton synchron, keine Aussetzer über 30 s.

## 4. Schnittfunktionen und Kürzel
Kriterium: Alle in §7.1 „Muss“ genannten Schnittfunktionen und Shortcuts funktionieren.
- [ ] J/K/L (rückwärts, Stopp, vorwärts; mehrfaches L/J beschleunigt).
- [ ] I/O setzen Einblenden-/Ausblendmarke; Einfügen/Überschreiben aus dem Quelle-Monitor.
- [ ] Rasierklinge (Razor) teilt den Clip an der Abspielkopf-Position; Auswahl, Verschieben, Löschen, Lücke schließen (Ripple).
- [ ] Ripple-Trimmen an Clip-Kanten; Rückgängig/Wiederholen (⌘Z, ⇧⌘Z) über mehr als 20 Schritte.
- [ ] Clip-Pegel ändern; Ton-Blende (Audio-Fade) und Überblendung (⌘D) setzen.
- [ ] Farbe: Belichtung, Weißabgleich, Kurve wirken im Programm-Monitor sichtbar.
- [ ] Titel/Bauchbinde anlegen, Text, Schrift, Farbe, Position, Ein-/Ausblendung einstellen.
- [ ] Autosave: nach einer Änderung 2 s warten, App hart beenden (Aktivitätsanzeige), neu starten: Änderung ist da.

## 5. Export mit allen vier Presets
Kriterium: Export mit allen vier Presets erzeugt abspielbare Dateien mit korrekten Werten.
- [ ] Jedes der vier Presets (⌘M) exportieren; Fortschritt läuft bis 100 %.
- [ ] Jede Datei öffnet in QuickTime und läuft mit Bild und Ton.
- [ ] Werte prüfen (QuickTime → Fenster → Film-Informationen oder `ffprobe` im Terminal): Auflösung, Bildrate, Codec und Länge entsprechen dem Preset.
- [ ] Lautheit des Exports liegt im Zielbereich des Presets.

## 6. Abgabe und Abnahmeprotokoll
Kriterium: Abgabe → Abnahmeprotokoll in < 60 s (60-s-Film); jeder Abzug nennt Soll, Ist, Abzug, Behebung.
- [ ] 60-s-Film exportieren, abgeben, Stoppuhr: Abnahmeprotokoll erscheint in unter 60 s.
- [ ] Protokoll zeigt Gesamtpunkte, Abzüge nach Kategorie und einen Satz des Chefs.
- [ ] Jeder Abzug nennt Soll, Ist, Abzug und Behebung.
- [ ] Absichtlich zu lauter Film (Pegel +12 dB): Abzüge für Lautheit, True Peak, Clipping erscheinen mit den richtigen Werten.

## 7. Verspätung, Verfall, Bonus, Korrektur, Urlaub, Punktekonto
Kriterium: Verspätung, Verfall, Bonus, Korrekturschleife, Urlaub und Punktekonto funktionieren laut §8–9.
- [ ] Abgabe nach der Frist (Zeitsimulation): −10 pro angefangenem Tag, höchstens 3 Tage.
- [ ] Abgabe mehr als 24 h vor der Frist: Bonus +3; alle Technikwerte perfekt: +2.
- [ ] Nicht abgegebener Auftrag 3 Tage nach der Frist: verfällt, Konto −20.
- [ ] Korrekturschleife: „Nachbessern“ innerhalb von 24 h, Ergebnis höchstens 90; nach 24 h nicht mehr möglich; die bessere Bewertung zählt.
- [ ] Urlaub (Einstellungen): höchstens 14 Tage pro Kalenderjahr, nur im Voraus eintragbar (rückwirkend nicht möglich, Eingabe wird abgelehnt).
- [ ] Während des Urlaubs kommen keine neuen Aufträge, und es laufen keine Fristen (laufende Fristen verlängern sich um die Überschneidung mit dem Urlaub).
- [ ] Punktekonto und Stufe ändern sich mit der Summe (Aufstieg und Abstieg).

## 8. Recherche-Aufträge
Kriterium: Recherche-Aufträge sind in der App bearbeitbar und werden nach Regeln bewertet.
- [ ] Recherche-Auftrag öffnen: Felder und Quellen sind bearbeitbar und werden gespeichert.
- [ ] Abgabe mit leerem Pflichtfeld: −3 je Feld; weniger als 2 Quellen: −5; Text außerhalb des Längenrahmens: −3.
- [ ] Vollständige Recherche: Punkte ohne Abzug, Protokoll nennt Soll/Ist.

## 9. Gemini
Kriterium: Gemini: aus = keine Netzwerkverbindung; an = Vorschau + Zustimmung + Bewertung; Fehlerfall fällt sauber auf Regeln zurück.
- [ ] Gemini aus (Standard): während Abgabe und Abnahme besteht keine Netzwerkverbindung (z. B. WLAN aus: alles funktioniert; optional Little Snitch/Aktivitätsanzeige → Netzwerk).
- [ ] Gemini an, Schlüssel eingetragen: vor der Bewertung zeigt die App die Standbilder-Vorschau und fragt um Zustimmung.
- [ ] Ohne Zustimmung wird nichts gesendet; mit Zustimmung erscheint die Gestaltungsbewertung im Protokoll.
- [ ] Fehlerfall (falscher Schlüssel oder WLAN aus): Hinweis, Bewertung nach Regeln, kein Absturz, kein Punkteverlust durch den Fehler.

## Wiedergabe prüfen (Phase 2)
Hintergrund: Ein Medium mit „0:00“ und ohne Bildrate war ein Standbild, kein Video. Die Medienbibliothek zeigt die Art jetzt als Abzeichen („Video“, „Bild“, „Ton“), Bilder mit „Standbild“.
- [ ] Echtes iPhone-Video importieren (aus „Fotos“ per „Exportieren → Unverändertes Original exportieren“ oder per AirDrop, nicht als Vorschaubild): Abzeichen „Video“, Dauer und Bildrate stehen da.
- [ ] Clip per Doppelklick in den Quell-Monitor laden, mit Leertaste und L abspielen: Das Bild bewegt sich, der Ton läuft, der Zeitcode zählt.
- [ ] ⌘I (oder der Info-Knopf am Medium): „Medien-Info“ zeigt Art, Container, Video- und Audiocodec, Auflösung, fps, Dauer, Drehung, Original-Pfad und „Proxy: ja“, sobald der Proxy fertig ist.
- [ ] Eine Datei, die WebKit nicht abspielt (z. B. eine `.mkv` aus OBS): Der Monitor zeigt „Original lässt sich hier nicht abspielen – Proxy wird erstellt …“, danach „Vorschau nutzt Proxy (Original lässt sich hier nicht abspielen)“, und das Bild läuft. Der Export nutzt trotzdem das Original.
- [ ] Bleibt das Bild stehen, im Terminal nachsehen, was ffprobe in der Datei findet (das ffprobe liegt als Sidecar neben der App-Datei):

  ```
  /Applications/Medienwerkstatt.app/Contents/MacOS/ffprobe -v error -show_entries format=format_name,duration:stream=codec_type,codec_name,width,height -of compact "<Datei>"
  ```

  Ein Video zeigt etwa `format|format_name=mov,mp4,m4a,3gp,3g2,mj2|duration=12.345` und `stream|codec_name=hevc|codec_type=video|…`. Steht dort `image2`, `png_pipe` oder `mjpeg` ohne Dauer, ist die Datei ein Standbild.

## Keyframes prüfen (Phase 2)
- [ ] Clip wählen, Reiter „Effekteinstellungen“: Stoppuhr bei „Skalierung“ setzt eine Raute am Abspielkopf; Abspielkopf versetzen, Wert ändern → zweite Raute. Beim Abspielen zoomt das Bild im Programm-Monitor flüssig.
- [ ] Raute ziehen, ⇧-Klick für mehrere, ⌫ löscht nur die Rauten (der Clip bleibt), F9 setzt „Easy Ease“, Rechtsklick zeigt das Interpolations-Menü. Jede Geste ist ein Schritt für ⌘Z.
- [ ] Klick zwischen zwei Rauten wählt den Abschnitt (hellblau); der Regler setzt beide Randwerte.
- [ ] Bewegung (Skalierung, Position, Drehung), Deckkraft über V1 und animierte Belichtung exportieren (`h264_videotoolbox`): Die Datei in QuickTime sieht aus wie die Vorschau (Lage auf ±2 Pixel).
  Hintergrund: Der Export ändert für bewegte Clips die Bildgröße je Bild (`scale` mit eval=frame → `rotate` → `overlay`); das ist mit ffmpeg 6.1 getestet, nicht mit der Mac-Version des Sidecars.
- [ ] Lautstärke-Keyframes (Rampe auf −30 dB): beim Abspielen und im Export hörbar leiser.

## Bild prüfen (Phase 2, Teil D)
- [ ] App-Leiste oben: „Schnitt“, „Bild“, „Motion · Bald“, „Ton · Bald“. „Neues Projekt“ → Programm „Bild“ → Vorlage „YouTube-Thumbnail“ → Anlegen: Das Bildprogramm öffnet mit „Ebene 1“; die Übersicht zeigt die Marke „Bild“.
- [ ] Pinsel (B): Striche bleiben flüssig, auch bei 1920×1080 mit zehn Ebenen (⇧⌘N); [ ] ändert die Größe (auf der deutschen Tastatur ⌥5/⌥6), ⌘Z nimmt den Strich zurück, das Protokoll springt per Klick.
- [ ] Text (T): Klick ins Bild, tippen, ⌘↩ übernimmt (auch ↩ im Ziffernblock), Esc bricht ab. Die Schrift im Eingabefeld sieht aus wie danach im Bild.
- [ ] Ebenen ziehen im Bedienfeld „Ebenen“ (Zeiger-Ereignisse; HTML5-Ziehen kommt im Fenster nicht an), Auge, Schloss, Deckkraft, Doppelklick zum Umbenennen.
- [ ] Freistellen (C): Griffe ziehen, ↩ wendet an; ⌥⌘0 zeigt 100 % (⌘1 bleibt „Werkstatt“), ⌘0 das ganze Bild, Leertaste halten = Hand.
- [ ] „Bild platzieren …“ mit einem JPG aus „Fotos“ (kein HEIC: WebKit unter macOS 12 liest HEIC nicht); „Exportieren als …“ (⇧⌥⌘W) PNG und JPG, „Im Finder zeigen“ öffnet `Export/`.
- [ ] Im Projektordner liegen `bild.json` und `Ebenen/<ID>.png`; ⌘S legt eine Version an, „Ältere Version …“ holt sie samt Pixeln zurück.

## Bild prüfen (Phase 2, Teil E)
- [ ] ⌘M im Bildprogramm öffnet „Gradationskurven“ (direkt auf der Pixelebene) und minimiert das Fenster nicht (der Menüeintrag „Minimieren“ hat im Bildprogramm kein ⌘M mehr, siehe `free_cmd_m` in `main.rs`; „Minimieren“ per Menü funktioniert weiter). ⌘L und ⌘U öffnen Tonwertkorrektur und Farbton/Sättigung, ⌘T Frei transformieren, ⇧⌘I kehrt die Auswahl um, ⇧F6 öffnet „Weiche Kante“ (auf dem MacBook ggf. mit fn-Taste).
- [ ] Einstellungsebenen: „Neue Füll- oder Einstellungsebene“ im Bedienfeld „Ebenen“ und Menü „Bild“ legen sie an; „Eigenschaften“ zeigt Regler, Histogramm und Kurve. Kurve: Klick fügt einen Punkt hinzu, Ziehen aus dem Diagramm oder Entf entfernt ihn; Ziehen bleibt flüssig auch bei 1920×1080 mit zehn Ebenen.
- [ ] Füllmethoden (Safari 15): „Multiplizieren“, „Negativ multiplizieren“, „Ineinanderkopieren“, „Farbton“ und „Luminanz“ sehen auf einem Foto plausibel aus. Photoshop rechnet „Weiches Licht“ etwas anders, das ist bekannt.
- [ ] Masken: Auswahl aufziehen, „Ebenenmaske hinzufügen“; Malen auf der Maske (D/X wechseln Schwarz/Weiß); ⇧-Klick auf die Maskenminiatur schaltet sie aus (rotes Kreuz), ⌥-Klick zeigt sie allein. Im Projektordner liegt `Ebenen/<ID>.mask.png`; eine Version („Ältere Version …“) bringt die Maske zurück.
- [ ] Frei transformieren: Eckgriffe skalieren proportional (⇧ hebt das auf, ⌥ von der Mitte), außerhalb der Ecken drehen (⇧ rastet auf 15° ein); Zahlenfelder B/H/Winkel; ↩ übernimmt, Esc bricht ab. Text und Formen bleiben danach bearbeitbar (Textebene mit Doppelklick im Textwerkzeug).
- [ ] Zauberstab (W) mit Toleranz und „Benachbart“, ⇧ hinzufügen, ⌥ abziehen; ⌘Z nimmt auch Auswahlen zurück. Kopierstempel (S): ⌥-Klick wählt die Quelle, der Strich kopiert mit festem Versatz.
- [ ] Freistellen löscht standardmäßig Pixel außerhalb; ohne Häkchen bleiben sie (Ebene danach zurückschieben). Malen über den Ebenenrand hinaus vergrößert die Ebene.

## Plattform-Punkte

Nur auf dem Mac prüfbar (im Linux-Container und in Playwright nicht abgedeckt):

- [ ] Vorschau zeigt Bild und Ton aus dem Projektordner (Asset-Protokoll, CORS)
- [ ] Werkstatt: Dateien aus dem Finder auf das Fenster ziehen importiert sie (Drag & Drop nur im Tauri-Fenster); während des Ziehens zeigt die Medienbibliothek „Loslassen zum Importieren“, Verlassen des Fensters nimmt den Hinweis weg
- [ ] Werkstatt: Medium aus der Medienbibliothek in die Timeline ziehen (im Tauri-Fenster über Zeiger-Ereignisse, siehe `mediaDrag.ts`): Ein Etikett mit dem Namen folgt dem Zeiger, an der Ablage-Linie steht „Überschreiben · V1 + A1 · Zeit“; mit gedrückter ⌘-Taste wechselt es sofort auf „Einfügen“. Loslassen legt Bild und Ton verknüpft ab, ⌘Z nimmt alles in einem Schritt zurück
- [ ] Werkstatt: Medium auf den Quell-Monitor ziehen lädt es dort (wie Doppelklick); Esc während des Ziehens bricht ab
- [ ] Werkstatt: Markierten Text im Fenster ziehen zeigt keine Import-Fläche und importiert nichts
- [ ] Werkstatt: ⌘M (Export), ⌘D (Überblendung), ⌘L und ⌘K erreichen die Werkstatt und werden nicht vom macOS-Menü (Fenster minimieren, Lesezeichen) abgefangen
- [ ] Werkstatt: Import eines iPhone-Clips zeigt Proxy-Fortschritt, HDR-Hinweis „Am Handy HDR-Video ausschalten“ und die Bildraten-Warnung bei 30 fps in einer 25-fps-Sequenz
- [ ] Werkstatt: Pegelanzeige schlägt beim Abspielen aus (WebAudio-Analyser am Asset-Protokoll)
- [ ] Spulen im Vorschau-Monitor funktioniert (Asset-Protokoll): Klick in die Zeitleiste und Ziehen des Abspielkopfs springt sofort an die Stelle, Bild und Ton folgen (HTTP-Range). Fällt das aus: Rückfall auf lokalen HTTP-Server (Spec §6).
- [ ] Datei-Dialog: „Importieren“ öffnet den macOS-Dialog, mehrere Clips auswählbar, Abbrechen ändert nichts.
- [ ] „Im Finder zeigen“ öffnet den Finder mit markierter Datei bzw. dem Projektordner.
- [ ] Schlüsselbund: Gemini-Schlüssel speichern → Eintrag „Medienwerkstatt / gemini“ in der Schlüsselbundverwaltung; entfernen → Eintrag weg.
- [ ] Schlüsselbund: Solange Gemini aus ist, erscheint keine Schlüsselbund-Abfrage (weder beim Start noch bei Abgabe).
- [ ] Link zum Gratis-Schlüssel in den Einstellungen öffnet aistudio.google.com im Standardbrowser (Opener-Berechtigung); andere Adressen öffnen sich nicht.
- [ ] Echter Export mit Titel-PNG, LUT und `h264_videotoolbox`: Datei öffnet in QuickTime, Titel und Farblook sichtbar, Ton vorhanden.
- [ ] Fenster: Titelleiste (Overlay) lässt sich greifen, Ampelknöpfe überdecken keine Bedienelemente; Mindestgröße 1200×760 wird gehalten.
- [ ] Beenden mit ⌘Q während eines Exports oder Imports: keine halbfertigen Dateien im Projektordner.

## Ergebnis

Datum: ________  Build (Commit): ________  Abweichungen:
