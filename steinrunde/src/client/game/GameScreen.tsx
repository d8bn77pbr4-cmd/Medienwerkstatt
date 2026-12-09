import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SetPos, View } from '../../shared/game.ts';
import type { ClientMsg } from '../../shared/protocol.ts';
import { formatCode } from '../../shared/protocol.ts';
import { checkSet } from '../../shared/rules.ts';
import { isJoker } from '../../shared/tiles.ts';
import { TileBack, tileLabel } from '../ui/Tile.tsx';
import { Modal } from '../ui/common.tsx';
import { getPrefs, getRackSlots, getWork, motionReduced, saveRackSlots, saveWork } from '../store.ts';
import type { ConnStatus } from '../api.ts';
import { analyze, joinGuard } from './analysis.ts';
import {
  addSet, dropTiles, mergeLayoutRuns, moveSet, newKey, positions, reconcile, reflow, removeTiles, sameLayout, splitSet,
  toServer, type Cell, type Side, type TableLayout,
} from './layout.ts';
import { dropOnRack, reconcileRack, slotsFromRecord, slotsToRecord, sortRack, type Slots } from './rack.ts';
import { newGeo } from './geometry.ts';
import { buzz, spawnFrom } from './motion.ts';
import { Board } from './Board.tsx';
import { Rack } from './Rack.tsx';
import { GameSheet, RoundResult, type Sheet } from './GameSheets.tsx';
import { Countdown, TimeBar } from './TurnClock.tsx';
import { useDrag, type DragApi, type DragSrc, type DropAt, type Mark } from './useDrag.ts';
import type { ZoomOpts } from './zoom.ts';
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
  /** Leaves the room; `ask` = false when the player already confirmed. */
  onLeave(ask?: boolean): void;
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
const withoutAll = (s: Slots, ids: readonly number[]): Slots => {
  if (!ids.some((id) => s.has(id))) return s;
  const out = new Map(s);
  for (const id of ids) out.delete(id);
  return out;
};

/** The turn saved before a reload, if it belongs to this very turn and holds exactly the same tiles (ADR-009). */
function restoredWork(code: string, n: number, round: number, table: readonly (readonly number[])[], rack: readonly number[], cols: number): Work | null {
  const s = getWork(code);
  if (!s || s.n !== n || s.round !== round || !Array.isArray(s.sets)) return null;
  const slots = slotsFromRecord(s.slots);
  if (!slots) return null;
  const key = (ids: number[]) => ids.sort((a, b) => a - b).join(',');
  const rackSet = new Set(rack);
  if ([...slots.keys()].some((id) => !rackSet.has(id))) return null;
  if (key([...table.flat(), ...rack]) !== key([...s.sets.flatMap((x) => x.ids), ...slots.keys()])) return null;
  const layout = reflow({ cols: s.cols, sets: s.sets.map((x) => ({ k: newKey(x.ids[0]), r: x.r, c: x.c, ids: [...x.ids] })) }, cols);
  return { layout, slots };
}

/* ---------- layout kind (ADR-007) ---------- */

