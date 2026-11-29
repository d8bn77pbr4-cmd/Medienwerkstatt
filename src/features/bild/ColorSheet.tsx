import { useState, type FormEvent } from 'react';
import { parseHex } from '../../domain/bild/color';
import { Sheet } from '../../shell/Sheet';
import { useBildUi } from './bildUi';

const SWATCHES = ['#000000', '#ffffff', '#8e8e93', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#af52de', '#ff2d55'];

/** Farbwähler für Vorder- bzw. Hintergrundfarbe: Systemfarbwähler, Hex-Eingabe und Farbfelder. Enter übernimmt, Esc bricht ab. */
export function ColorSheet({ which, onClose }: { which: 'fg' | 'bg'; onClose(): void }) {
  const start = useBildUi((s) => s[which]);
  const [hex, setHex] = useState(start);
  const [text, setText] = useState(start);
  const title = which === 'fg' ? 'Vordergrundfarbe' : 'Hintergrundfarbe';
  const valid = parseHex(text);
  const pick = (h: string) => {
    setHex(h);
    setText(h);
  };
  const submit = () => {
    const v = parseHex(text) ?? hex;
    useBildUi.getState().setColor(which, v);
    onClose();
  };
  return (
    <Sheet
      id="bild-color-h"
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="bild-color-form" className="btn btn-primary" disabled={!valid}>
            OK
          </button>
        </>
      }
    >
      <form
        id="bild-color-form"
        className="bild-color-form"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (valid) submit();
        }}
      >
        <div className="bild-color-row">
          <span className="bild-color-preview" style={{ background: valid ?? hex }} aria-hidden="true" />
          <div className="field">
            <label htmlFor="bild-color-native">Farbe wählen</label>
            <input id="bild-color-native" type="color" value={valid ?? hex} onChange={(e) => pick(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="bild-color-hex">Hex</label>
            <input
              id="bild-color-hex"
              type="text"
              data-autofocus
              autoComplete="off"
              spellCheck={false}
              maxLength={7}
              value={text}
              aria-invalid={valid ? undefined : true}
              aria-describedby={valid ? undefined : 'bild-color-err'}
              onChange={(e) => setText(e.target.value)}
              style={{ width: 110 }}
            />
          </div>
        </div>
        {!valid && (
          <p id="bild-color-err" className="ws-warn" role="alert">
            Gib eine Farbe als Hex ein, z. B. #1a4fd0.
          </p>
        )}
        <div className="bild-swatches" role="group" aria-label="Farbfelder">
          {SWATCHES.map((s) => (
            <button key={s} type="button" className="bild-swatch-btn" style={{ background: s }} aria-label={s} aria-pressed={(valid ?? hex) === s} onClick={() => pick(s)} />
          ))}
        </div>
      </form>
    </Sheet>
  );
}
