import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { View } from '../../shared/game.ts';
import type { ClientMsg } from '../../shared/protocol.ts';
import { formatCode } from '../../shared/protocol.ts';
import { describeRules } from '../../shared/settings.ts';
import { Tile, TileBack } from '../ui/Tile.tsx';
import { Modal } from '../ui/common.tsx';
import { getRackOrder, saveRackOrder, getPrefs } from '../store.ts';
import type { ConnStatus } from '../api.ts';
import { flipHints, markLayoutStale, useFlip } from './flip.ts';
import { useDrag } from './useDrag.ts';
import {
  analyze, autoIndex, fromServer, moveTile, sortRack, tableIds, type Target, type Work,
} from './workState.ts';

export interface Draft {
  n: number;
  table: number[][];
  by: string;
}

export interface GameProps {
  view: View;
  draft: Draft | null;
  status: ConnStatus;
  clockOffset: number;
  errorSeq: number;
  send(msg: ClientMsg): boolean;
  toast(text: string, kind?: 'info' | 'error' | 'good'): void;
  onLeave(): void;
}

/** Table that is currently shown: during someone else's turn their live draft, otherwise the server table. */
export function shownTable(view: View, draft: Draft | null): number[][] {
  const mine = view.turn?.playerId === view.you;
  if (!mine && draft && view.turn && draft.n === view.turn.n) return draft.table;
  return view.table;
}

/** Sets spawn points for tiles that just appeared, so they fly in from the bag or the player's seat. */
export function prepareSpawns(prevShown: number[][], prevRack: number[], nextShown: number[][], nextRack: number[], authorId: string | null): void {
  const before = new Set([...prevShown.flat(), ...prevRack]);
  const bag = document.querySelector('[data-bag]')?.getBoundingClientRect();
  if (bag) for (const id of nextRack) if (!before.has(id)) flipHints.spawn.set(id, bag);
  const seat = authorId ? document.querySelector(`[data-seat="${authorId}"]`)?.getBoundingClientRect() : undefined;
  if (seat) for (const id of nextShown.flat()) if (!before.has(id)) flipHints.spawn.set(id, seat);
}

function useNow(active: boolean, ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}

const SEAT_POS: Record<number, string[]> = { 1: ['top'], 2: ['left', 'right'], 3: ['left', 'top', 'right'] };