export type Kind = 'desk' | 'phone' | 'phone-land';
const kindOf = (): Kind => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w >= 900 && h >= 600) return 'desk';
  return w > h ? 'phone-land' : 'phone';
};
function useKind(): Kind {
  const [kind, setKind] = useState(kindOf);
  useEffect(() => {
    const on = () => setKind(kindOf());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return kind;
}

/** Tile sizes per layout: the table zooms between min and max (ADR-006), the rack uses its own size. */
function sizes(kind: Kind, large: boolean): { zoom: ZoomOpts; rack: number } {
  const f = large ? 1.15 : 1;
  if (kind === 'desk') {
    const rack = Math.min(58, Math.max(36, window.innerHeight * 0.065));
    return { zoom: { minTw: 24 * f, maxTw: 64 * f }, rack: rack * (large ? 1.1 : 1) };
  }
  if (kind === 'phone-land') return { zoom: { minTw: 24 * f, maxTw: 50 * f }, rack: large ? 38 : 34 };
  return { zoom: { minTw: 26 * f, maxTw: 46 * f }, rack: large ? 46 : 40 };
}

/** Where the opponents sit around the table (clockwise after the player, who sits at the bottom). */
const seatPos = (i: number, n: number): string => (n === 1 ? 'top' : n === 2 ? (i === 0 ? 'left' : 'right') : ['left', 'top', 'right'][i] ?? 'top');

const NOT_YET = 'Vor deiner ersten Auslage darfst du nur eigene, neue Sätze bilden.';

export function GameScreen({ view, draft, status, clockOffset, errorSeq, send, toast, onLeave }: GameProps) {
  const me = view.players.find((p) => p.id === view.you) ?? view.players[0];
  const playing = view.phase === 'playing';
  const myTurn = playing && view.turn?.playerId === view.you;
  const turnN = view.turn?.n ?? -1;
  const rules = view.rules;
  const prefs = useMemo(getPrefs, []);
  const large = prefs.tileSize === 'large';
  const kind = useKind();
  const size = useMemo(() => sizes(kind, large), [kind, large]);
  const rootRef = useRef<HTMLDivElement>(null);
  const geo = useMemo(newGeo, []);
  const [grid, setGrid] = useState({ cap: 0, wrap: 13 });
  const gridRef = useRef(grid);
  gridRef.current = grid;
  /** Hard column limit of the table model: what fits at the smallest zoom (ADR-006). */
  const cols = grid.cap || 30;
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
  const [selected, setSelected] = useState<number[]>([]);
  const [freed, setFreed] = useState<number[]>([]);
  const [pending, setPending] = useState(false);
  const [locked, setLocked] = useState(false);
  const [drawnHi, setDrawnHi] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [confirmPenalty, setConfirmPenalty] = useState(false);
  const [askLeave, setAskLeave] = useState(false);

  /* ---------- follow the server (render-time sync, see ADR-004) ---------- */
  const sig = `${view.phase}|${view.round}|${turnN}|${myTurn}|${myTurn ? '' : JSON.stringify(shown)}|${view.rack.join(',')}|${cols}`;
  if (sig !== sync.sig) {
    const first = sync.sig === '';
    const newRound = !first && sync.round !== view.round;
    const continuing = myTurn && !!turnStart && turnStart.n === turnN && turnStart.round === view.round;
    if (continuing) {
      const layout = reflow(work.layout, cols);
      const onTable = new Set(layout.sets.flatMap((s) => s.ids));
      setWork({ layout, slots: handSlots(view.rack.filter((id) => !onTable.has(id)), work.slots, null) });
      if (layout !== work.layout) setTurnStart({ ...turnStart, work: { ...turnStart.work, layout: reflow(turnStart.work.layout, cols) } });
    } else {
      const layout = reconcile(work.layout, shown.table, shown.pos, cols, grid.wrap);
      const slots = newRound ? reconcileRack(view.rack, null) : handSlots(view.rack, work.slots, turnStart?.work.slots ?? null);
      const next = { layout, slots };
      // back after a reload in the middle of the own turn: continue where the player was
      const resumed = myTurn ? restoredWork(view.code, turnN, view.round, view.table, view.rack, cols) : null;
      setWork(resumed ?? next);
      setHistory([]);
      setSelected([]);
      setFreed([]);
      setPending(false);
      setTurnStart(myTurn ? { n: turnN, round: view.round, work: next } : null);
    }
    setSync({ sig, round: view.round });
  }

  useEffect(() => setPending(false), [errorSeq]);
  useEffect(() => saveRackSlots(view.code, work.slots), [work.slots, view.code]);
  useEffect(() => {
    if (!myTurn) return saveWork(view.code, null);
    const t = setTimeout(() => saveWork(view.code, {
      n: turnN,
      round: view.round,
      cols: work.layout.cols,
      sets: work.layout.sets.map((s) => ({ r: s.r, c: s.c, ids: s.ids })),
      slots: slotsToRecord(work.slots),
    }), 120);
    return () => clearTimeout(t);
  }, [work, myTurn, turnN, view.round, view.code]);

  /* ---------- back gesture / back button: ask instead of leaving the game (ADR-009) ---------- */
  useEffect(() => {
    if (!playing) return;
    const url = location.href;
    window.history.pushState({ sr: 'guard' }, '', url);
    const onPop = () => {
      window.history.pushState({ sr: 'guard' }, '', url);
      setAskLeave(true);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [playing]);

  /* ---------- fullscreen (desktop and browsers that allow it) ---------- */
  const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  const [full, setFull] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => toast('Vollbild ist in diesem Browser nicht möglich.'));
  };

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
    () => analyze(work.layout.sets, view.table, view.rack, {
      melded: me.melded, firstMeldMin: rules.firstMeldMin, allowWrap: rules.allowWrap, jokerStrict: rules.jokerStrict,
    }),
    [work.layout, view.table, view.rack, me.melded, rules.firstMeldMin, rules.allowWrap, rules.jokerStrict],
  );
  const placedSet = useMemo(() => new Set(analysis.placed), [analysis.placed]);
  const selSet = useMemo(() => new Set(selected), [selected]);
  /** Freed jokers glow while they lie loose or in a set that is not valid yet. */
  const freedShown = useMemo(() => {
    const out = new Set<number>();
    for (const id of freed) {
      const s = work.layout.sets.find((x) => x.ids.includes(id));
      if (s && !analysis.checks.get(s.k)?.ok) out.add(id);
    }
    return out;
  }, [freed, work.layout, analysis.checks]);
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
  /** Runs that continue the set that just changed are joined (the server joins all of them at the end). */
  const settle = (layout: TableLayout, k: string | null) =>
    k === null ? layout : mergeLayoutRuns(layout, rules.allowWrap, joinGuard(me.melded, rackSet), k).layout;
  const zoneOf = (id: number): Zone => (workRef.current.slots.has(id) ? 'rack' : 'board');
  const canDrag = (id: number, from: Zone) => from === 'rack' || (canEdit && (me.melded || placedSet.has(id)));
  /** Before the first meld a tile may only join a set made of the player's own tiles. */
  const ownOnly = (layout: TableLayout, k: string) => me.melded || !!layout.sets.find((s) => s.k === k)?.ids.every((x) => rackSet.has(x));
  /** Table with the column width the player sees now (new sets are placed inside it). */
  const viewLayout = (l: TableLayout): TableLayout => ({ ...l, wrap: gridRef.current.wrap });

  /** Tiles in reading order: rack by slot, table by row and column. */
  const inOrder = (ids: readonly number[]): number[] => {
    const w = workRef.current;
    const pos = positions(w.layout);
    const key = (id: number) => {
      const s = w.slots.get(id);
      if (s !== undefined) return s;
      const p = pos.get(id);
      return p ? 1e6 + p.r * 1000 + p.c : 2e6;
    };
    return [...ids].sort((a, b) => key(a) - key(b));
  };
  const selSrc = (): DragSrc | null => {
    if (!selected.length) return null;
    if (selected.length === 1) return { kind: 'tile', id: selected[0], from: zoneOf(selected[0]) };
    return { kind: 'tiles', ids: inOrder(selected), grab: 0 };
  };

  type Sim = { next: Work; mark: Mark; k: string | null; freed: number | null };
  const simulate = (src: DragSrc, at: DropAt): Sim | null => {
    const w = workRef.current;
    if (src.kind === 'set') {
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
          k: null,
          freed: null,
        };
      }
      const c = Math.max(0, Math.min(cols - set.ids.length, at.c));
      return {
        next: { layout: moveSet(w.layout, src.k, { r: at.r, c }), slots: w.slots },
        mark: { zone: 'board', r: at.r, c, len: set.ids.length, caret: null },
        k: src.k,
        freed: null,
      };
    }
    const ids = src.kind === 'tile' ? [src.id] : src.ids;
    if (!ids.every((id) => canDrag(id, zoneOf(id)))) return null;
    const fromBoard = ids.filter((id) => !w.slots.has(id));
    if (at.zone === 'rack') {
      if (fromBoard.length && !(canEdit && fromBoard.every((id) => placedSet.has(id)))) return null;
      let slots = w.slots;
      if (ids.length === 1) slots = dropOnRack(slots, ids[0], at.slot, at.side);
      else ids.forEach((id, i) => {
        slots = dropOnRack(slots, id, at.slot + i, 'before');
      });
      const occupied = ids.length === 1 && [...w.slots].some(([tid, s]) => s === at.slot && tid !== ids[0]);
      const c = at.slot % rackCols;
      return {
        next: { layout: fromBoard.length ? removeTiles(w.layout, fromBoard) : w.layout, slots },
        mark: { zone: 'rack', r: Math.floor(at.slot / rackCols), c, len: Math.min(ids.length, rackCols - c), caret: occupied ? at.side : null },
        k: null,
        freed: null,
      };
    }
    if (!canEdit) return null;
    const res = dropTiles(viewLayout(removeTiles(w.layout, fromBoard)), ids, { r: at.r, c: at.c }, at.side, rules.allowWrap);
    if (!ownOnly(res.layout, res.k)) return null;
    const set = res.layout.sets.find((s) => s.k === res.k)!;
    const ok = res.freed !== null || set.ids.length >= 3 ? checkSet(set.ids, rules.allowWrap).ok : null;
    const mark: Mark = res.freed !== null
      ? { zone: 'board', ...res.mark, caret: null, ok, swap: true }
      : { zone: 'board', r: set.r, c: set.c, len: set.ids.length, caret: null, ok };
    return { next: { layout: res.layout, slots: withoutAll(w.slots, ids) }, mark, k: res.k, freed: res.freed };
  };

  const commitSim = (sim: Sim | null): boolean => {
    if (!sim) return false;
    const changedTable = sim.next.layout !== workRef.current.layout;
    const ok = apply(changedTable ? { ...sim.next, layout: settle(sim.next.layout, sim.k) } : sim.next);
    if (ok && sim.freed !== null) {
      const j = sim.freed;
      setFreed((f) => [...f.filter((x) => x !== j), j]);
      setSelected([j]);
      buzz([8, 40, 8]);
      toast(rules.jokerStrict
        ? 'Joker befreit – leg ihn in diesem Zug mit zwei eigenen Steinen in einen neuen Satz.'
        : 'Joker befreit – leg ihn in diesem Zug wieder an.', 'good');
    } else setSelected([]);
    return ok;
  };

  /** Puts the selection onto the table at a cell (snapping, joker swap); explains a refused first-meld move. */
  const placeAt = (at: DropAt) => {
    const src = selSrc();
    if (!src || !canEdit) return;
    if (!commitSim(simulate(src, at)) && at.zone === 'board' && !me.melded) toast(NOT_YET);
  };

  const placeNew = () => {
    if (!selected.length || !canEdit) return;
    const w = workRef.current;
    const ids = inOrder(selected);
    if (!ids.every((id) => canDrag(id, zoneOf(id)))) return;
    const base = viewLayout(removeTiles(w.layout, ids.filter((id) => !w.slots.has(id))));
    const res = addSet(base, ids, { r: 0, c: 0 }, rules.allowWrap);
    apply({ layout: settle(res.layout, res.k), slots: withoutAll(w.slots, ids) });
    setSelected([]);
  };

  const selectionToRack = () => {
    const src = selSrc();
    if (!src) return;
    const used = [...workRef.current.slots.values()];
    commitSim(simulate(src, { zone: 'rack', slot: used.length ? Math.max(...used) + 1 : 0, side: 'before' }));
  };

  /** The selected table tile starts a set of its own: the set is split in front of it. */
  const splitHere = () => {
    if (selected.length !== 1 || !canEdit) return;
    const id = selected[0];
    const w = workRef.current;
    const set = w.layout.sets.find((s) => s.ids.includes(id));
    if (!set || set.ids.indexOf(id) <= 0) return;
    if (!me.melded && !set.ids.every((x) => placedSet.has(x))) return toast(NOT_YET);
    apply({ layout: splitSet(viewLayout(w.layout), set.k, set.ids.indexOf(id)), slots: w.slots });
    setSelected([]);
  };

  const tap = (id: number, from: Zone) => {
    const sel = selected;
    if (sel.includes(id)) return setSelected(sel.filter((x) => x !== id));
    if (sel.length) {
      const selZone = zoneOf(sel[0]);
      if (from === 'board' && canEdit) {
        const set = workRef.current.layout.sets.find((s) => s.ids.includes(id));
        const p = positions(workRef.current.layout).get(id);
        if (set && p && !sel.some((x) => set.ids.includes(x))) return placeAt({ zone: 'board', r: p.r, c: p.c, side: 'after' });
      }
      if (from === 'rack' && selZone === 'board') {
        const slot = workRef.current.slots.get(id)!;
        const src = selSrc();
        if (src && commitSim(simulate(src, { zone: 'rack', slot, side: 'before' }))) return;
      }
      // same place, may move: the tile joins the selection (several tiles move together)
      if (zoneOf(id) === selZone && canDrag(id, from)) return setSelected([...sel, id]);
    }
    if (from === 'board' && !canDrag(id, 'board')) {
      if (myTurn && !me.melded) toast('Vor deiner ersten Auslage darfst du liegende Steine nicht bewegen.');
      return setSelected([]);
    }
    setSelected([id]);
  };

  const api: DragApi = {
    canDrag,
    group: (id) => (selected.length > 1 && selected.includes(id) && selected.every((x) => canDrag(x, zoneOf(x))) ? inOrder(selected) : null),
    liftSet: (id) => {
      if (!canEdit) return null;
      const s = workRef.current.layout.sets.find((x) => x.ids.includes(id));
      if (!s) return null;
      const idx = s.ids.indexOf(id);
      const ids = s.ids.slice(idx);
      if (!ids.every((x) => canDrag(x, 'board'))) return null;
      return idx === 0 ? { kind: 'set', k: s.k, ids: [...s.ids], grab: 0 } : { kind: 'tiles', ids, grab: 0 };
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
      setSelected([]);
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

  const onCell = (cell: Cell, side: Side) => placeAt({ zone: 'board', ...cell, side });
  const onFrame = (k: string) => {
    const set = workRef.current.layout.sets.find((s) => s.k === k);
    if (set) placeAt({ zone: 'board', r: set.r, c: set.c, side: 'before' });
  };
  const onSlot = (slot: number, side: Side) => {
    const src = selSrc();
    if (src) commitSim(simulate(src, { zone: 'rack', slot, side }));
  };
  const onGrid = useCallback((g: { cap: number; wrap: number }) => {
    setGrid((cur) => (cur.cap === g.cap && cur.wrap === g.wrap ? cur : g));
  }, []);

  const undo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    workRef.current = prev;
    setWork(prev);
    setHistory((h) => h.slice(0, -1));
    setSelected([]);
  };

  const reset = () => {
    if (!turnStart) return;
    apply({ layout: turnStart.work.layout, slots: handSlots(view.rack, workRef.current.slots, turnStart.work.slots) });
    setHistory([]);
    setSelected([]);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && rules.allowUndo) {
        e.preventDefault();
        undo();
      }
      if (e.key === 'Escape') setSelected([]);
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
  const placing = selected.length > 0 && canEdit;
  const selOnBoard = selected.length > 0 && selected.every((id) => !work.slots.has(id));
  const splitTile = (() => {
    if (selected.length !== 1 || !selOnBoard) return false;
    const set = work.layout.sets.find((s) => s.ids.includes(selected[0]));
    return !!set && set.ids.indexOf(selected[0]) > 0;
  })();
  const looseJoker = [...freedShown].some((id) => isJoker(id));

  const statusText = !playing
    ? lastEvent?.text ?? ''
    : myTurn
      ? pending
        ? 'Wird geprüft …'
        : locked
          ? 'Du ziehst einen Stein …'
          : looseJoker && !analysis.canCommit
            ? 'Der befreite Joker muss in diesem Zug wieder in einen gültigen Satz.'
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
      className={`game ${kind}${myTurn ? ' my-turn' : ''}${locked ? ' locked' : ''} seats-${others.length}`}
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
        {canFull && (
          <button className="icon-btn full-btn" onClick={toggleFull} aria-label={full ? 'Vollbild beenden' : 'Vollbild'} title={full ? 'Vollbild beenden' : 'Vollbild'}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
            </svg>
          </button>
        )}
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
        {others.map((p, i) => {
          const active = view.turn?.playerId === p.id;
          return (
            <div key={p.id} role="listitem" data-seat={p.id} className={`seat seat-${seatPos(i, others.length)}${active ? ' active' : ''}${p.connected ? '' : ' offline'}`}>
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
          zoom={size.zoom}
          onGrid={onGrid}
          checks={analysis.checks}
          showState={myTurn || !!(draft && draft.n === turnN)}
          fresh={placedSet}
          selected={selSet}
          freed={freedShown}
          movable={(id) => canDrag(id, 'board')}
          placing={placing}
          onDown={onDown}
          onKey={onKey}
          onCell={onCell}
          onFrame={onFrame}
          empty={myTurn ? 'Ziehe Steine hierher, um einen Satz zu legen.' : 'Der Tisch ist noch leer.'}
        />
        {placing && (
          <div className="place-tools">
            <button className="chip" onClick={placeNew}>+ Neuer Satz</button>
            {splitTile && <button className="chip" onClick={splitHere}>Trennen</button>}
            {selOnBoard && selected.every((id) => placedSet.has(id)) && <button className="chip" onClick={selectionToRack}>Zurück auf die Bank</button>}
            {selected.length > 1 && <span className="chip-note">{selected.length} Steine</span>}
          </div>
        )}
      </main>

      <div className={`status-line${myTurn && !analysis.canCommit && dirty ? ' warn' : ''}`} aria-live="polite">{statusText}</div>

      <div className={`me-seat${myTurn ? ' active' : ''}`}>
        <span className="avatar" aria-hidden="true">{me.name.slice(0, 1).toUpperCase()}</span>
        <span className="seat-info">
          <span className="seat-name">{me.name}</span>
          <span className="seat-meta">
            <b>{view.rack.length}</b>&nbsp;Steine
            {me.melded && <span className="badge" title="Erste Auslage gemacht">✓</span>}
          </span>
        </span>
      </div>

      <section className="rack-wrap" aria-label="Deine Bank">
        <Rack
          slots={work.slots}
          geo={geo}
          maxTw={size.rack}
          onCols={setRackCols}
          selected={selSet}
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

      {askLeave && (
        <Modal label="Spiel verlassen?" onClose={() => setAskLeave(false)}>
          <h2>Spiel verlassen?</h2>
          <p>Die Runde läuft gerade. Wenn du den Raum verlässt, gehen deine Steine zurück in den Beutel.</p>
          <div className="modal-actions">
            <button className="btn primary" onClick={() => setAskLeave(false)} autoFocus>Weiterspielen</button>
            <button className="btn danger" onClick={() => onLeave(false)}>Raum verlassen</button>
          </div>
        </Modal>
      )}

      {sheet && <GameSheet view={view} sheet={sheet} setSheet={setSheet} send={send} toast={toast} onLeave={onLeave} />}
      {view.phase === 'ended' && view.result && <RoundResult view={view} send={send} onLeave={onLeave} />}
    </div>
  );
}
