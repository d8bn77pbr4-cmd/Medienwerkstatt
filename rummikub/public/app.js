// Local single-player table (v2): drag and drop from the rack onto the table.
// Multiplayer comes later with Supabase. Logic compiled from src/game/*.ts into ./js.
import { createTiles, deal, isJoker } from './js/tiles.js';
import { DEFAULT_RULES, firstMeldValid, boardValid, isSetValid } from './js/rules.js';

const rules = { ...DEFAULT_RULES };
const app = document.getElementById('app');
const DRAG_THRESHOLD = 6; // px before a press becomes a drag

let state;
let drag = null; // { tile, ghost, startX, startY, pointerId, moved }

// ---------- state ----------

function newGame() {
  const { racks, bag } = deal(createTiles(rules.jokerCount), 2, rules.startTiles);
  state = {
    rack: racks[0],
    bag,
    table: [],            // array of sets; a set is an array of tiles (may be invalid mid-turn)
    selected: null,       // tile id selected by tap (keyboard and touch fallback)
    turnNewIds: new Set(), // ids of tiles placed from the rack this turn
    turnStart: null,
    firstMeldDone: false,
    message: '',
    error: '',
  };
  snapshot();
  render();
}

function snapshot() {
  state.turnStart = {
    rack: state.rack.map((t) => ({ ...t })),
    table: state.table.map((s) => s.map((t) => ({ ...t }))),
    bag: state.bag.map((t) => ({ ...t })),
    firstMeldDone: state.firstMeldDone,
  };
  state.turnNewIds = new Set();
  state.selected = null;
}

function undoTurn() {
  const s = state.turnStart;
  state.rack = s.rack.map((t) => ({ ...t }));
  state.table = s.table.map((set) => set.map((t) => ({ ...t })));
  state.bag = s.bag.map((t) => ({ ...t }));
  state.firstMeldDone = s.firstMeldDone;
  state.turnNewIds = new Set();
  state.selected = null;
  state.error = '';
  state.message = 'Zug zurückgesetzt.';
  render();
}

// ---------- actions ----------

/** Places a rack tile into a table set (index) or into a new set (index === 'new'). */
function placeTile(tileId, target) {
  const tile = state.rack.find((t) => t.id === tileId);
  if (!tile) return;

  if (target === 'new') {
    state.table.push([tile]);
  } else {
    const set = state.table[target];
    const candidate = [...set, tile];
    if (candidate.length > 13) {
      state.error = 'Eine Kombination darf höchstens 13 Steine haben.';
      return render();
    }
    set.push(tile);
  }
  state.rack = state.rack.filter((t) => t.id !== tileId);
  state.turnNewIds.add(tileId);
  state.selected = null;
  state.error = '';
  render();
}

function drawTile() {
  if (state.bag.length === 0) {
    state.error = 'Der Sack ist leer.';
    return render();
  }
  const [tile, ...rest] = state.bag;
  state.bag = rest;
  state.rack.push(tile);
  endTurn('Du hast einen Stein gezogen. Der Zug ist beendet.');
}

function finishTurn() {
  // Every set on the table must be a valid group or run.
  if (!boardValid(state.table, rules.allowWrap)) {
    state.error = 'Auf dem Tisch liegt eine ungültige Kombination. Korrigiere sie oder setze den Zug zurück.';
    return render();
  }
  if (state.turnNewIds.size === 0) {
    state.error = 'Lege mindestens einen Stein aus deiner Bank oder ziehe einen Stein.';
    return render();
  }
  if (!state.firstMeldDone) {
    // First meld: only sets made entirely of tiles from this turn count.
    const newSets = state.table.filter((set) => set.every((t) => state.turnNewIds.has(t.id)));
    const mixed = state.table.some((set) => set.some((t) => state.turnNewIds.has(t.id)) && !set.every((t) => state.turnNewIds.has(t.id)));
    if (mixed || !firstMeldValid(newSets, rules)) {
      state.error = `Die erste Auslage braucht mindestens ${rules.firstMeldMin} Punkte aus eigenen Steinen, in neuen Kombinationen.`;
      return render();
    }
    state.firstMeldDone = true;
  }
  endTurn('Zug gespeichert.');
}

function endTurn(message) {
  state.error = '';
  state.message = state.rack.length === 0 ? 'Du hast alle Steine abgelegt. Runde gewonnen!' : message;
  snapshot();
  render();
}

// ---------- drag and drop ----------

function onRackPointerDown(e, tile) {
  if (e.button !== undefined && e.button !== 0) return;
  drag = { tile, startX: e.clientX, startY: e.clientY, pointerId: e.pointerId, moved: false, ghost: null };
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', cancelDrag);
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const dx = e.clientX - drag.startX;
  const dy = e.clientY - drag.startY;
  if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
  if (!drag.moved) {
    drag.moved = true;
    drag.ghost = tileEl(drag.tile, 'ghost');
    document.body.appendChild(drag.ghost);
  }
  drag.ghost.style.transform = `translate(${e.clientX - 22}px, ${e.clientY - 29}px)`;
  highlightTarget(e.clientX, e.clientY);
}

