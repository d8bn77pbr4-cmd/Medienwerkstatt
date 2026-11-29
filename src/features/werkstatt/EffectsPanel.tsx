import { AudioWaveform, ChevronDown, ChevronRight, Contrast, Folder, FolderOpen, Palette, Search, Sun, SunDim, Trash, Upload, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { getBackend } from '../../backend';
import type { VideoStyle } from '../../domain/timeline/transitionStyles';
import { applyToSelection } from './effectsApply';
import { FOLDERS, dragIdOf, effectsFor, matches, type Effect, type FolderId } from './effectsCatalog';
import { useLibrary } from './library';
import { mediaDragSource } from './mediaDrag';
import { useWerkstatt } from './uiStore';

/** Kleines Bild eines Übergangs: links Bild A, rechts Bild B (nur Zierde, die Bedeutung steht im Namen). */
function TransitionIcon({ style }: { style: VideoStyle }) {
  const id = `fxg-${style}`;
  const A = 'var(--surface-3)';
  const B = 'var(--accent)';
  let body: JSX.Element;
  switch (style) {
    case 'dissolve':
    case 'dipBlack':
    case 'dipWhite': {
      const mid = style === 'dipBlack' ? '#000' : style === 'dipWhite' ? '#fff' : null;
      body = (
        <>
          <defs>
            <linearGradient id={id}>
              <stop offset="0" stopColor={A} />
              {mid && <stop offset="0.5" stopColor={mid} />}
              <stop offset="1" stopColor={B} />
            </linearGradient>
          </defs>
          <rect width="30" height="20" rx="3" fill={`url(#${id})`} />
        </>
      );
      break;
    }
    case 'wipeLeft':
      body = <><rect width="30" height="20" rx="3" fill={A} /><rect x="15" width="15" height="20" fill={B} /></>;
      break;
    case 'wipeRight':
      body = <><rect width="30" height="20" rx="3" fill={A} /><rect width="15" height="20" fill={B} /></>;
      break;
    case 'wipeUp':
      body = <><rect width="30" height="20" rx="3" fill={A} /><rect y="10" width="30" height="10" fill={B} /></>;
      break;
    case 'wipeDown':
      body = <><rect width="30" height="20" rx="3" fill={A} /><rect width="30" height="10" fill={B} /></>;
      break;
    case 'pushLeft':
    case 'pushRight': {
      const left = style === 'pushLeft';
      body = (
        <>
          <rect width="30" height="20" rx="3" fill={A} />
          <rect x="15" width="15" height="20" fill={B} />
          <path d={left ? 'M21 10H9M12 6l-4 4 4 4' : 'M9 10h12M18 6l4 4-4 4'} stroke="var(--ink)" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
      break;
    }
    case 'circleOpen':
      body = <><rect width="30" height="20" rx="3" fill={A} /><circle cx="15" cy="10" r="6.5" fill={B} /></>;
      break;
    case 'circleClose':
      body = <><rect width="30" height="20" rx="3" fill={B} /><circle cx="15" cy="10" r="6.5" fill={A} /></>;
      break;
    case 'noise':
      body = (
        <>
          <rect width="30" height="20" rx="3" fill={A} />
          {[[3, 3], [9, 6], [15, 2], [21, 5], [26, 3], [5, 11], [12, 9], [19, 12], [24, 10], [8, 16], [16, 15], [23, 16], [27, 14]].map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="3" height="3" fill={B} />
          ))}
        </>
      );
      break;
  }
  return (
    <svg className="fx-icon" viewBox="0 0 30 20" width="30" height="20" aria-hidden="true" focusable="false">
      {body}
    </svg>
  );
}

function EffectIcon({ e }: { e: Effect }) {
  switch (e.kind) {
    case 'transition':
      return <TransitionIcon style={e.style} />;
    case 'look':
      return <span className="fx-icon fx-swatch" style={{ background: `linear-gradient(135deg, ${e.look.swatch[0]}, ${e.look.swatch[1]})` }} aria-hidden="true" />;
    case 'exposure': {
      const Icon = e.preset.id === 'auto-kontrast' ? Contrast : e.preset.delta.exposure && e.preset.delta.exposure < 0 ? SunDim : Sun;
      return <Icon className="fx-icon fx-glyph" aria-hidden="true" />;
    }
    case 'sound':
      return <AudioWaveform className="fx-icon fx-glyph" aria-hidden="true" />;
    case 'lut':
      return <Palette className="fx-icon fx-glyph" aria-hidden="true" />;
    case 'usersound':
      return <Volume2 className="fx-icon fx-glyph" aria-hidden="true" />;
  }
}

type Row = { kind: 'folder'; id: FolderId; key: string } | { kind: 'effect'; effect: Effect; key: string };

