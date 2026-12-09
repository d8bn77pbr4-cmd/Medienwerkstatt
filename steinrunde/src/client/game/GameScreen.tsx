import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SetPos, View } from '../../shared/game.ts';
import type { ClientMsg } from '../../shared/protocol.ts';
import { formatCode } from '../../shared/protocol.ts';
import { TileBack, tileLabel } from '../ui/Tile.tsx';
import { Modal } from '../ui/common.tsx';
import { getPrefs, getRackSlots, motionReduced, saveRackSlots } from '../store.ts';
import type { ConnStatus } from '../api.ts';
import { analyze, joinGuard } from './analysis.ts';
import {
  findSpot, insertBest, mergeLayoutRuns, moveSet, placeTile, reconcile, reflow, removeTile, rowsUsed, sameLayout, tileAt,
  toServer, type Cell, type Side, type TableLayout,
} from './layout.ts';
import { dropOnRack, reconcileRack, sortRack, type Slots } from './rack.ts';
import { newGeo } from './geometry.ts';
import { buzz, spawnFrom } from './motion.ts';
import { Board } from './Board.tsx';
import { Rack } from './Rack.tsx';
import { GameSheet, RoundResult, type Sheet } from './GameSheets.tsx';
import { Countdown, TimeBar } from './TurnClock.tsx';
import { useDrag, type DragApi, type DragSrc, type DropAt, type Mark } from './useDrag.ts';
import type { Zone } from './PosTile.tsx';

