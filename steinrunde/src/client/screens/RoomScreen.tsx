import { useEffect, useRef, useState } from 'react';
import type { View } from '../../shared/game.ts';
import { formatCode } from '../../shared/protocol.ts';
import { describeRules, MAX_PLAYERS } from '../../shared/settings.ts';
import { ApiError, joinRoom, roomInfo, RoomConnection, type ConnStatus, type RoomInfo } from '../api.ts';
import { dropSession, getName, getProfiles, getSession, saveName, saveSession, type Session } from '../store.ts';
import { navigate } from '../router.ts';
import { GameScreen, prepareSpawns, shownTable, type Draft } from '../game/GameScreen.tsx';
import { Field, Screen, Spinner, Toasts, useToasts } from '../ui/common.tsx';

export function RoomScreen({ code }: { code: string }) {
  const [session, setSession] = useState<Session | null>(() => getSession(code));
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [errorSeq, setErrorSeq] = useState(0);
  const [clockOffset, setClockOffset] = useState(0);
  const [ended, setEnded] = useState<string | null>(null);
  const { toasts, push } = useToasts();
  const conn = useRef<RoomConnection | null>(null);
  const viewRef = useRef<View | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const draftFrame = useRef(0);

  useEffect(() => {
    if (session) return;
    setInfo(null);
    roomInfo(code).then(setInfo, () => setInfo({ exists: false }));
  }, [code, session]);

  useEffect(() => {
    if (!session) return;
    const c = new RoomConnection(code, session.token, {
      onStatus: (s) => {
        setStatus(s);
        if (s === 'unauthorized') {
          dropSession(code);
          setSession(null);
          setView(null);
        } else if (s === 'gone') {
          dropSession(code);
          setEnded('Diesen Raum gibt es nicht mehr.');
        } else if (s === 'removed') {
          dropSession(code);
          setEnded('Du bist nicht mehr in diesem Raum.');
        }
      },
      onMessage: (m) => {
        if (m.t === 'state') {
          const prev = viewRef.current;
          const keep = draftRef.current && m.view.turn && draftRef.current.n === m.view.turn.n ? draftRef.current : null;
          if (prev) {
            const lastSeq = prev.events[prev.events.length - 1]?.seq ?? 0;
            const commitEv = m.view.events.find((e) => e.seq > lastSeq && e.type === 'commit');
            prepareSpawns(shownTable(prev, draftRef.current).table, prev.rack, shownTable(m.view, keep).table, m.view.rack, commitEv?.playerId ?? prev.turn?.playerId ?? null);
          }
          viewRef.current = m.view;
          draftRef.current = keep;
          cancelAnimationFrame(draftFrame.current);
          draftFrame.current = 0;
          setView(m.view);
          setDraft(keep);
          setClockOffset(m.view.serverNow - Date.now());
        } else if (m.t === 'draft') {
          const prev = viewRef.current;
          if (!prev || prev.turn?.n !== m.n || m.by === prev.you) return;
          const d: Draft = { n: m.n, table: m.table, pos: m.pos ?? [], by: m.by };
          prepareSpawns(shownTable(prev, draftRef.current).table, prev.rack, d.table, prev.rack, m.by);
          draftRef.current = d;
          // at most one render per frame, however fast drafts arrive
          if (!draftFrame.current) {
            draftFrame.current = requestAnimationFrame(() => {
              draftFrame.current = 0;
              setDraft(draftRef.current);
            });
          }
        } else if (m.t === 'error') {
          push(m.message, 'error');
          setErrorSeq((x) => x + 1);
        } else if (m.t === 'removed') {
          push(m.reason, 'error');
        }
      },
    });
    conn.current = c;
    return () => {
      c.stop();
      conn.current = null;
    };
  }, [code, session, push]);

  const send = (msg: Parameters<RoomConnection['send']>[0]) => conn.current?.send(msg) ?? false;

  const leave = (ask = true) => {
    if (ask && !confirm('Raum verlassen? Während einer Runde gehen deine Steine zurück in den Beutel.')) return;
    send({ t: 'leave' });
    dropSession(code);
    navigate('/');
  };

  if (ended) {
    return (
      <Screen title={`Raum ${formatCode(code)}`}>
        <p>{ended}</p>
        <button className="btn primary block" onClick={() => navigate('/')}>Zur Startseite</button>
      </Screen>
    );
  }

  if (!session) return <JoinForm code={code} info={info} onJoined={setSession} />;

  if (!view) {
    return (
      <div className="screen center">
        <Spinner label={status === 'reconnecting' ? 'Verbindung wird wiederhergestellt …' : 'Verbinde mit dem Raum …'} />
        <Toasts toasts={toasts} />
      </div>
    );
  }

  return (
    <>
      {view.phase === 'lobby'
        ? <Lobby view={view} status={status} send={send} onLeave={leave} toast={push} />
        : (
          <GameScreen
            view={view}
            draft={draft}
            status={status}
            clockOffset={clockOffset}
            errorSeq={errorSeq}
            send={send}
            toast={push}
            onLeave={leave}
          />
        )}
      <Toasts toasts={toasts} />
    </>
  );
}