/**
 * Bedienfeld „Effekte“ (Premiere: Effekte-Bedienfeld): Suche, Ordner mit Übergängen, Looks, Belichtung, Soundeffekten und den
 * eigenen importierten LUTs und Sounds. Anwenden: auf einen Schnitt bzw. Clip der Timeline ziehen, Doppelklick oder Eingabe
 * (wirkt auf die Auswahl), bei Übergängen auch ⌘D. Als Baum bedienbar (↑ ↓ ← →, Eingabe, `/` oder ⌘F zur Suche).
 */
export function EffectsPanel({ playhead }: { playhead: () => number }) {
  const entries = useLibrary((s) => s.entries);
  const error = useLibrary((s) => s.error);
  const searchRequest = useWerkstatt((s) => s.effectsSearch);
  const effectSel = useWerkstatt((s) => s.effectSel);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Record<FolderId, boolean>>({ transitions: true, looks: true, exposure: true, sounds: true, own: true });
  const [active, setActive] = useState<string>('folder:transitions');
  const [confirm, setConfirm] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const tree = useRef<HTMLUListElement>(null);
  const dragMode = getBackend().inPageDrag;

  useEffect(() => {
    void useLibrary.getState().load();
  }, []);
  useEffect(() => {
    if (searchRequest > 0) search.current?.focus();
  }, [searchRequest]);

  const effects = useMemo(() => effectsFor(entries), [entries]);
  const hits = useMemo(() => effects.filter((e) => matches(e, query)), [effects, query]);
  const searching = query.trim() !== '';
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const f of FOLDERS) {
      const inFolder = hits.filter((e) => e.folder === f.id);
      if (searching && inFolder.length === 0) continue;
      out.push({ kind: 'folder', id: f.id, key: `folder:${f.id}` });
      if (searching || open[f.id]) for (const effect of inFolder) out.push({ kind: 'effect', effect, key: effect.id });
    }
    return out;
  }, [hits, open, searching]);
  const activeKey = rows.some((r) => r.key === active) ? active : (rows[0]?.key ?? '');

  const focusRow = (key: string) => {
    setActive(key);
    requestAnimationFrame(() => tree.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus());
  };
  const toggle = (id: FolderId, to?: boolean) => setOpen((o) => ({ ...o, [id]: to ?? !o[id] }));
  const apply = (e: Effect) => {
    useWerkstatt.getState().selectEffect(e.id);
    void applyToSelection(e, playhead());
  };

  const onKeyDown = (ev: KeyboardEvent<HTMLUListElement>) => {
    const i = rows.findIndex((r) => r.key === activeKey);
    const row = rows[i];
    if (!row) return;
    const go = (j: number) => {
      ev.preventDefault();
      const r = rows[Math.min(rows.length - 1, Math.max(0, j))];
      if (r) focusRow(r.key);
    };
    switch (ev.key) {
      case 'ArrowDown':
        return go(i + 1);
      case 'ArrowUp':
        return go(i - 1);
      case 'Home':
        return go(0);
      case 'End':
        return go(rows.length - 1);
      case 'ArrowRight':
        if (row.kind === 'folder') {
          ev.preventDefault();
          if (!open[row.id] && !searching) toggle(row.id, true);
          else go(i + 1);
        }
        return;
      case 'ArrowLeft':
        ev.preventDefault();
        if (row.kind === 'folder') {
          if (open[row.id] && !searching) toggle(row.id, false);
        } else go(rows.findIndex((r) => r.kind === 'folder' && r.id === row.effect.folder));
        return;
      case 'Enter':
      case ' ':
        ev.preventDefault();
        if (row.kind === 'folder') toggle(row.id);
        else apply(row.effect);
        return;
      case 'Delete':
      case 'Backspace':
        if (row.kind === 'effect' && (row.effect.kind === 'lut' || row.effect.kind === 'usersound')) {
          ev.preventDefault();
          setConfirm(row.effect.id);
        }
        return;
    }
  };

  const pending = confirm ? effects.find((e) => e.id === confirm) : undefined;
  const activeEffect = rows.find((r) => r.key === activeKey && r.kind === 'effect') as Extract<Row, { kind: 'effect' }> | undefined;

  return (
    <section className="fx" aria-labelledby="fx-h">
      <div className="ws-panel-head">
        <h2 id="fx-h" className="ws-h">Effekte</h2>
      </div>
      <div className="fx-search">
        <Search aria-hidden="true" />
        <input
          ref={search}
          type="search"
          aria-label="Effekte durchsuchen"
          placeholder="Effekte suchen"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQuery('');
              tree.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (rows[0]) focusRow(activeKey || rows[0].key);
            }
          }}
        />
      </div>
      <div className="fx-import">
        <button type="button" className="btn btn-small" onClick={() => void useLibrary.getState().importLut()} title="Eine 3D-LUT (.cube) in deine Bibliothek kopieren">
          <Upload aria-hidden="true" /> LUT importieren …
        </button>
        <button type="button" className="btn btn-small" onClick={() => void useLibrary.getState().importSound()} title="Einen Sound (.wav, .mp3, .m4a) in deine Bibliothek kopieren">
          <Upload aria-hidden="true" /> Sound importieren …
        </button>
      </div>
      {error && (
        <p className="ws-warn fx-error" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-btn" aria-label="Meldung schließen" onClick={() => useLibrary.getState().clearError()}>
            <X aria-hidden="true" />
          </button>
        </p>
      )}
      {pending && (
        <div className="fx-confirm" role="group" aria-label="Aus Bibliothek entfernen">
          <p>
            „{pending.name}“ aus der Bibliothek entfernen? Dateien, die schon in Projekten liegen, bleiben dort.
          </p>
          <div className="fx-confirm-row">
            <button
              type="button"
              className="btn btn-small"
              autoFocus
              onClick={() => {
                setConfirm(null);
                if (pending.kind === 'lut' || pending.kind === 'usersound') void useLibrary.getState().remove(pending.entry.id);
              }}
            >
              Aus Bibliothek entfernen
            </button>
            <button type="button" className="btn btn-small" onClick={() => setConfirm(null)}>
              Abbrechen
            </button>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="bin-empty" role="status">Keine Effekte für „{query.trim()}“.</p>
      ) : (
        <ul className="fx-tree" role="tree" aria-label="Effekte" ref={tree} onKeyDown={onKeyDown}>
          {FOLDERS.map((f) => {
            const folderRow = rows.find((r) => r.kind === 'folder' && r.id === f.id);
            if (!folderRow) return null;
            const kids = rows.filter((r): r is Extract<Row, { kind: 'effect' }> => r.kind === 'effect' && r.effect.folder === f.id);
            const expanded = searching || open[f.id];
            const FolderIcon = expanded ? FolderOpen : Folder;
            const Chevron = expanded ? ChevronDown : ChevronRight;
            return (
              <li key={f.id} role="none">
                <div
                  role="treeitem"
                  aria-level={1}
                  aria-expanded={expanded}
                  aria-owns={expanded && kids.length > 0 ? `fx-group-${f.id}` : undefined}
                  aria-selected={false}
                  data-key={folderRow.key}
                  tabIndex={activeKey === folderRow.key ? 0 : -1}
                  className="fx-folder-row"
                  onFocus={(e) => e.target === e.currentTarget && setActive(folderRow.key)}
                  onClick={() => {
                    setActive(folderRow.key);
                    toggle(f.id);
                  }}
                >
                  <Chevron aria-hidden="true" />
                  <FolderIcon aria-hidden="true" />
                  <span>{f.label}</span>
                </div>
                {expanded && f.id === 'own' && kids.length === 0 && <p className="fx-none">Noch nichts importiert.</p>}
                {expanded && kids.length > 0 && (
                  <ul role="group" id={`fx-group-${f.id}`}>
                    {kids.map(({ effect: e, key }) => (
                      <li
                        key={key}
                        role="treeitem"
                        aria-label={e.name}
                        aria-level={2}
                        aria-selected={effectSel === e.id}
                        data-key={key}
                        data-testid="fx-item"
                        tabIndex={activeKey === key ? 0 : -1}
                        className={`fx-item${activeKey === key ? ' is-active' : ''}`}
                        title={`${e.hint}. Ziehen: in die Timeline. Doppelklick oder Eingabe: anwenden.`}
                        onFocus={(ev) => ev.target === ev.currentTarget && setActive(key)}
                        onClick={() => {
                          setActive(key);
                          useWerkstatt.getState().selectEffect(e.id);
                        }}
                        onDoubleClick={() => apply(e)}
                        {...mediaDragSource({ id: dragIdOf(e), name: e.name }, dragMode)}
                      >
                        <EffectIcon e={e} />
                        <span className="fx-name">{e.name}</span>
                        {(e.kind === 'lut' || e.kind === 'usersound') && (
                          <button
                            type="button"
                            className="icon-btn fx-remove"
                            data-no-drag
                            tabIndex={-1}
                            aria-label={`„${e.name}“ aus Bibliothek entfernen`}
                            title="Aus Bibliothek entfernen (Dateien in Projekten bleiben)"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setConfirm(e.id);
                            }}
                          >
                            <Trash aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="fx-help" aria-live="polite">
        {activeEffect ? `${activeEffect.effect.hint}. ` : ''}
        Ziehen: auf einen Schnitt oder Clip in der Timeline. Doppelklick oder Eingabe: auf die Auswahl anwenden (Übergang auch ⌘D).
      </p>
    </section>
  );
}
