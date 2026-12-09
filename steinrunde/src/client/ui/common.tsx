import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Tile } from './Tile.tsx';
import { tileId } from '../../shared/tiles.ts';
import { navigate } from '../router.ts';

export function Logo({ size = 'big' }: { size?: 'big' | 'small' }) {
  return (
    <div className={`logo logo-${size}`} aria-label="Steinrunde">
      <div className="logo-tiles" aria-hidden="true">
        <Tile id={tileId(1, 7)} small />
        <Tile id={tileId(2, 8)} small />
        <Tile id={tileId(3, 9)} small />
      </div>
      <span className="logo-word">Steinrunde</span>
    </div>
  );
}

export function Screen({ title, children, onBack, wide }: { title?: string; children: ReactNode; onBack?: () => void; wide?: boolean }) {
  return (
    <div className="screen">
      <div className={`panel${wide ? ' wide' : ''}`}>
        {(title || onBack) && (
          <header className="panel-head">
            {onBack && (
              <button className="icon-btn" onClick={onBack} aria-label="Zurück">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              </button>
            )}
            {title && <h1>{title}</h1>}
          </header>
        )}
        {children}
      </div>
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <div className="loading-tiles" aria-hidden="true">
        <Tile id={tileId(0, 1)} small />
        <Tile id={tileId(1, 2)} small />
        <Tile id={tileId(2, 3)} small />
      </div>
      {label && <p>{label}</p>}
    </div>
  );
}

export function NotFound() {
  return (
    <Screen title="Seite nicht gefunden">
      <p>Diese Seite gibt es nicht.</p>
      <button className="btn primary" onClick={() => navigate('/')}>Zur Startseite</button>
    </Screen>
  );
}

/* ---------- toasts ---------- */

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'good';
}

let toastSeq = 0;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const push = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastSeq;
    setToasts((t) => [...t.filter((x) => x.text !== text).slice(-2), { id, text, kind }]);
    timers.current.set(id, setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 5000 : 3200));
  }, []);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return { toasts, push };
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
      ))}
    </div>
  );
}

/* ---------- small form helpers ---------- */

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="toggle-row">
      <span>
        <span className="field-label">{label}</span>
        {hint && <span className="field-hint">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Stepper({ value, min, max, step = 1, onChange, unit, label }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string; label: string;
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="icon-btn" onClick={() => set(value - step)} disabled={value <= min} aria-label={`${label} verringern`}>−</button>
      <output>{value}{unit ? <small> {unit}</small> : null}</output>
      <button type="button" className="icon-btn" onClick={() => set(value + step)} disabled={value >= max} aria-label={`${label} erhöhen`}>+</button>
    </div>
  );
}

export function Modal({ children, onClose, label }: { children: ReactNode; onClose?: () => void; label: string }) {
  useEffect(() => {
    if (!onClose) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
