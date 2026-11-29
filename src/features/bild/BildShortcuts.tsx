import { Sheet } from '../../shell/Sheet';
import { BILD_KEYMAP, type BildBinding } from './bildKeymap';

const GROUPS: BildBinding['group'][] = ['Werkzeuge', 'Pinsel und Farben', 'Auswahl und Ebenen', 'Bearbeiten', 'Ansicht'];

/** Tastenkürzel-Übersicht des Bildprogramms (⌘/): Taste, Funktion, Name bei Adobe; nach Gruppen. */
export function BildShortcuts({ onClose }: { onClose(): void }) {
  return (
    <Sheet id="bild-keys-h" title="Tastenkürzel – Bild" wide onClose={onClose}>
      <div className="keys-scroll" tabIndex={0} aria-label="Liste der Tastenkürzel">
        <table className="keys-table">
          <thead>
            <tr>
              <th scope="col">Taste</th>
              <th scope="col">Funktion</th>
              <th scope="col">Bei Adobe</th>
            </tr>
          </thead>
          {GROUPS.map((g) => (
            <tbody key={g}>
              <tr>
                <th scope="rowgroup" colSpan={3} className="keys-group">
                  {g}
                </th>
              </tr>
              {BILD_KEYMAP.filter((b) => b.group === g).map((b) => (
                <tr key={`${b.command}-${b.display}`}>
                  <td>
                    <kbd>{b.display}</kbd>
                  </td>
                  <td>{b.label}</td>
                  <td className="muted">{b.adobe}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="keys-hint">
        Kürzel wirken nicht, solange ein Eingabefeld Fokus hat. Leertaste halten: Hand. Text: ⌘↩ oder ↩ im Ziffernblock übernimmt, Esc bricht ab.
        ⌘S sichert sofort und legt eine Version an; ⌘1/⌘2/⌘3 wechseln die Bereiche (darum heißt „100 %“ hier ⌥⌘0).
        Wie in Photoshop gehört ⌘M hier den Gradationskurven; „Fenster minimieren“ per Menü bleibt möglich. ⌘L, ⌘M und ⌘U rechnen direkt auf der
        Pixelebene (mit Rückgängig); als Einstellungsebene legst du sie über „Bild › Korrekturen“ an.
        Auswahlwerkzeuge: ⇧ vor dem Ziehen fügt hinzu, ⌥ zieht ab, ⇧⌥ bildet die Schnittmenge.
      </p>
    </Sheet>
  );
}