function onPointerUp(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const { tile, moved } = drag;
  const target = moved ? dropTargetAt(e.clientX, e.clientY) : null;
  cleanupDrag();

  if (!moved) {
    // A tap selects the tile. Tapping a table set then places it there.
    state.selected = state.selected === tile.id ? null : tile.id;
    state.error = '';
    return render();
  }
  if (target !== null) {
    placeTile(tile.id, target);
  } else {
    render();
  }
}

function cancelDrag() {
  cleanupDrag();
  render();
}

function cleanupDrag() {
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', cancelDrag);
  if (drag && drag.ghost) drag.ghost.remove();
  clearHighlight();
  drag = null;
}

/** Returns the target of a drop: a set index, 'new' for free table space, or null. */
function dropTargetAt(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  const setEl = el.closest('[data-set-index]');
  if (setEl) return Number(setEl.dataset.setIndex);
  if (el.closest('[data-table]')) return 'new';
  return null;
}

function highlightTarget(x, y) {
  clearHighlight();
  const el = document.elementFromPoint(x, y);
  if (!el) return;
  const hit = el.closest('[data-set-index], [data-table]');
  if (hit) hit.classList.add('drop-hover');
}

function clearHighlight() {
  document.querySelectorAll('.drop-hover').forEach((n) => n.classList.remove('drop-hover'));
}

// ---------- rendering ----------

function tileLabel(t) {
  return isJoker(t) ? 'J' : t.value;
}

function tileEl(t, extra = '') {
  const el = document.createElement('div');
  el.className = `tile ${isJoker(t) ? 'joker' : t.color} ${extra}`.trim();
  el.textContent = tileLabel(t);
  el.setAttribute('aria-label', isJoker(t) ? 'Joker' : `${t.color} ${t.value}`);
  return el;
}

function render() {
  app.innerHTML = '';

  const bar = document.createElement('div');
  bar.className = 'bar';
  const sack = document.createElement('div');
  sack.className = 'sack';
  sack.textContent = `Sack: ${state.bag.length}`;
  const status = document.createElement('div');
  status.className = 'status';
  status.textContent = state.firstMeldDone ? 'Erste Auslage erledigt' : `Erste Auslage: ${rules.firstMeldMin} Punkte`;
  bar.append(sack, status);
  app.appendChild(bar);

  const table = document.createElement('section');
  table.className = 'table';
  table.dataset.table = '';
  table.setAttribute('aria-label', 'Spieltisch');
  state.table.forEach((set, index) => {
    const row = document.createElement('div');
    row.className = 'set';
    row.dataset.setIndex = String(index);
    row.classList.toggle('invalid', !isSetValid(set, rules.allowWrap));
    row.classList.toggle('tap-target', state.selected !== null);
    row.addEventListener('click', () => {
      if (state.selected !== null) placeTile(state.selected, index);
    });
    for (const t of set) row.appendChild(tileEl(t));
    table.appendChild(row);
  });
  if (state.table.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Der Tisch ist leer. Steine aus deiner Bank hierher ziehen.';
    table.appendChild(empty);
  }
  app.appendChild(table);

  const rack = document.createElement('section');
  rack.className = 'rack';
  rack.setAttribute('aria-label', 'Deine Steinebank');
  const rackTiles = document.createElement('div');
  rackTiles.className = 'rack-tiles';
  for (const t of state.rack) {
    const el = tileEl(t, state.selected === t.id ? 'selected' : '');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.addEventListener('pointerdown', (e) => onRackPointerDown(e, t));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        state.selected = state.selected === t.id ? null : t.id;
        render();
      }
    });
    rackTiles.appendChild(el);
  }
  rack.appendChild(rackTiles);
  app.appendChild(rack);

  const controls = document.createElement('div');
  controls.className = 'bar';
  controls.append(
    button('Stein ziehen', drawTile),
    button('Zug zurücksetzen', undoTurn),
    button('Ich bin fertig', finishTurn),
  );
  app.appendChild(controls);

  const err = document.createElement('p');
  err.className = 'error';
  err.setAttribute('role', 'alert');
  err.textContent = state.error;
  app.appendChild(err);

  const msg = document.createElement('p');
  msg.className = 'hint';
  msg.textContent = state.message || (state.selected !== null ? 'Tippe auf eine Kombination oder auf den Tisch, um den Stein zu legen.' : '');
  app.appendChild(msg);
}

function button(label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function start() {
  app.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'start';
  const h = document.createElement('h1');
  h.textContent = 'Rummikub';
  const p = document.createElement('p');
  p.className = 'hint';
  p.textContent = 'Ein gemütlicher Abend am Holztisch. Dies ist eine Solo-Probe ohne Mitspieler.';
  wrap.append(h, p, button('Neue Runde', newGame));
  app.appendChild(wrap);
}

start();
