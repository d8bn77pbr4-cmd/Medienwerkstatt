# Phase 2: Kreativ-Werkstatt (Nutzer-Feedback vom 2026-11-28)

Quelle: das Pages-Dokument „Änderungen medienwerkstadt“ des Nutzers (mit Screenshots).
Leitbild: Die App ist eine **Kreativ-Werkstatt** nach dem Vorbild der Adobe Cloud, mit eigenem Design.
Funktionen, Shortcuts und Feinheiten (Filter, Color Grading) sollen so nah wie möglich an den Originalen sein.

## Entscheidungen des Nutzers
- **Reihenfolge:**
  1. Fehler „Video spielt nicht ab“;
  2. **Schnitt verbessern** (Keyframes, Presets, Drag & Drop);
  3. Werkstatt als App-Sammlung mit dem **Bildprogramm (Photoshop-artig)** als nächster App;
  4. Glücksrad und Recherche-Hub.
- **Glücksrad:** Pro Woche darfst du zweimal selbst drehen, ab Montag und ab Donnerstag. Wer nicht dreht, bekommt den Auftrag nach 24 h automatisch. Die Frist beträgt 3–4 Tage. Der 72-h-Takt entfällt.
- **Presets:** Die App bringt eine eigene, freie Bibliothek mit. Dazu kommt der Import selbst geladener LUTs (.cube) und Sounds (.wav, .mp3, .m4a). Fremde Pakete werden nicht mitgeliefert (Lizenzen).

## 2a Fehler: „Video spielt nicht ab, nur Standbild“
Befund aus dem Screenshot:
- Das einzige Medium hat einen UUID-Namen und zeigt „0:00 640×360“.
- `probe` hat es als **Bild** erkannt (Format `image2`, Dauer 0), und Bilder werden als 5-s-Standbild eingefügt.
- Die Datei ist also sehr wahrscheinlich ein Standbild, etwa ein Vorschaubild aus Fotos oder Nachrichten.

Ob echte Videos im Tauri-Fenster abspielen (Asset-Protokoll, HEVC/MOV in WKWebView), ist noch ungeprüft.

Maßnahmen:
- Die Medienbibliothek zeigt die **Art** deutlich an (Video, Bild, Ton) und bei Bildern „Standbild“.
- Es gibt eine **Medien-Info** mit Codec, Auflösung, fps, Dauer und Pfad.
- Kann ein `<video>` die Datei nicht abspielen (MediaError), wechselt die Vorschau automatisch auf den Proxy (H.264). Fehlt der Proxy, wird er erzeugt. Der Hinweis lautet „Vorschau nutzt Proxy“, mit klarer Meldung statt stummem Standbild.
- Diagnose-Weg in die Abnahme-Checkliste.

## 2b Schnitt verbessern
1. **Drag & Drop**
   - aus dem Finder ins Fenster oder in die Medienbibliothek (prüfen, ob Tauri v2 `dragDropEnabled` und das Ereignis korrekt verdrahtet sind);
   - aus der Medienbibliothek in die Timeline: Ablegen auf Spur und Zeit; normal Überschreiben, mit ⌘ Einfügen, wie in Premiere;
   - aus der Medienbibliothek in den Quellmonitor.
2. **Keyframes** je Clip
   - Parameter: Skalierung (Zoom), Position X/Y, Drehung, Deckkraft, Lautstärke; Farbe: Helligkeit, Kontrast, Sättigung, Gamma.
   - Bedienung: Stoppuhr je Parameter, Keyframe-Navigator (◀ ◆ ▶) und Rauten in der Clip-Spur, die sich ziehen und löschen lassen.
   - Interpolation: linear, Ease In/Out oder Halten.
   - „Abschnitte“ zwischen zwei Keyframes sind auswählbar. Eine Änderung im Abschnitt setzt beide Randwerte.
   - Vorschau (WebGL) und Export (ffmpeg-Ausdrücke mit `eval=frame`) liefern dasselbe Ergebnis.
3. **Presets-Bedienfeld „Effekte“**, wie das Effekte-Bedienfeld in Premiere: Suche und Kategorien; Anwenden durch Ziehen auf einen Clip oder Schnitt oder per Doppelklick.
   - Übergänge: Kreuzblende, Blende über Schwarz und Weiß, Wischen in 4 Richtungen, Schieben links und rechts, Kreis auf und zu, Auflösen.
   - Looks und Belichtung: Warm, Kalt, Teal & Orange, Schwarzweiß, Kontrast+, Vintage, Nacht, Belichtung ±1 Blende, Entsättigt.
   - Soundeffekte, selbst synthetisiert und daher frei: Whoosh, Swoosh, Klick, Pop, Impact, Riser, Ding, Raumton.
   - Import: eigene .cube-LUTs und Sounds landen in der eigenen Bibliothek (App-Daten).