export function GameScreen({ view, draft, status, clockOffset, errorSeq, send, toast, onLeave }: GameProps) {
  const me = view.players.find((p) => p.id === view.you) ?? view.players[0];
  const playing = view.phase === 'playing';
  const myTurn = playing && view.turn?.playerId === view.you;
  const turnN = view.turn?.n ?? -1;
  const rules = view.rules;
  const isHost = view.hostId === view.you;
  const base = shownTable(view, draft);

  const rackPref = useRef<number[]>(getRackOrder(view.code));
  const [work, setWork] = useState<Work>(() => fromServer(base, view.rack, rackPref.current));
  const [history, setHistory] = useState<Work[]>([]);
  const turnStart = useRef<{ n: number; work: Work } | null>(null);
  const [syncSig, setSyncSig] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [sheet, setSheet] = useState<null | 'menu' | 'players' | 'rules' | 'log'>(null);
  const [confirmPenalty, setConfirmPenalty] = useState(false);
  const [banner, setBanner] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  /* ---------- keep the local turn in sync with the server ---------- */
  const sig = `${view.phase}|${turnN}|${myTurn}|${myTurn ? '' : JSON.stringify(base)}|${view.rack.join(',')}`;
  if (sig !== syncSig) {
    setSyncSig(sig);
    if (myTurn && turnStart.current?.n === turnN) {
      const known = new Set([...work.rack, ...work.table.flatMap((s) => s.ids)]);
      const extra = view.rack.filter((id) => !known.has(id));
      if (extra.length) {
        setWork({ table: work.table, rack: [...work.rack, ...extra] });
        turnStart.current = { n: turnN, work: { ...turnStart.current.work, rack: [...turnStart.current.work.rack, ...extra] } };
      }
    } else {
      const fresh = fromServer(base, view.rack, rackPref.current);
      setWork(fresh);
      setHistory([]);
      setSelected(null);
      setPending(false);
      turnStart.current = myTurn ? { n: turnN, work: fresh } : null;
    }
  }

  useEffect(() => setPending(false), [errorSeq]);

  // "Du bist dran" banner when the turn comes to me
  const wasMyTurn = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current) {
      setBanner(true);
      navigator.vibrate?.([12, 60, 12]);
      const t = setTimeout(() => setBanner(false), 1700);
      wasMyTurn.current = myTurn;
      return () => clearTimeout(t);
    }
    wasMyTurn.current = myTurn;
  }, [myTurn]);

  useFlip(rootRef);
  useEffect(() => {
    const f = () => markLayoutStale();
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);

  /* ---------- live preview for the other players ---------- */
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDraftSent = useRef(0);
  useEffect(() => {
    if (!myTurn) return;
    const sendDraft = () => {
      lastDraftSent.current = Date.now();
      send({ t: 'draft', n: turnN, table: tableIds(work) });
    };
    if (draftTimer.current) clearTimeout(draftTimer.current);
    const wait = Math.max(0, 120 - (Date.now() - lastDraftSent.current));
    draftTimer.current = setTimeout(sendDraft, wait);
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    };
  }, [work.table, myTurn, turnN, send]);

  /* ---------- analysis ---------- */
  const analysis = useMemo(
    () => analyze(work, view.table, view.rack, {
      melded: me.melded, firstMeldMin: rules.firstMeldMin, allowWrap: rules.allowWrap, drew: view.turn?.drew ?? false,
    }),
    [work, view.table, view.rack, me.melded, rules.firstMeldMin, rules.allowWrap, view.turn?.drew],
  );
  const placedSet = useMemo(() => new Set(analysis.placed), [analysis.placed]);
  const dirty = analysis.placed.length > 0 || analysis.tableChanged;

  /* ---------- state changes ---------- */
  const updateWork = useCallback((next: Work, record: boolean) => {
    if (record) setHistory((h) => [...h.slice(-99), work]);
    setWork(next);
    if (next.rack !== work.rack) {
      rackPref.current = next.rack;
      saveRackOrder(view.code, next.rack);
    }
  }, [work, view.code]);

  const canEditTable = myTurn && !pending;

  const canDrag = (id: number) => {
    if (work.rack.includes(id)) return true;
    return canEditTable && (me.melded || placedSet.has(id));
  };

  const accepts = (id: number, t: Target) => {
    const fromRack = work.rack.includes(id);
    if (t.zone === 'rack') return fromRack || (canEditTable && placedSet.has(id));
    if (!canEditTable) return false;
    if (t.zone === 'new') return true;
    const set = work.table.find((s) => s.k === t.key);
    if (!set) return false;
    if (!me.melded && set.ids.some((x) => x !== id && !placedSet.has(x))) return false;
    return true;
  };

  const place = (id: number, t: Target) => {
    if (!accepts(id, t)) return false;
    updateWork(moveTile(work, id, t), myTurn);
    return true;
  };

  const onPointerDown = useDrag({
    canDrag,
    accepts,
    onStart: (id) => {
      setDragId(id);
      setSelected(null);
    },
    onDrop: (id, target, rect) => {
      setDragId(null);
      flipHints.from.set(id, rect);
      if (target) place(id, target);
    },
    onTap: (id) => tapTile(id),
  });

  const tapTile = (id: number) => {
    if (selected === id) return setSelected(null);
    const onTable = !work.rack.includes(id);
    // a tile is selected and the player taps a set: the set's click handler places it there
    if (selected !== null && onTable && myTurn) return;
    if (!myTurn) {
      if (!onTable) toast('Warte, bis du am Zug bist. Deine Steine kannst du jederzeit sortieren (ziehen).');
      return;
    }
    if (onTable && !canDrag(id)) {
      toast('Vor deiner ersten Auslage darfst du liegende Steine nicht bewegen.');
      return;
    }
    setSelected(id);
  };

  const placeSelectedInSet = (key: string) => {
    if (selected === null) return;
    const set = work.table.find((s) => s.k === key);
    if (!set) return;
    const ids = set.ids.filter((x) => x !== selected);
    const index = autoIndex(ids, selected, rules.allowWrap);
    if (!place(selected, { zone: 'set', key, index })) {
      toast('Vor deiner ersten Auslage darfst du nur eigene, neue Sätze bilden.');
      return;
    }
    setSelected(null);
  };

  const placeSelectedNew = () => {
    if (selected === null) return;
    if (place(selected, { zone: 'new' })) setSelected(null);
  };

  const selectedToRack = () => {
    if (selected === null) return;
    if (place(selected, { zone: 'rack', index: work.rack.length })) setSelected(null);
  };

  const onTileKey = (e: React.KeyboardEvent<HTMLElement>, id: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tapTile(id);
    } else if (e.key === 'Escape') setSelected(null);
  };

  const undo = () => {
    if (!history.length) return;
    setWork(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
    setSelected(null);
  };

  const reset = () => {
    if (!turnStart.current) return;
    setWork(turnStart.current.work);
    setHistory([]);
    setSelected(null);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && rules.allowUndo) {
        e.preventDefault();
        undo();
      }
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const transmit = (msg: ClientMsg) => {
    if (!send(msg)) {
      toast('Keine Verbindung – einen Moment, ich verbinde neu …', 'error');
      return false;
    }
    setPending(true);
    return true;
  };

  const drawOrPass = () => {
    if (!myTurn || pending) return;
    if (dirty && turnStart.current) reset();
    transmit({ t: 'draw', n: turnN });
  };

  const finish = (acceptPenalty = false) => {
    if (!myTurn || pending) return;
    setConfirmPenalty(false);
    if (!analysis.canCommit && !acceptPenalty) {
      if (rules.invalidPenalty > 0 && dirty) setConfirmPenalty(true);
      else toast(analysis.hint || 'Der Tisch ist noch nicht gültig.', 'error');
      return;
    }
    transmit({ t: 'commit', n: turnN, table: tableIds(work), acceptPenalty });
  };

  const sortBy = (mode: 'value' | 'color') => updateWork({ table: work.table, rack: sortRack(work.rack, mode) }, myTurn);

  /* ---------- timer ---------- */
  const deadline = view.turn?.deadline ?? null;
  const now = useNow(deadline !== null);
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - (now + clockOffset)) / 1000)) : null;
  const total = rules.turnSeconds;

  /* ---------- seats ---------- */
  const myIdx = view.players.findIndex((p) => p.id === view.you);
  const others = [...view.players.slice(myIdx + 1), ...view.players.slice(0, Math.max(0, myIdx))];
  const positions = SEAT_POS[others.length] ?? [];
  const current = view.players.find((p) => p.id === view.turn?.playerId);
  const lastEvent = view.events[view.events.length - 1];
  const prefs = getPrefs();

  const statusText = !playing
    ? lastEvent?.text ?? ''
    : myTurn
      ? pending
        ? 'Wird geprüft …'
        : analysis.canCommit
          ? analysis.placed.length
            ? `Bereit: ${analysis.placed.length} Stein${analysis.placed.length === 1 ? '' : 'e'} gelegt${!me.melded ? ` · ${analysis.meldPoints} Punkte` : ''}.`
            : 'Zug beenden?'
          : prefs.showHints ? analysis.hint : 'Du bist am Zug.'
      : `${current?.name ?? 'Jemand'} ist am Zug${draft && draft.n === turnN ? ' und legt gerade …' : '.'}`;

  const setClass = (k: string) => {
    const c = analysis.checks.get(k);
    if (!c) return '';
    const set = work.table.find((s) => s.k === k);
    if (!c.ok) return set && (myTurn || draft) ? 'invalid' : '';
    return set && set.ids.some((id) => placedSet.has(id)) ? 'valid-new' : '';
  };

  return (
    <div className={`game${myTurn ? ' my-turn' : ''}${dragId !== null ? ' dragging' : ''}`} ref={rootRef}>
      <header className="game-bar">
        <button className="icon-btn" onClick={() => setSheet('menu')} aria-label="Menü">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
        <div className="bar-title">
          <span className="bar-code">Raum {formatCode(view.code)}</span>
          <span className="bar-sub">Runde {view.round}{me.melded ? '' : rules.firstMeldMin ? ` · Auslage ab ${rules.firstMeldMin}` : ''}</span>
        </div>
        {status !== 'online' && <span className="conn-badge" role="status">Verbinde …</span>}
        <div className="bag" data-bag aria-label={`${view.poolCount} Steine im Beutel`}>
          <svg viewBox="0 0 40 44" aria-hidden="true">
            <path className="bag-body" d="M8 16 C2 26 4 40 20 41 C36 40 38 26 32 16 Z" />
            <path className="bag-neck" d="M12 10 C16 13 24 13 28 10 L30 16 C24 18 16 18 10 16 Z" />
            <path className="bag-string" d="M10 15 C16 19 24 19 30 15" />
          </svg>
          <span className="bag-count">{view.poolCount}</span>
        </div>
      </header>

      <div className={`table-wrap seats-${others.length}`}>
        <div className="seats">
        {others.map((p, i) => {
          const active = view.turn?.playerId === p.id;
          return (
            <div
              key={p.id}
              data-seat={p.id}
              className={`seat seat-${positions[i] ?? 'top'}${active ? ' active' : ''}${p.connected ? '' : ' offline'}`}
            >
              <div className="avatar" aria-hidden="true">
                {active && remaining !== null && total > 0 && (
                  <svg className="timer-ring" viewBox="0 0 40 40">
                    <circle cx="20" cy="20" r="18" style={{ strokeDashoffset: `${113 * (1 - remaining / total)}` }} />
                  </svg>
                )}
                {p.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="seat-info">
                <span className="seat-name">{p.name}{p.id === view.hostId ? ' ★' : ''}</span>
                <span className="seat-meta">
                  <TileBack count={p.count} />
                  <b>{p.count}</b>
                  {p.melded && <span className="badge" title="Erste Auslage gemacht">✓</span>}
                  {!p.connected && <span className="badge off">offline</span>}
                </span>
              </div>
            </div>
          );
        })}
        </div>

        <div className="table-surface">
          <div
            className={`table-sets${selected !== null ? ' placing' : ''}`}
            data-drop="new"
            onScroll={markLayoutStale}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-tid], .set')) return;
              placeSelectedNew();
            }}
          >
            {work.table.length === 0 && (
              <p className="table-empty">{myTurn ? 'Ziehe Steine hierher, um einen Satz zu legen.' : 'Der Tisch ist noch leer.'}</p>
            )}
            {work.table.map((s) => (
              <div
                key={s.k}
                className={`set ${setClass(s.k)}`}
                data-drop="set"
                data-key={s.k}
                role={selected !== null ? 'button' : undefined}
                tabIndex={selected !== null ? 0 : undefined}
                aria-label={selected !== null ? 'Ausgewählten Stein hier anlegen' : undefined}
                onClick={(e) => {
                  if (selected === null || (e.target as HTMLElement).closest(`[data-tid="${selected}"]`)) return;
                  placeSelectedInSet(s.k);
                }}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    placeSelectedInSet(s.k);
                  }
                }}
              >
                {s.ids.map((id) => (
                  <Tile
                    key={id}
                    id={id}
                    track
                    lifted={dragId === id}
                    selected={selected === id}
                    fresh={placedSet.has(id)}
                    draggable={canDrag(id)}
                    onPointerDown={onPointerDown}
                    onKey={onTileKey}
                  />
                ))}
              </div>
            ))}
            {myTurn && selected !== null && (
              <button className="new-set-btn" onClick={placeSelectedNew}>+ Neuer Satz</button>
            )}
          </div>
        </div>
      </div>

      <div className={`status-line${myTurn && !analysis.canCommit && dirty ? ' warn' : ''}`} aria-live="polite">{statusText}</div>

      <div className="rack-wrap">
        <div
          className="rack"
          data-drop="rack"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('[data-tid]')) return;
            selectedToRack();
          }}
        >
          {work.rack.map((id) => (
            <Tile
              key={id}
              id={id}
              track
              lifted={dragId === id}
              selected={selected === id}
              draggable
              onPointerDown={onPointerDown}
              onKey={onTileKey}
            />
          ))}
        </div>
        <div className="rack-tools">
          <button className="chip" onClick={() => sortBy('value')} aria-label="Nach Zahlen sortieren">777</button>
          <button className="chip" onClick={() => sortBy('color')} aria-label="Nach Farben sortieren">789</button>
        </div>
      </div>

      <footer className="action-bar">
        {rules.allowUndo && (
          <button className="btn ghost" onClick={undo} disabled={!myTurn || !history.length || pending} aria-label="Rückgängig">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4 12l5 5M4 12h10a6 6 0 010 12h-2" /></svg>
            <span>Zurück</span>
          </button>
        )}
        <button className="btn ghost" onClick={reset} disabled={!myTurn || !dirty || pending}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v6h6M20 20v-6h-6M5 15a8 8 0 0013.5 3M19 9A8 8 0 005.5 6" /></svg>
          <span>Neu</span>
        </button>
        <button className="btn secondary" onClick={drawOrPass} disabled={!myTurn || pending || (view.turn?.drew ?? false)}>
          {view.poolCount > 0 ? (dirty ? 'Zurücknehmen & ziehen' : 'Stein ziehen') : 'Passen'}
        </button>
        <button
          className={`btn finish${analysis.canCommit ? ' ready' : ''}`}
          onClick={() => finish()}
          disabled={!myTurn || pending}
        >
          {pending ? <span className="btn-spinner" aria-hidden="true" /> : null}
          ICH BIN FERTIG
          {remaining !== null && myTurn && <span className={`time${remaining <= 10 ? ' low' : ''}`}>{remaining}s</span>}
        </button>
      </footer>

      {banner && <div className="turn-banner" role="status">Du bist dran!</div>}

      {confirmPenalty && (
        <Modal label="Ungültiger Zug" onClose={() => setConfirmPenalty(false)}>
          <h2>Tisch ist ungültig</h2>
          <p>{analysis.hint}</p>
          <p>Wenn du trotzdem abgibst, wird der Tisch zurückgesetzt und du ziehst {rules.invalidPenalty} Strafsteine.</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setConfirmPenalty(false)}>Weiter legen</button>
            <button className="btn danger" onClick={() => finish(true)}>Abgeben</button>
          </div>
        </Modal>
      )}

      {sheet && (
        <Modal label="Menü" onClose={() => setSheet(null)}>
          {sheet === 'menu' && (
            <div className="sheet-menu">
              <h2>Spiel</h2>
              <button className="menu-item" onClick={() => setSheet('players')}>Spieler & Punkte</button>
              <button className="menu-item" onClick={() => setSheet('rules')}>Regeln dieser Partie</button>
              <button className="menu-item" onClick={() => setSheet('log')}>Verlauf</button>
              <button className="menu-item" onClick={() => {
                navigator.clipboard?.writeText(`${location.origin}/r/${view.code}`).then(() => toast('Link kopiert.', 'good'), () => toast(`${location.origin}/r/${view.code}`));
              }}>Raum-Link kopieren</button>
              <button className="menu-item danger" onClick={onLeave}>Raum verlassen</button>
              <button className="btn primary block" onClick={() => setSheet(null)}>Zurück zum Spiel</button>
            </div>
          )}
          {sheet === 'players' && (
            <div>
              <h2>Spieler & Punkte</h2>
              <ul className="score-list">
                {view.players.map((p) => (
                  <li key={p.id} className={view.turn?.playerId === p.id ? 'active' : ''}>
                    <span className={`dot${p.connected ? ' on' : ''}`} aria-label={p.connected ? 'verbunden' : 'offline'} />
                    <span className="grow">{p.name}{p.id === view.you ? ' (du)' : ''}{p.id === view.hostId ? ' ★' : ''}</span>
                    <span>{p.count} Steine</span>
                    <b>{p.total > 0 ? '+' : ''}{p.total}</b>
                    {isHost && p.id !== view.you && (
                      <span className="row-actions">
                        {playing && view.turn?.playerId === p.id && !p.connected && (
                          <button className="chip" onClick={() => send({ t: 'skip', n: turnN })}>Überspringen</button>
                        )}
                        <button className="chip danger" onClick={() => {
                          if (confirm(`${p.name} aus dem Raum entfernen? Die Steine gehen zurück in den Beutel.`)) send({ t: 'kick', id: p.id });
                        }}>Entfernen</button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <button className="btn ghost block" onClick={() => setSheet('menu')}>Zurück</button>
            </div>
          )}
          {sheet === 'rules' && (
            <div>
              <h2>Regeln dieser Partie</h2>
              <ul className="rule-list">{describeRules(rules).map((l) => <li key={l}>{l}</li>)}</ul>
              {rules.note && <p className="note">„{rules.note}“</p>}
              <button className="btn ghost block" onClick={() => setSheet('menu')}>Zurück</button>
            </div>
          )}
          {sheet === 'log' && (
            <div>
              <h2>Verlauf</h2>
              <ol className="log">{[...view.events].reverse().map((e) => <li key={e.seq}>{e.text}</li>)}</ol>
              <button className="btn ghost block" onClick={() => setSheet('menu')}>Zurück</button>
            </div>
          )}
        </Modal>
      )}

      {view.phase === 'ended' && view.result && (
        <Modal label="Rundenende">
          <div className="result">
            <h2>{view.result.reason === 'abandoned' ? 'Runde abgebrochen' : `${view.result.rows.find((r) => r.id === view.result!.winnerId)?.name ?? ''} gewinnt!`}</h2>
            <p className="result-sub">{lastEvent?.text}</p>
            <table className="result-table">
              <thead>
                <tr><th>Spieler</th><th>Reststeine</th><th>Runde</th><th>Gesamt</th></tr>
              </thead>
              <tbody>
                {[...view.result.rows].sort((a, b) => b.score - a.score).map((r) => (
                  <tr key={r.id} className={r.id === view.result!.winnerId ? 'winner' : ''}>
                    <td>{r.name}</td>
                    <td className="rest">
                      {r.rack.length ? r.rack.slice(0, 12).map((id) => <Tile key={id} id={id} small />) : '–'}
                      {r.rack.length > 12 ? <span> +{r.rack.length - 12}</span> : null}
                    </td>
                    <td>{r.score > 0 ? '+' : ''}{r.score}</td>
                    <td><b>{r.total > 0 ? '+' : ''}{r.total}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="modal-actions">
              <button className="btn ghost" onClick={onLeave}>Raum verlassen</button>
              {isHost
                ? <button className="btn primary" onClick={() => send({ t: 'start' })} disabled={view.players.length < 2}>Nächste Runde</button>
                : <span className="wait">Der Host startet die nächste Runde.</span>}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
