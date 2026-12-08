import { useEffect, useState } from 'react';
import { describeRules } from '../../shared/settings.ts';
import { formatCode, normalizeCode } from '../../shared/protocol.ts';
import { ApiError, createRoom } from '../api.ts';
import {
  getLastProfileId, getName, getProfiles, getSessions, saveName, saveSession, setLastProfileId,
} from '../store.ts';
import { navigate } from '../router.ts';
import { Field, Logo, Screen } from '../ui/common.tsx';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

let deferredInstall: InstallEvent | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e as InstallEvent;
});

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export function Home() {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const sessions = getSessions();
  const [canInstall, setCanInstall] = useState(!!deferredInstall);

  useEffect(() => {
    const f = () => setCanInstall(true);
    window.addEventListener('beforeinstallprompt', f);
    return () => window.removeEventListener('beforeinstallprompt', f);
  }, []);

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const c = normalizeCode(code);
    if (!c) {
      setError('Der Code hat 6 Zeichen, z. B. „K7M X2P“.');
      return;
    }
    navigate(`/r/${c}`);
  };

  const install = async () => {
    if (deferredInstall) {
      await deferredInstall.prompt();
      deferredInstall = null;
      setCanInstall(false);
    } else navigate('/anleitung#installieren');
  };

  return (
    <div className="screen home">
      <div className="home-hero">
        <Logo />
        <p className="tagline">Das Zahlenstein-Spiel für eure Runde – am Handy, Tablet und Computer.</p>
      </div>
      <div className="panel">
        <button className="btn finish ready block big" onClick={() => navigate('/neu')}>Neues Spiel</button>
        <form className="join" onSubmit={join}>
          <input
            className="input code-input"
            placeholder="Raumcode"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setError('');
            }}
            maxLength={9}
            autoCapitalize="characters"
            autoComplete="off"
            aria-label="Raumcode"
          />
          <button className="btn secondary">Beitreten</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}

        {sessions.length > 0 && (
          <section className="sessions">
            <h2>Deine Räume</h2>
            {sessions.slice(0, 5).map((s) => (
              <button key={s.code} className="menu-item" onClick={() => navigate(`/r/${s.code}`)}>
                <span>Raum {formatCode(s.code)}</span>
                <span className="muted">als {s.name}</span>
              </button>
            ))}
          </section>
        )}

        <nav className="home-links">
          <button className="link-btn" onClick={() => navigate('/regeln')}>Hausregeln</button>
          <button className="link-btn" onClick={() => navigate('/anleitung')}>Anleitung</button>
          <button className="link-btn" onClick={() => navigate('/einstellungen')}>Einstellungen</button>
          {!isStandalone() && (canInstall || /iPhone|iPad|Mac/.test(navigator.userAgent)) && (
            <button className="link-btn" onClick={install}>Als App installieren</button>
          )}
        </nav>
      </div>
      <footer className="foot">Seitenversion {__APP_VERSION__}</footer>
    </div>
  );
}

export function CreateScreen() {
  const profiles = getProfiles();
  const [name, setName] = useState(getName());
  const [profileId, setProfileId] = useState(() => (profiles.some((p) => p.id === getLastProfileId()) ? getLastProfileId() : 'klassisch'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const profile = profiles.find((p) => p.id === profileId) ?? profiles[0];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const seed = Number(new URLSearchParams(location.search).get('seed'));
      const r = await createRoom(name, profile.rules, Number.isFinite(seed) && seed > 0 ? seed : undefined);
      saveName(name);
      setLastProfileId(profile.id);
      saveSession({ code: r.code, token: r.token, playerId: r.playerId, name, joinedAt: Date.now() });
      navigate(`/r/${r.code}`, true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Das hat nicht geklappt.');
      setBusy(false);
    }
  };

  return (
    <Screen title="Neues Spiel" onBack={() => navigate('/')}>
      <form className="form" onSubmit={submit}>
        <Field label="Dein Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} required autoComplete="nickname" autoFocus={!name} />
        </Field>
        <Field label="Regeln">
          <select className="input" value={profile.id} onChange={(e) => setProfileId(e.target.value)}>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <ul className="rule-list compact">{describeRules(profile.rules).map((l) => <li key={l}>{l}</li>)}</ul>
        <button type="button" className="link-btn" onClick={() => navigate('/regeln')}>Hausregeln bearbeiten</button>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn finish ready block big" disabled={busy || !name.trim()}>{busy ? 'Raum wird erstellt …' : 'Raum erstellen'}</button>
      </form>
    </Screen>
  );
}
