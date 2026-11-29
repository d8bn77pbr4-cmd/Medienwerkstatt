import { ADJUSTMENT_LABELS, ADJUSTMENT_TYPES } from '../../domain/bild/adjust';
import { useBild } from '../../state/bildStore';
import * as act from './actions';
import { useBildUi } from './bildUi';
import { PopupMenu, type MenuEntry } from './PopupMenu';

const item = (label: string, onSelect: () => void, hint?: string, disabled?: boolean): Extract<MenuEntry, { kind: 'item' }> => ({ kind: 'item', label, onSelect, hint, disabled });
const ui = () => useBildUi.getState();

/**
 * Menüleiste des Bildprogramms: Bearbeiten, Bild (Korrekturen), Ebene, Auswahl. Dieselben Befehle wie die Tastenkürzel; die Korrekturen
 * hier legen Einstellungsebenen an, die direkten Fassungen (⌘L, ⌘M, ⌘U) rechnen die Pixel der aktiven Pixelebene um.
 */
export function Menubar() {
  const canUndo = useBild((s) => s.canUndo);
  const canRedo = useBild((s) => s.canRedo);
  const hasSel = useBildUi((s) => s.selection !== null);
  const doc = useBild((s) => s.doc);
  const active = doc?.layers.find((l) => l.id === doc.activeLayerId) ?? null;
  const direct = (t: (typeof ADJUSTMENT_TYPES)[number], hint?: string) => item(`${ADJUSTMENT_LABELS[t]} …`, () => act.openAdjustDialog(t), hint);

  const edit: MenuEntry[] = [
    item('Rückgängig', () => useBild.getState().undo(), '⌘Z', !canUndo),
    item('Wiederholen', () => useBild.getState().redo(), '⇧⌘Z', !canRedo),
    item('Frei transformieren', () => act.beginTransform(), '⌘T'),
    {
      kind: 'group',
      label: 'Transformieren',
      items: [
        item('Horizontal spiegeln', () => act.flipLayer('h')),
        item('Vertikal spiegeln', () => act.flipLayer('v')),
        item('90° im Uhrzeigersinn drehen', () => act.rotateLayer90(true)),
        item('90° gegen den Uhrzeigersinn drehen', () => act.rotateLayer90(false)),
      ],
    },
  ];
  const image: MenuEntry[] = [
    {
      kind: 'group',
      label: 'Korrekturen (Einstellungsebene)',
      items: ADJUSTMENT_TYPES.map((t) => item(ADJUSTMENT_LABELS[t], () => act.addAdjustmentLayer(t))),
    },
    {
      kind: 'group',
      label: 'Korrekturen direkt auf der Pixelebene',
      items: [direct('brightnessContrast'), direct('levels', '⌘L'), direct('curves', '⌘M'), direct('hueSaturation', '⌘U'), direct('blackWhite'), direct('exposure')],
    },
  ];
  const layer: MenuEntry[] = [
    item('Neue Ebene', () => act.newLayer(), '⇧⌘N'),
    item('Ebene duplizieren', () => act.duplicateLayer(), '⌘J'),
    item('Auf eine Ebene reduzieren', () => act.flatten()),
    {
      kind: 'group',
      label: 'Neue Füll- oder Einstellungsebene',
      items: ADJUSTMENT_TYPES.map((t) => item(ADJUSTMENT_LABELS[t], () => act.addAdjustmentLayer(t))),
    },
    {
      kind: 'group',
      label: 'Ebenenmaske',
      items: [
        item(hasSel ? 'Aus Auswahl hinzufügen' : 'Alle einblenden (weiße Maske)', () => act.addMask(false), undefined, !active || !!active.mask),
        item('Alle ausblenden (schwarze Maske)', () => act.addMask(true), undefined, !active || !!active.mask),
        item('Ebenenmaske löschen', () => act.deleteMask(), undefined, !active?.mask),
      ],
    },
  ];
  const select: MenuEntry[] = [
    item('Alles auswählen', () => act.selectAll(), '⌘A'),
    item('Auswahl aufheben', () => act.deselect(), '⌘D', !hasSel),
    item('Auswahl umkehren', () => act.invertSelection(), '⇧⌘I'),
    {
      kind: 'group',
      label: 'Ändern',
      items: [
        item('Weiche Kante …', () => ui().setSelectionDialog('feather'), '⇧F6', !hasSel),
        item('Erweitern …', () => ui().setSelectionDialog('grow'), undefined, !hasSel),
        item('Verkleinern …', () => ui().setSelectionDialog('shrink'), undefined, !hasSel),
      ],
    },
  ];
  return (
    <nav className="bild-menubar" aria-label="Menü">
      <PopupMenu label="Bearbeiten" entries={edit}>
        Bearbeiten
      </PopupMenu>
      <PopupMenu label="Bild" entries={image}>
        Bild
      </PopupMenu>
      <PopupMenu label="Ebene" entries={layer}>
        Ebene
      </PopupMenu>
      <PopupMenu label="Auswahl" entries={select}>
        Auswahl
      </PopupMenu>
    </nav>
  );
}
