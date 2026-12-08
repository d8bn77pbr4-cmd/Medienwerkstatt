import { useEffect, useState } from 'react';
import { tileId, NUMBERED_TILES } from '../../shared/tiles.ts';
import { getName, getPrefs, saveName, savePrefs, type Prefs } from '../store.ts';
import { navigate } from '../router.ts';
import { Field, Screen, Toggle } from '../ui/common.tsx';
import { Tile } from '../ui/Tile.tsx';

export function SettingsScreen() {
  const [prefs, setPrefs] = useState<Prefs>(getPrefs());
  const [name, setName] = useState(getName());
  const update = (p: Partial<Prefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    savePrefs(next);
  };
  return (
    <Screen title="Einstellungen" onBack={() => navigate('/')}>
      <div className="form">
        <Field label="Dein Name" hint="Wird beim Erstellen und Beitreten vorgeschlagen.">
          <input className="input" value={name} maxLength={20} onChange={(e) => { setName(e.target.value); saveName(e.target.value); }} />
        </Field>
        <Field label="Animationen">
          <select className="input" value={prefs.motion} onChange={(e) => update({ motion: e.target.value as Prefs['motion'] })}>
            <option value="system">Wie im System eingestellt</option>
            <option value="full">Alle Animationen</option>
            <option value="reduced">Reduziert</option>
          </select>
        </Field>
        <Field label="Steingröße">
          <select className="input" value={prefs.tileSize} onChange={(e) => update({ tileSize: e.target.value as Prefs['tileSize'] })}>
            <option value="normal">Normal</option>
            <option value="large">Groß</option>
          </select>
        </Field>
        <div className="tile-preview" aria-hidden="true">
          <Tile id={tileId(0, 6)} /><Tile id={tileId(1, 11)} /><Tile id={tileId(2, 9)} /><Tile id={tileId(3, 13)} /><Tile id={NUMBERED_TILES} />
        </div>
        <Toggle label="Hinweise beim Legen" hint="Zeigt, was für einen gültigen Zug noch fehlt." checked={prefs.showHints} onChange={(v) => update({ showHints: v })} />
      </div>
      <p className="muted small">Alles wird nur auf diesem Gerät gespeichert. Seitenversion {__APP_VERSION__}</p>
    </Screen>
  );
}

export function HelpScreen() {
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <Screen title="Anleitung" onBack={() => navigate('/')} wide>
      <div className="prose">
        <h2>Ziel</h2>
        <p>Wer zuerst alle Steine von seiner Bank auf den Tisch gelegt hat, gewinnt die Runde.</p>
        <h2>Steine</h2>
        <p>106 Steine: die Zahlen 1 bis 13 in vier Farben, jede Kombination zweimal, dazu zwei Joker. Jeder bekommt 14 Steine, der Rest liegt verdeckt im Beutel.</p>
        <h2>Gültige Sätze</h2>
        <div className="example">
          <div className="set-demo"><Tile id={tileId(0, 7)} small /><Tile id={tileId(1, 7)} small /><Tile id={tileId(2, 7)} small /></div>
          <p><b>Gruppe:</b> 3 oder 4 Steine mit derselben Zahl in verschiedenen Farben.</p>
        </div>
        <div className="example">
          <div className="set-demo"><Tile id={tileId(3, 4)} small /><Tile id={tileId(3, 5)} small /><Tile id={NUMBERED_TILES} small /><Tile id={tileId(3, 7)} small /></div>
          <p><b>Reihe:</b> mindestens 3 aufeinanderfolgende Zahlen in einer Farbe. Der Joker ersetzt einen beliebigen Stein.</p>
        </div>
        <h2>Ein Zug</h2>
        <ul>
          <li>Ziehe Steine von deiner Bank auf den Tisch – auf einen Satz, um ihn zu verlängern, oder auf eine freie Stelle für einen neuen Satz.</li>
          <li>Statt zu ziehen kannst du einen Stein antippen und dann den Satz oder die freie Fläche antippen.</li>
          <li>Die erste Auslage muss mindestens 30 Punkte haben (Summe der Zahlen) und nur aus deinen eigenen Steinen bestehen.</li>
          <li>Danach darfst du liegende Sätze umbauen: Steine verschieben, Reihen teilen, Joker austauschen. Am Ende muss jeder Satz gültig sein.</li>
          <li>Mit <b>ICH BIN FERTIG</b> wird der ganze Tisch geprüft – auf dem Server, damit niemand schummeln kann.</li>
          <li>Kannst oder willst du nicht legen, ziehe einen Stein. Ist der Beutel leer, passt du.</li>
          <li><b>Zurück</b> nimmt den letzten Schritt zurück, <b>Neu</b> setzt den ganzen Zug zurück.</li>
        </ul>
        <h2>Wertung</h2>
        <p>Die anderen zählen ihre Reststeine als Minuspunkte (Joker 30), der Gewinner bekommt die Summe. Ist der Beutel leer und niemand kann legen, gewinnt, wer die wenigsten Punkte auf der Bank hat.</p>
        <h2>Hausregeln</h2>
        <p>Unter „Hausregeln“ legst du eigene Profile an: Startsteine, Mindestauslage, Joker, Zeitlimit, Strafen, Reihen über 13 hinaus und mehr.</p>
        <h2 id="installieren">Als App installieren</h2>
        <ul>
          <li><b>iPhone/iPad (Safari):</b> Teilen-Symbol antippen → „Zum Home-Bildschirm“.</li>
          <li><b>Android (Chrome):</b> Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.</li>
          <li><b>Mac/Windows (Chrome, Edge):</b> Installieren-Symbol in der Adressleiste. <b>Safari auf dem Mac:</b> Ablage → „Zum Dock hinzufügen“.</li>
        </ul>
        <p className="muted small">Die Oberfläche startet auch offline; zum Spielen braucht es eine Internetverbindung.</p>
      </div>
    </Screen>
  );
}