export interface Draft {
  n: number;
  table: number[][];
  pos: SetPos[];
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

interface Work {
  layout: TableLayout;
  /** Tiles in hand → rack slot. */
  slots: Slots;
}

interface TurnStart {
  n: number;
  round: number;
  work: Work;
}

/** Table that is shown: during someone else's turn their live draft, otherwise the server table. */
export function shownTable(view: View, draft: Draft | null): { table: number[][]; pos: SetPos[] } {
  const mine = view.turn?.playerId === view.you;
  if (!mine && draft && view.turn && draft.n === view.turn.n) return { table: draft.table, pos: draft.pos };
  return { table: view.table, pos: view.tablePos };
}

/** Tiles that just appeared fly in: into the own rack from the bag, onto the table from the seat of the player who laid them. */
export function prepareSpawns(prevTable: number[][], prevRack: number[], nextTable: number[][], nextRack: number[], authorId: string | null): void {
  const before = new Set([...prevTable.flat(), ...prevRack]);
  const fresh = nextRack.filter((id) => !before.has(id));
  if (fresh.length) spawnFrom(fresh, document.querySelector('[data-bag]')?.getBoundingClientRect(), fresh.length > 3 ? 40 : 0);
  if (!authorId) return;
  const played = nextTable.flat().filter((id) => !before.has(id));
  if (played.length) spawnFrom(played, document.querySelector(`[data-seat="${authorId}"]`)?.getBoundingClientRect(), 30);
}

/** Rack slots for the hand: current places first, then earlier places (e.g. tiles back from the table), then appended. */
function handSlots(hand: readonly number[], current: Slots, earlier: Slots | null): Slots {
  const saved = new Map(earlier ?? []);
  for (const [id, s] of current) saved.set(id, s);
  const order = [...hand.filter((id) => current.has(id)), ...hand.filter((id) => !current.has(id))];
  return reconcileRack(order, saved);
}

const sameSlots = (a: Slots, b: Slots) => a.size === b.size && [...a].every(([id, s]) => b.get(id) === s);
const without = (s: Slots, id: number): Slots => {
  const out = new Map(s);
  out.delete(id);
  return out;
};

export function GameScreen({ view, draft, status, clockOffset, errorSeq, send, toast, onLeave }: GameProps) {
  const me = view.players.find((p) => p.id === view.you) ?? view.players[0];
  const playing = view.phase === 'playing';
  const myTurn = playing && view.turn?.playerId === view.you;
  const turnN = view.turn?.n ?? -1;
  const rules = view.rules;
  const prefs = useMemo(getPrefs, []);
  const large = prefs.tileSize === 'large';
  const rootRef = useRef<HTMLDivElement>(null);
  const geo = useMemo(newGeo, []);
  const [cols, setCols] = useState(13);
  const [rackCols, setRackCols] = useState(10);
  const shown = shownTable(view, draft);

  const [work, setWork] = useState<Work>(() => ({
    layout: reconcile(null, shown.table, shown.pos, cols),
    slots: reconcileRack(view.rack, getRackSlots(view.code)),
  }));
  const workRef = useRef(work);
  workRef.current = work;
  const [history, setHistory] = useState<Work[]>([]);
  const [turnStart, setTurnStart] = useState<TurnStart | null>(null);
  const [sync, setSync] = useState({ sig: '', round: view.round });
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [locked, setLocked] = useState(false);
  const [drawnHi, setDrawnHi] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [confirmPenalty, setConfirmPenalty] = useState(false);

  /* ---------- follow the server (render-time sync, see ADR-004) ---------- */
  const sig = `${view.phase}|${view.round}|${turnN}|${myTurn}|${myTurn ? '' : JSON.stringify(shown)}|${view.rack.join(',')}|${cols}`;
  if (sig !== sync.sig) {
    const first = sync.sig === '';
    const newRound = !first && sync.round !== view.round;
    const continuing = myTurn && !!turnStart && turnStart.n === turnN && turnStart.round === view.round;
    if (continuing) {
      const layout = work.layout.cols !== cols ? reflow(work.layout, cols) : work.layout;
      const onTable = new Set(layout.sets.flatMap((s) => s.ids));
      setWork({ layout, slots: handSlots(view.rack.filter((id) => !onTable.has(id)), work.slots, null) });
      if (layout !== work.layout) setTurnStart({ ...turnStart, work: { ...turnStart.work, layout: reflow(turnStart.work.layout, cols) } });
    } else {
      const layout = reconcile(work.layout, shown.table, shown.pos, cols);
      const slots = newRound ? reconcileRack(view.rack, null) : handSlots(view.rack, work.slots, turnStart?.work.slots ?? null);
      const next = { layout, slots };
      setWork(next);
      setHistory([]);
      setSelected(null);
      setPending(false);
      setTurnStart(myTurn ? { n: turnN, round: view.round, work: next } : null);
    }
    setSync({ sig, round: view.round });
  }

  useEffect(() => setPending(false), [errorSeq]);
  useEffect(() => saveRackSlots(view.code, work.slots), [work.slots, view.code]);

  /* ---------- turn start: announce, show the drawn tile, short lock while it flies in ---------- */
  const turnRef = useRef({ drawn: null as number | null, startedAt: 0, offset: 0 });
  turnRef.current = { drawn: view.turn?.drawn ?? null, startedAt: view.turn?.startedAt ?? 0, offset: clockOffset };
  useEffect(() => {
    if (!myTurn) return;
    const { drawn, startedAt, offset } = turnRef.current;
    setDrawnHi(drawn);
    const timers: number[] = [window.setTimeout(() => setDrawnHi(null), 4500)];
    // announce only a turn that starts now (not when the page is reloaded in the middle of one)
    if (Date.now() + offset - startedAt < 3000) {
      buzz([12, 60, 12]);
      setBanner(drawn !== null ? `Du bist dran · gezogen: ${tileLabel(drawn)}` : 'Du bist dran · der Beutel ist leer');
      timers.push(window.setTimeout(() => setBanner(null), 2300));
      if (drawn !== null && !motionReduced()) {
        setLocked(true);
        timers.push(window.setTimeout(() => setLocked(false), 600));
      }
    }
    return () => {
      timers.forEach(clearTimeout);
      setLocked(false);
      setBanner(null);
    };
  }, [myTurn, turnN]);

  /* ---------- live preview for the other players ---------- */
  useEffect(() => {
    if (!myTurn) return;
    const t = setTimeout(() => {
      const { table, pos } = toServer(work.layout);
      send({ t: 'draft', n: turnN, table, pos });
    }, 80);
    return () => clearTimeout(t);
  }, [work.layout, myTurn, turnN, send]);

  /* ---------- analysis ---------- */
  const rackSet = useMemo(() => new Set(view.rack), [view.rack]);
  const analysis = useMemo(
    () => analyze(work.layout.sets, view.table, view.rack, { melded: me.melded, firstMeldMin: rules.firstMeldMin, allowWrap: rules.allowWrap }),
    [work.layout, view.table, view.rack, me.melded, rules.firstMeldMin, rules.allowWrap],
  );
  const placedSet = useMemo(() => new Set(analysis.placed), [analysis.placed]);
  const dirty = analysis.placed.length > 0 || analysis.tableChanged;
  const canEdit = myTurn && !pending && !locked;

  /* ---------- editing ---------- */
  const apply = (next: Work): boolean => {
    const cur = workRef.current;
    if (sameLayout(next.layout, cur.layout) && sameSlots(next.slots, cur.slots)) return false;
    if (myTurn) setHistory((h) => [...h.slice(-99), cur]);
    workRef.current = next;
    setWork(next);
    setDrawnHi(null);
    return true;
  };
  const settle = (layout: TableLayout) => mergeLayoutRuns(layout, rules.allowWrap, joinGuard(me.melded, rackSet)).layout;
  const zoneOf = (id: number): Zone => (workRef.current.slots.has(id) ? 'rack' : 'board');
  const canDrag = (id: number, from: Zone) => from === 'rack' || (canEdit && (me.melded || placedSet.has(id)));
  /** Before the first meld a tile may only join a set made of the player's own tiles. */
  const ownOnly = (layout: TableLayout, k: string) => me.melded || !!layout.sets.find((s) => s.k === k)?.ids.every((x) => rackSet.has(x));

  const simulate = (src: DragSrc, at: DropAt): { next: Work; mark: Mark } | null => {
    const w = workRef.current;
    if (src.kind === 'tile') {
      const { id, from } = src;
      if (at.zone === 'rack') {
        if (from === 'board' && !(canEdit && placedSet.has(id))) return null;
        const occupied = [...w.slots].some(([tid, s]) => s === at.slot && tid !== id);
        return {
          next: { layout: from === 'board' ? removeTile(w.layout, id) : w.layout, slots: dropOnRack(w.slots, id, at.slot, at.side) },
          mark: { zone: 'rack', r: Math.floor(at.slot / rackCols), c: at.slot % rackCols, len: 1, caret: occupied ? at.side : null },
        };
      }
      if (!canDrag(id, from) || !canEdit) return null;
      const base = from === 'board' ? removeTile(w.layout, id) : w.layout;
      const res = placeTile(base, id, { r: at.r, c: at.c }, at.side);
      if (!ownOnly(res.layout, res.k)) return null;
      const on = tileAt(w.layout, at);
      return {
        next: { layout: res.layout, slots: from === 'rack' ? without(w.slots, id) : w.slots },
        mark: { zone: 'board', r: at.r, c: at.c, len: 1, caret: on && on.set.ids[on.idx] !== id ? at.side : null },
      };
    }
    const set = w.layout.sets.find((s) => s.k === src.k);
    if (!set || !canEdit) return null;
    if (at.zone === 'rack') {
      if (!set.ids.every((id) => placedSet.has(id))) return null;
      let slots = w.slots;
      set.ids.forEach((id, i) => {
        slots = dropOnRack(slots, id, at.slot + i, 'before');
      });
      const c = at.slot % rackCols;
      return {
        next: { layout: { ...w.layout, sets: w.layout.sets.filter((s) => s !== set) }, slots },
        mark: { zone: 'rack', r: Math.floor(at.slot / rackCols), c, len: Math.min(set.ids.length, rackCols - c), caret: null },
      };
    }
    const c = Math.max(0, Math.min(cols - set.ids.length, at.c));
    return {
      next: { layout: moveSet(w.layout, src.k, { r: at.r, c }), slots: w.slots },
      mark: { zone: 'board', r: at.r, c, len: set.ids.length, caret: null },
    };
  };

  const commitSim = (sim: { next: Work } | null): boolean => {
    if (!sim) return false;
    const changedTable = sim.next.layout !== workRef.current.layout;
    const ok = apply(changedTable ? { ...sim.next, layout: settle(sim.next.layout) } : sim.next);
    setSelected(null);
    return ok;
  };

  const placeSelectedInSet = (k: string) => {
    const sel = selected;
    if (sel === null || !canEdit) return;
    const w = workRef.current;
    const set = w.layout.sets.find((s) => s.k === k);
    if (!set || set.ids.includes(sel)) return setSelected(null);
    if (!canDrag(sel, zoneOf(sel))) return;
    const base = zoneOf(sel) === 'board' ? removeTile(w.layout, sel) : w.layout;
    const layout = insertBest(base, k, sel, rules.allowWrap);
    if (!ownOnly(layout, k)) {
      toast('Vor deiner ersten Auslage darfst du nur eigene, neue Sätze bilden.');
      return;
    }
    apply({ layout: settle(layout), slots: without(w.slots, sel) });
    setSelected(null);
  };

  const placeSelectedNew = () => {
    const sel = selected;
    if (sel === null || !canEdit) return;
    const w = workRef.current;
    const from = zoneOf(sel);
    const base = from === 'board' ? removeTile(w.layout, sel) : w.layout;
    const spot = findSpot(base, 3, { r: rowsUsed(base), c: 0 });
    commitSim(simulate({ kind: 'tile', id: sel, from }, { zone: 'board', r: spot.r, c: spot.c, side: 'before' }));
  };

  const selectedToRack = () => {
    const sel = selected;
    if (sel === null) return;
    const used = [...workRef.current.slots.values()];
    const slot = used.length ? Math.max(...used) + 1 : 0;
    commitSim(simulate({ kind: 'tile', id: sel, from: zoneOf(sel) }, { zone: 'rack', slot, side: 'before' }));
  };

  const tap = (id: number, from: Zone) => {
    const sel = selected;
    if (sel === id) return setSelected(null);
    if (sel !== null) {
      if (from === 'board' && canEdit) {
        const set = workRef.current.layout.sets.find((s) => s.ids.includes(id));
        if (set && !set.ids.includes(sel)) return placeSelectedInSet(set.k);
      }
      if (from === 'rack') {
        const slot = workRef.current.slots.get(id)!;
        if (commitSim(simulate({ kind: 'tile', id: sel, from: zoneOf(sel) }, { zone: 'rack', slot, side: 'before' }))) return;
      }
    }
    if (from === 'board' && !canDrag(id, 'board')) {
      if (myTurn && !me.melded) toast('Vor deiner ersten Auslage darfst du liegende Steine nicht bewegen.');
      return setSelected(null);
    }
    setSelected(id);
  };

  const api: DragApi = {
    canDrag,
    liftSet: (id) => {
      if (!canEdit) return null;
      const s = workRef.current.layout.sets.find((x) => x.ids.includes(id));
      return s ? { k: s.k, ids: [...s.ids] } : null;
    },
    preview: (src, at) => simulate(src, at)?.mark ?? null,
    drop: (src, at) => {
      commitSim(simulate(src, at));
    },
    tap,
  };
  const onDown = useDrag(api, geo, rootRef);

  const keyRef = useRef<(e: React.KeyboardEvent<HTMLElement>, id: number, zone: Zone) => void>(() => {});
  keyRef.current = (e, id, zone) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tap(id, zone);
    } else if (e.key === 'Escape') {
      setSelected(null);
    } else if (zone === 'rack' && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const w = workRef.current;
      const s = w.slots.get(id)!;
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -rackCols, ArrowDown: rackCols }[e.key] ?? 0;
      const t = s + step;
      if (!step || t < 0) return;
      const slots = new Map(w.slots);
      const other = [...w.slots].find(([, v]) => v === t)?.[0];
      if (other !== undefined) slots.set(other, s);
      slots.set(id, t);
      apply({ layout: w.layout, slots });
    }
  };
  const onKey = useCallback((e: React.KeyboardEvent<HTMLElement>, id: number, zone: Zone) => keyRef.current(e, id, zone), []);

  const onCell = (cell: Cell, side: Side) => {
    if (selected === null || !canEdit) return;
    if (!commitSim(simulate({ kind: 'tile', id: selected, from: zoneOf(selected) }, { zone: 'board', ...cell, side }))) {
      if (!me.melded) toast('Vor deiner ersten Auslage darfst du nur eigene, neue Sätze bilden.');
    }
  };
  const onSlot = (slot: number, side: Side) => {
    if (selected === null) return;
    commitSim(simulate({ kind: 'tile', id: selected, from: zoneOf(selected) }, { zone: 'rack', slot, side }));
  };

  const undo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    workRef.current = prev;
    setWork(prev);
    setHistory((h) => h.slice(0, -1));
    setSelected(null);
  };

  const reset = () => {
    if (!turnStart) return;
    apply({ layout: turnStart.work.layout, slots: handSlots(view.rack, workRef.current.slots, turnStart.work.slots) });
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

  const finish = (acceptPenalty = false) => {
    if (!myTurn || pending || locked) return;
    setConfirmPenalty(false);
    if (!analysis.canCommit && !acceptPenalty) {
      if (rules.invalidPenalty > 0 && dirty) setConfirmPenalty(true);
      else toast(analysis.hint || 'Der Tisch ist noch nicht gültig.', 'error');
      return;
    }
    const { table, pos } = analysis.endsWithoutMove ? { table: view.table, pos: view.tablePos } : toServer(work.layout);
    transmit({ t: 'commit', n: turnN, table, pos, acceptPenalty });
  };

  const sortBy = (mode: 'value' | 'color') => apply({ layout: work.layout, slots: sortRack([...work.slots.keys()], mode, rackCols) });

  /* ---------- view ---------- */
  const myIdx = view.players.findIndex((p) => p.id === view.you);
  const others = [...view.players.slice(myIdx + 1), ...view.players.slice(0, Math.max(0, myIdx))];
  const current = view.players.find((p) => p.id === view.turn?.playerId);
  const lastEvent = view.events[view.events.length - 1];
  const deadline = playing ? view.turn?.deadline ?? null : null;
  const placing = selected !== null && canEdit;
  const selOnBoard = selected !== null && !work.slots.has(selected);

  const statusText = !playing
    ? lastEvent?.text ?? ''
    : myTurn
      ? pending
        ? 'Wird geprüft …'
        : locked
          ? 'Du ziehst einen Stein …'
          : analysis.canCommit
            ? analysis.placed.length
              ? `Bereit: ${analysis.placed.length} Stein${analysis.placed.length === 1 ? '' : 'e'} gelegt${!me.melded ? ` · ${analysis.meldPoints} Punkte` : ''}.`
              : view.turn?.drew === false
                ? 'Nichts zu legen? „Ich bin fertig“ – du passt (der Beutel ist leer).'
                : 'Nichts gelegt – „Ich bin fertig“ beendet deinen Zug.'
            : prefs.showHints ? analysis.hint : 'Du bist am Zug.'
      : `${current?.name ?? 'Jemand'} ist am Zug${draft && draft.n === turnN ? ' und legt gerade …' : '.'}`;

  return (
    <div
      className={`game${myTurn ? ' my-turn' : ''}${locked ? ' locked' : ''}`}
      ref={rootRef}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('[data-tid]')) e.preventDefault();
      }}
    >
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

      <div className="seats" role="list" aria-label="Mitspieler">
        {others.map((p) => {
          const active = view.turn?.playerId === p.id;
          return (
            <div key={p.id} role="listitem" data-seat={p.id} className={`seat${active ? ' active' : ''}${p.connected ? '' : ' offline'}`}>
              <span className="avatar" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span>
              <span className="seat-info">
                <span className="seat-name">{p.name}{p.id === view.hostId ? ' ★' : ''}</span>
                <span className="seat-meta">
                  <TileBack count={p.count} />
                  <b>{p.count}</b>
                  {p.melded && <span className="badge" title="Erste Auslage gemacht">✓</span>}
                  {!p.connected && <span className="badge off">offline</span>}
                </span>
              </span>
              {active && deadline !== null && rules.turnSeconds > 0 && <TimeBar deadline={deadline} total={rules.turnSeconds} offset={clockOffset} />}
            </div>
          );
        })}
      </div>

      <main className="table-area">
        <Board
          layout={work.layout}
          geo={geo}
          ideal={large ? 52 : 44}
          onCols={setCols}
          checks={analysis.checks}
          showState={myTurn || !!(draft && draft.n === turnN)}
          fresh={placedSet}
          selected={selected}
          movable={(id) => canDrag(id, 'board')}
          placing={placing}
          onDown={onDown}
          onKey={onKey}
          onCell={onCell}
          onFrame={placeSelectedInSet}
          empty={myTurn ? 'Ziehe Steine hierher, um einen Satz zu legen.' : 'Der Tisch ist noch leer.'}
        />
        {placing && (
          <div className="place-tools">
            <button className="chip" onClick={placeSelectedNew}>+ Neuer Satz</button>
            {selOnBoard && placedSet.has(selected!) && <button className="chip" onClick={selectedToRack}>Zurück auf die Bank</button>}
          </div>
        )}
      </main>

      <div className={`status-line${myTurn && !analysis.canCommit && dirty ? ' warn' : ''}`} aria-live="polite">{statusText}</div>

      <section className="rack-wrap" aria-label="Deine Bank">
        <Rack
          slots={work.slots}
          geo={geo}
          ideal={large ? 60 : 52}
          onCols={setRackCols}
          selected={selected}
          drawn={drawnHi}
          onDown={onDown}
          onKey={onKey}
          onSlot={onSlot}
        />
        <div className="rack-tools">
          <button className="chip" onClick={() => sortBy('value')} aria-label="Nach Zahlen sortieren" title="Nach Zahlen sortieren">777</button>
          <button className="chip" onClick={() => sortBy('color')} aria-label="Nach Farben sortieren" title="Nach Farben sortieren">789</button>
        </div>
      </section>

      <footer className="action-bar">
        {myTurn && deadline !== null && rules.turnSeconds > 0 && <TimeBar deadline={deadline} total={rules.turnSeconds} offset={clockOffset} />}
        {rules.allowUndo && (
          <button className="btn ghost" onClick={undo} disabled={!myTurn || !history.length || pending} aria-label="Rückgängig">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4 12l5 5M4 12h10a6 6 0 010 12h-2" /></svg>
            <span>Zurück</span>
          </button>
        )}
        <button className="btn ghost" onClick={reset} disabled={!myTurn || !dirty || pending} aria-label="Tisch zurücksetzen">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v6h6M20 20v-6h-6M5 15a8 8 0 0013.5 3M19 9A8 8 0 005.5 6" /></svg>
          <span>Neu</span>
        </button>
        <button
          className={`btn finish${analysis.canCommit && myTurn ? ' ready' : ''}`}
          onClick={() => finish()}
          disabled={!myTurn || pending || locked}
        >
          {pending ? <span className="btn-spinner" aria-hidden="true" /> : null}
          <span className="finish-label">
            ICH BIN FERTIG
            {myTurn && analysis.endsWithoutMove && <small>{view.turn?.drew === false ? 'passen' : 'ohne zu legen'}</small>}
          </span>
          {myTurn && deadline !== null && <Countdown deadline={deadline} offset={clockOffset} />}
        </button>
      </footer>

      {banner && <div className="turn-banner" role="status">{banner}</div>}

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

      {sheet && <GameSheet view={view} sheet={sheet} setSheet={setSheet} send={send} toast={toast} onLeave={onLeave} />}
      {view.phase === 'ended' && view.result && <RoundResult view={view} send={send} onLeave={onLeave} />}
    </div>
  );
}
