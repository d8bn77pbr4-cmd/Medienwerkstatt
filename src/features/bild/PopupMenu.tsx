import { useEffect, useRef, useState, type ReactNode } from 'react';

export type MenuEntry =
  | { kind: 'item'; label: string; hint?: string; disabled?: boolean; onSelect(): void }
  | { kind: 'group'; label: string; items: Extract<MenuEntry, { kind: 'item' }>[] };

/**
 * Aufklappmenü (Menüleiste, „Neue Füll- oder Einstellungsebene“): Knopf mit `aria-haspopup`, Einträge als `menuitem`, in Gruppen
 * mit Überschrift. Pfeiltasten wechseln den Eintrag, Enter wählt, Esc und Klick daneben schließen. Nie animiert.
 */
export function PopupMenu({ label, children, entries, up = false, className = '', title }: { label: string; children: ReactNode; entries: MenuEntry[]; up?: boolean; className?: string; title?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);

  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(i + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') setOpen(false);
  };

  const item = (e: Extract<MenuEntry, { kind: 'item' }>) => (
    <button
      key={e.label}
      type="button"
      role="menuitem"
      className="bild-menu-item"
      disabled={e.disabled}
      onClick={() => {
        setOpen(false);
        e.onSelect();
      }}
    >
      <span>{e.label}</span>
      {e.hint && <kbd>{e.hint}</kbd>}
    </button>
  );

  return (
    <div className={`bild-menu${className ? ` ${className}` : ''}`} ref={root} onKeyDown={onKey}>
      <button ref={trigger} type="button" className="bild-menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={title ?? label} onClick={() => setOpen((o) => !o)}>
        {children}
      </button>
      {open && (
        <div className={`bild-menu-list${up ? ' is-up' : ''}`} role="menu" aria-label={label}>
          {entries.map((e) =>
            e.kind === 'item' ? (
              item(e)
            ) : (
              <div key={e.label} role="group" aria-label={e.label} className="bild-menu-group">
                <div className="bild-menu-head" aria-hidden="true">
                  {e.label}
                </div>
                {e.items.map(item)}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