function JoinForm({ code, info, onJoined }: { code: string; info: RoomInfo | null; onJoined(s: Session): void }) {
  const [name, setName] = useState(getName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!info) return <div className="screen center"><Spinner label="Raum wird gesucht …" /></div>;
  if (!info.exists) {
    return (
      <Screen title="Raum nicht gefunden" onBack={() => navigate('/')}>
        <p>Den Raum <b>{formatCode(code)}</b> gibt es nicht (mehr). Prüfe den Code oder erstelle ein neues Spiel.</p>
        <button className="btn primary block" onClick={() => navigate('/neu')}>Neues Spiel</button>
      </Screen>
    );
  }
  if (info.phase !== 'lobby') {
    return (
      <Screen title={`Raum ${formatCode(code)}`} onBack={() => navigate('/')}>
        <p>Hier läuft bereits eine Partie ({info.players?.join(', ')}). Beitreten geht nur vor dem Start.</p>
        <p className="muted">Warst du schon dabei? Öffne den Raum auf dem Gerät, mit dem du beigetreten bist.</p>
      </Screen>
    );
  }
  const full = (info.players?.length ?? 0) >= MAX_PLAYERS;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await joinRoom(code, name);
      saveName(name);
      const s: Session = { code, token: r.token, playerId: r.playerId, name, joinedAt: Date.now() };
      saveSession(s);
      onJoined(s);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Beitreten hat nicht geklappt.');
      setBusy(false);
    }
  };

  return (
    <Screen title="Einladung" onBack={() => navigate('/')}>
      <p className="lead">
        <b>{info.host}</b> lädt dich zu einer Runde ein. Dabei: {info.players?.join(', ')}.
      </p>
      {full ? (
        <p className="error">Der Raum ist voll (höchstens 4 Spieler).</p>
      ) : (
        <form onSubmit={submit} className="form">
          <Field label="Dein Name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoFocus required autoComplete="nickname" />
          </Field>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary block" disabled={busy || !name.trim()}>{busy ? 'Trete bei …' : 'Mitspielen'}</button>
        </form>
      )}
    </Screen>
  );
}

function Lobby({ view, status, send, onLeave, toast }: {
  view: View;
  status: ConnStatus;
  send: (m: Parameters<RoomConnection['send']>[0]) => boolean;
  onLeave(): void;
  toast(text: string, kind?: 'info' | 'error' | 'good'): void;
}) {
  const isHost = view.hostId === view.you;
  const url = `${location.origin}/r/${view.code}`;
  const profiles = getProfiles();
  const [profileId, setProfileId] = useState('');

  const share = async () => {
    const data = { title: 'Steinrunde', text: `Spiel mit mir Steinrunde! Raum ${formatCode(view.code)}`, url };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(url);
        toast('Einladungslink kopiert.', 'good');
      }
    } catch {
      /* share sheet closed */
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Link kopiert.', 'good');
    } catch {
      toast(url);
    }
  };

  const chooseProfile = (id: string) => {
    setProfileId(id);
    const p = profiles.find((x) => x.id === id);
    if (p && send({ t: 'rules', rules: p.rules })) toast(`Regeln: ${p.name}`, 'good');
  };

  const slots = Array.from({ length: MAX_PLAYERS }, (_, i) => view.players[i] ?? null);

  return (
    <Screen title="Spielraum" onBack={onLeave} wide>
      <div className="lobby">
        <section className="invite">
          <span className="muted">Raumcode</span>
          <div className="room-code" aria-label={`Raumcode ${view.code.split('').join(' ')}`}>{formatCode(view.code)}</div>
          <div className="row">
            <button className="btn primary" onClick={share}>Freunde einladen</button>
            <button className="btn ghost" onClick={copy}>Link kopieren</button>
          </div>
          <p className="muted small">Freunde öffnen den Link oder geben den Code auf der Startseite ein.</p>
        </section>

        <section>
          <h2>Spieler ({view.players.length}/{MAX_PLAYERS})</h2>
          <ul className="slots">
            {slots.map((p, i) => (
              <li key={p?.id ?? `free${i}`} className={p ? 'filled' : 'free'}>
                {p ? (
                  <>
                    <span className={`dot${p.connected ? ' on' : ''}`} aria-label={p.connected ? 'verbunden' : 'nicht verbunden'} />
                    <span className="grow">{p.name}{p.id === view.you ? ' (du)' : ''}</span>
                    {p.id === view.hostId && <span className="badge">Host</span>}
                    {isHost && p.id !== view.you && (
                      <button className="chip danger" onClick={() => send({ t: 'kick', id: p.id })}>Entfernen</button>
                    )}
                  </>
                ) : (
                  <span className="muted">Freier Platz</span>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2>Regeln</h2>
          {isHost && (
            <div className="row">
              <select className="input" value={profileId} onChange={(e) => chooseProfile(e.target.value)} aria-label="Regelprofil wählen">
                <option value="" disabled>Regelprofil wählen …</option>
                {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn ghost" onClick={() => navigate('/regeln')}>Bearbeiten</button>
            </div>
          )}
          <ul className="rule-list">{describeRules(view.rules).map((l) => <li key={l}>{l}</li>)}</ul>
          {view.rules.note && <p className="note">„{view.rules.note}“</p>}
          <p className="muted small">Mit dem Start werden die Regeln für diese Partie festgeschrieben.</p>
        </section>

        <div className="lobby-actions">
          {isHost ? (
            <button className="btn finish ready block" onClick={() => send({ t: 'start' })} disabled={view.players.length < 2 || status !== 'online'}>
              {view.players.length < 2 ? 'Warte auf Mitspieler …' : 'Runde starten'}
            </button>
          ) : (
            <p className="wait">Warte, bis {view.players.find((p) => p.id === view.hostId)?.name ?? 'der Host'} die Runde startet …</p>
          )}
        </div>
      </div>
    </Screen>
  );
}
