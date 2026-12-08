// Local single-player table (v1). Multiplayer comes later with Supabase.
// Game logic is compiled from src/game/*.ts into ./js.
import { createTiles, deal, isJoker } from './js/tiles.js';
import { DEFAULT_RULES, firstMeldValid, boardValid } from './js/rules.js';

const rules = { ...DEFAULT_RULES };
const app = document.getElementById('app');

let state;

function newGame() {
  const { racks, bag } = deal(createTiles(rules.jokerCount), 2, rules.startTiles);
  state = {
    rack: racks[0],
    bag,
    table: [],          // array of arrays of tiles
    selected: new Set(), // tile ids selected in the rack
    firstMeldDone: false,
    turnStart: null,     // snapshot to undo the turn
    placedThisTurn: [],  // sets created from the rack this turn
    message: '',
    error: '',
  };
  snapshot();
  render();
}

function snapshot() {
  state.turnStart = {
    rack: [...state.rack],
    table: state.table.map((s) => [...s]),
    bag: [...state.bag],
    firstMeldDone: state.firstMeldDone,
  };
  state.placedThisTurn = [];
}

function undoTurn() {
  const s = state.turnStart;
  state.rack = [...s.rack];
  state.table = s.table.map((x) => [...x]);
  state.bag = [...s.bag];
  state.firstMeldDone = s.firstMeldDone;
  state.placedThisTurn = [];
  state.selected.clear();
  state.error = '';
  state.message = 'Zug zurückgesetzt.';
  render();
}

function tileLabel(t) {
  return isJoker(t) ? 'J' : t.value;
}

function tileEl(t, extra = '') {
  const el = document.createElement('div');
  el.className = `tile ${isJoker(t) ? 'joker' : t.color} ${extra}`;
  el.textContent = tileLabel(t);
  el.setAttribute('aria-label', isJoker(t) ? 'Joker' : `${t.color} ${t.value}`);
  return el;
}

function toggleSelect(id) {
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  state.error = '';
  render();
}

function layDown() {
  const chosen = state.rack.filter((t) => state.selected.has(t.id));
  if (chosen.length < 3) {
    state.error = 'Wähle mindestens drei Steine aus, um ein Set zu legen.';
    return render();
  }
  state.rack = state.rack.filter((t) => !state.selected.has(t.id));
  state.table.push(chosen);
  state.placedThisTurn.push(chosen);
  state.selected.clear();
  state.error = '';
  render();
}

function drawTile() {
  if (state.bag.length === 0) {
    state.error = 'Der Sack ist leer.';
    return render();
  }
  if (state.rack.length === 0) return;
  const [tile, ...rest] = state.bag;
  state.bag = rest;
  state.rack.push(tile);
  endTurn('Du hast einen Stein gezogen. Der Zug ist beendet.');
}

function finishTurn() {
  // Board must be valid at all times when the turn ends.
  if (!boardValid(state.table, rules.allowWrap)) {
    state.error = 'Auf dem Tisch liegt ein ungültiges Set. Setze den Zug zurück oder korrigiere ihn.';
    return render();
  }
  // Something from the rack must have been played, unless a tile was drawn.
  if (state.placedThisTurn.length === 0) {
    state.error = 'Lege mindestens ein Set aus deiner Bank oder ziehe einen Stein.';
    return render();
  }
  if (!state.firstMeldDone) {
    if (!firstMeldValid(state.placedThisTurn, rules)) {
      state.error = `Die erste Auslage braucht mindestens ${rules.firstMeldMin} Punkte aus eigenen Steinen.`;
      return render();
    }
    state.firstMeldDone = true;
  }
  endTurn('Zug gespeichert.');
}

function endTurn(message) {
  state.selected.clear();
  state.error = '';
  state.message = message;
  snapshot();
  if (state.rack.length === 0) {
    state.message = 'Du hast alle Steine abgelegt. Runde gewonnen!';
  }
  render();
}

function render() {
  app.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'bar';

  const sack = document.createElement('div');
  sack.className = 'sack';
  sack.textContent = `Sack: ${state.bag.length}`;
  bar.appendChild(sack);

  const status = document.createElement('div');
  status.className = 'status';
  status.textContent = state.firstMeldDone ? 'Erste Auslage erledigt' : `Erste Auslage: ${rules.firstMeldMin} Punkte`;
  bar.appendChild(status);
  app.appendChild(bar);

  const table = document.createElement('section');
  table.className = 'table';
  table.setAttribute('aria-label', 'Spieltisch');
  for (const set of state.table) {
    const row = document.createElement('div');
    row.className = 'set';
    for (const t of set) row.appendChild(tileEl(t));
    table.appendChild(row);
  }
  if (state.table.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Der Tisch ist leer. Lege Sets aus deiner Bank aus.';
    table.appendChild(empty);
  }
  app.appendChild(table);

  const rack = document.createElement('section');
  rack.className = 'rack';
  rack.setAttribute('aria-label', 'Deine Steinebank');
  const rackTiles = document.createElement('div');
  rackTiles.className = 'rack-tiles';
  for (const t of state.rack) {
    const el = tileEl(t, state.selected.has(t.id) ? 'selected' : '');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.addEventListener('click', () => toggleSelect(t.id));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') toggleSelect(t.id); });
    rackTiles.appendChild(el);
  }
  rack.appendChild(rackTiles);
  app.appendChild(rack);

  const controls = document.createElement('div');
  controls.className = 'bar';
  controls.append(
    button('Set legen', layDown),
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
  msg.textContent = state.message;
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
  const b = button('Neue Runde', newGame);
  wrap.append(h, p, b);
  app.appendChild(wrap);
}

start();