## 2c Werkstatt als App-Sammlung (spätere Runde)
- Unter „Werkstatt“ öffnet sich ein Unterreiter oder Launcher mit eigenen Programmen. Jedes hat seine eigene Oberfläche, Shortcuts und Projekte:
  - **Schnitt** (Premiere-artig, besteht);
  - **Bild** (Photoshop-artig, als Nächstes): Ebenen, Masken, Auswahl, Pinsel, Filter, Gradationskurven, Freistellen, Export;
  - später **Motion** (After-Effects-artig) und **Ton** (Audition-artig).
- Die Projektübersicht zeigt je Projekt die App.

## 2d Chefbüro und Recherche (spätere Runde)
- **Glücksrad** (siehe oben) mit vielen Themenfeldern:
  - Psychologie, Biografien (die Geschichte hinter einer Person), True Crime (sachlich, ohne Opfer zu verletzen);
  - Wirtschaftsgeschichte, Kriege und Konflikte (historisch, sachlich), Linguistik, Sport;
  - Wissenschaft, Kunst, Musik, Technik, Umwelt …
- **Recherche-Hub**: Alle Recherchen lassen sich als eigene Dokumente bearbeiten, erweitern, speichern und verwalten, auch ohne Auftrag.
  - Quellen, Notizen und Versionen;
  - direkte Verknüpfung mit Projekten in beide Richtungen und schnelles Hin- und Herspringen.
  - Kein kostenpflichtiger API-Schlüssel nötig, Gemini bleibt optional.

## 2c Detail: App-Sammlung und Bildprogramm „Bild“ (Stand 2026-11-28)
Die Werkstatt bekommt eine App-Leiste mit diesen Einträgen:
- **Schnitt**
- **Bild**
- **Motion** und **Ton**, beide vorerst „Bald“

Jedes Projekt gehört zu einer App. „Neues Projekt“ fragt zuerst nach der App. Die Projektübersicht zeigt die App als Marke und kann danach filtern.

Das **Bild**-Programm ist Photoshop-artig, mit eigenem Design. Die Kürzel folgen Photoshop. Es kommt in drei Schritten.

**D: Grundgerüst**
- Dokument mit Größe, Auflösung und Hintergrund. Vorlagen:
  - YouTube-Thumbnail 1280×720
  - Instagram 1080×1080 und 1080×1350
  - Story 1080×1920
  - Plakat A4 bei 150 ppi
- Ebenen: Pixel, Text und Form. Je Ebene: Deckkraft, Sichtbarkeit und Sperren; Reihenfolge per Ziehen.
- Werkzeuge: Verschieben (V), Auswahlrechteck und -ellipse (M), Lasso (L), Pinsel (B), Radiergummi (E), Füllen und Verlauf (G), Text (T), Rechteck und Ellipse (U), Freistellen (C), Pipette (I), Hand (H/Leertaste), Zoom (Z/⌘+/⌘−/⌘0)
- Vorder- und Hintergrundfarbe mit D/X, Pinselgröße mit [ ]
- Bearbeiten: Protokoll (Undo/Redo); Speichern als eigenes Format im Projektordner; Bild platzieren (Import); Export als PNG oder JPG

**E: Korrekturen und Masken**
- Einstellungsebenen: Helligkeit/Kontrast, Tonwertkorrektur, Gradationskurven, Farbton/Sättigung, Schwarzweiß, Belichtung
- Ebenenmasken zum Malen
- Füllmethoden: Normal, Multiplizieren, Negativ multiplizieren, Ineinanderkopieren, Weiches Licht, Hartes Licht, Farbig abwedeln, Farbig nachbelichten, Differenz, Farbe, Luminanz
- Frei transformieren (⌘T), Auswahl umkehren (⇧⌘I), Zauberstab (W), Kopierstempel (S)

**F: Verzahnung**
- Bild-Export direkt in ein Schnitt-Projekt, z. B. als Titelgrafik oder Thumbnail
- Später: Chef-Feedback für Bilder (Auflösung, Kontrast, Lesbarkeit von Text) und Bild-Aufträge
