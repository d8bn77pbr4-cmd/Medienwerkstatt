import { Sheet } from '../../shell/Sheet';
import { TON_KEYMAP, type TonBinding } from './tonKeymap';

const GROUPS: TonBinding['group'][] = ['Wiedergabe', 'Ansicht', 'Bearbeiten'];

/** Tastenkürzel-Übersicht des Ton-Programms (⌘/): Taste, Funktion, Name bei Adobe; nach Gruppen. */
export function TonShortcuts({ onClose }: { onClose(): void }) {
  return (
    <Sheet id="ton-keys-h" title="Tastenkürzel – Ton" wide onClose={onClose}>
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
              {TON_KEYMAP.filter((b) => b.group === g).map((b) => (
                <tr key={b.command}>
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
        Kürzel wirken nicht, solange ein Eingabefeld Fokus hat. In der Wellenform wählst du mit der Maus einen Bereich aus; ein Klick setzt die
        Schreibmarke. ⌘S sichert sofort und legt eine Version an.
      </p>
    </Sheet>
  );
}
