import { Sheet } from '../../shell/Sheet';
import { MOTION_KEYMAP, type MotionBinding } from './motionKeymap';

const GROUPS: MotionBinding['group'][] = ['Zeit', 'Eigenschaften', 'Keyframes', 'Ebenen', 'Bearbeiten'];

/** Tastenkürzel-Übersicht des Motion-Programms (⌘/): Taste, Funktion, Name bei Adobe; nach Gruppen. */
export function MotionShortcuts({ onClose }: { onClose(): void }) {
  return (
    <Sheet id="motion-keys-h" title="Tastenkürzel – Motion" wide onClose={onClose}>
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
              {MOTION_KEYMAP.filter((b) => b.group === g).map((b) => (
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
        Kürzel wirken nicht, solange ein Eingabefeld Fokus hat. Die Zeiten der Keyframes liegen auf ganzen Bildern. ⌘S sichert sofort und legt eine Version
        an. Auf deutschen Tastaturen liegen die eckigen Klammern auf ⌥5 und ⌥6.
      </p>
    </Sheet>
  );
}
