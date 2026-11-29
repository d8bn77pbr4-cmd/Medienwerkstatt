import { ArrowLeftRight, Blend, Brush, Circle, CircleDashed, Crop, Eraser, Hand, Lasso, Move, PaintBucket, Pipette, RotateCcw, Square, SquareDashed, Stamp, Type, WandSparkles, ZoomIn, type LucideIcon } from 'lucide-react';
import { commitText } from './actions';
import { bildBinding, bildTooltip, type BildCommand } from './bildKeymap';
import { useBildUi, type BildTool } from './bildUi';

type Entry = { tool: BildTool; command: BildCommand; label: string; icon: LucideIcon };

/** Werkzeugname nach Unterwerkzeug (Rechteck/Ellipse, Füllen/Verlauf, Form). */
function useEntries(): Entry[] {
  const marquee = useBildUi((s) => s.marquee);
  const fillMode = useBildUi((s) => s.fillMode);
  const shapeKind = useBildUi((s) => s.shapeKind);
  return [
    { tool: 'move', command: 'tool.move', label: 'Verschieben', icon: Move },
    { tool: 'marquee', command: 'tool.marquee', label: marquee === 'rect' ? 'Auswahlrechteck' : 'Auswahlellipse', icon: marquee === 'rect' ? SquareDashed : CircleDashed },
    { tool: 'lasso', command: 'tool.lasso', label: 'Lasso', icon: Lasso },
    { tool: 'wand', command: 'tool.wand', label: 'Zauberstab', icon: WandSparkles },
    { tool: 'crop', command: 'tool.crop', label: 'Freistellen', icon: Crop },
    { tool: 'eyedropper', command: 'tool.eyedropper', label: 'Pipette', icon: Pipette },
    { tool: 'brush', command: 'tool.brush', label: 'Pinsel', icon: Brush },
    { tool: 'stamp', command: 'tool.stamp', label: 'Kopierstempel', icon: Stamp },
    { tool: 'eraser', command: 'tool.eraser', label: 'Radiergummi', icon: Eraser },
    { tool: 'fill', command: 'tool.fill', label: fillMode === 'fill' ? 'Füllwerkzeug' : 'Verlaufswerkzeug', icon: fillMode === 'fill' ? PaintBucket : Blend },
    { tool: 'text', command: 'tool.text', label: 'Text', icon: Type },
    { tool: 'shape', command: 'tool.shape', label: shapeKind === 'rect' ? 'Rechteck' : 'Ellipse', icon: shapeKind === 'rect' ? Square : Circle },
    { tool: 'hand', command: 'tool.hand', label: 'Hand', icon: Hand },
    { tool: 'zoom', command: 'tool.zoom', label: 'Zoom', icon: ZoomIn },
  ];
}

/** Werkzeug wählen (wie die Taste): offener Text wird vorher übernommen. */
export function chooseTool(t: BildTool): void {
  if (useBildUi.getState().editing && t !== 'text') commitText();
  useBildUi.getState().setTool(t);
}

/** Werkzeugleiste links mit Photoshop-Kürzeln, darunter Vorder- und Hintergrundfarbe (D, X). Werkzeugwechsel nie animiert. */
export function Toolbar() {
  const tool = useBildUi((s) => s.tool);
  const fg = useBildUi((s) => s.fg);
  const bg = useBildUi((s) => s.bg);
  return (
    <nav className="bild-tools" aria-label="Werkzeuge">
      {useEntries().map((e) => (
        <button
          key={e.tool}
          type="button"
          className="bild-tool"
          aria-pressed={tool === e.tool}
          aria-label={`${e.label} (${bildBinding(e.command)!.display})`}
          title={bildTooltip(e.command).replace(/^[^–]+/, `${e.label} `)}
          onClick={() => chooseTool(e.tool)}
        >
          <e.icon aria-hidden="true" />
        </button>
      ))}
      <div className="bild-colors" role="group" aria-label="Farben">
        <button
          type="button"
          className="bild-swatch is-fg"
          style={{ background: fg }}
          aria-label={`Vordergrundfarbe ${fg} – ändern`}
          title="Vordergrundfarbe – Klick öffnet den Farbwähler"
          onClick={() => useBildUi.getState().setColorTarget('fg')}
        />
        <button
          type="button"
          className="bild-swatch is-bg"
          style={{ background: bg }}
          aria-label={`Hintergrundfarbe ${bg} – ändern`}
          title="Hintergrundfarbe – Klick öffnet den Farbwähler"
          onClick={() => useBildUi.getState().setColorTarget('bg')}
        />
        <button type="button" className="bild-mini is-swap" aria-label="Farben vertauschen (X)" title={bildTooltip('color.swap')} onClick={() => useBildUi.getState().swapColors()}>
          <ArrowLeftRight aria-hidden="true" />
        </button>
        <button type="button" className="bild-mini is-reset" aria-label="Standardfarben Schwarz und Weiß (D)" title={bildTooltip('color.reset')} onClick={() => useBildUi.getState().resetColors()}>
          <RotateCcw aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
