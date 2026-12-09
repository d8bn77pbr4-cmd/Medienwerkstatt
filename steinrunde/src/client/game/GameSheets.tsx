import type { View } from '../../shared/game.ts';
import type { ClientMsg } from '../../shared/protocol.ts';
import { describeRules } from '../../shared/settings.ts';
import { Tile } from '../ui/Tile.tsx';
import { Modal } from '../ui/common.tsx';

export type Sheet = null | 'menu' | 'players' | 'rules' | 'log';

interface SheetProps {
  view: View;
  sheet: Exclude<Sheet, null>;
  setSheet(s: Sheet): void;
  send(msg: ClientMsg): boolean;
  toast(text: string, kind?: 'info' | 'error' | 'good'): void;
  onLeave(): void;
}

/** Menu, scores, rules of this game and the event log. */
export function GameSheet({ view, sheet, setSheet, send, toast, onLeave }: SheetProps) {
  const isHost = view.hostId === view.you;
  const playing = view.phase === 'playing';
  const turnN = view.turn?.n ?? -1;
  return (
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
          <p className="sheet-tip">Tipps: Lange auf den ersten Stein eines Satzes drücken hebt den ganzen Satz an, auf einen späteren Stein den Rest ab dort. Mehrere Steine nacheinander antippen und gemeinsam ziehen. Einen passenden Stein auf einen Joker ziehen tauscht ihn aus.</p>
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
          <ul className="rule-list">{describeRules(view.rules).map((l) => <li key={l}>{l}</li>)}</ul>
          {view.rules.note && <p className="note">„{view.rules.note}“</p>}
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
  );
}

/** End of a round: who won, what was left, totals. */
export function RoundResult({ view, send, onLeave }: { view: View; send(msg: ClientMsg): boolean; onLeave(): void }) {
  const result = view.result!;
  const isHost = view.hostId === view.you;
  const lastEvent = view.events[view.events.length - 1];
  return (
    <Modal label="Rundenende">
      <div className="result">
        <h2>{result.reason === 'abandoned' ? 'Runde abgebrochen' : `${result.rows.find((r) => r.id === result.winnerId)?.name ?? ''} gewinnt!`}</h2>
        <p className="result-sub">{lastEvent?.text}</p>
        <table className="result-table">
          <thead>
            <tr><th>Spieler</th><th>Reststeine</th><th>Runde</th><th>Gesamt</th></tr>
          </thead>
          <tbody>
            {[...result.rows].sort((a, b) => b.score - a.score).map((r) => (
              <tr key={r.id} className={r.id === result.winnerId ? 'winner' : ''}>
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
  );
}
