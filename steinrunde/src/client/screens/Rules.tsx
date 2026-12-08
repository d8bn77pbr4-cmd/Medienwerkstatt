import { useState } from 'react';
import { DEFAULT_RULES, describeRules, NOTE_MAX, RULE_LIMITS, sanitizeRules, type Rules } from '../../shared/settings.ts';
import { deleteProfile, duplicateProfile, getProfiles, newProfileId, saveProfile, type Profile } from '../store.ts';
import { navigate } from '../router.ts';
import { Field, Screen, Stepper, Toggle } from '../ui/common.tsx';

export function RulesList() {
  const [, refresh] = useState(0);
  const profiles = getProfiles();

  const create = () => {
    const p: Profile = { id: newProfileId(), name: 'Meine Hausregeln', rules: { ...DEFAULT_RULES }, updatedAt: Date.now() };
    saveProfile(p);
    navigate(`/regeln/${p.id}`);
  };

  return (
    <Screen title="Hausregeln" onBack={() => navigate('/')}>
      <p className="muted">Regelprofile liegen auf diesem Gerät. Wer einen Raum erstellt, wählt das Profil; beim Start wird eine Kopie für die Partie festgeschrieben.</p>
      <ul className="profile-list">
        {profiles.map((p) => (
          <li key={p.id}>
            <button className="profile-main" onClick={() => navigate(`/regeln/${p.id}`)}>
              <b>{p.name}</b>
              <span className="muted small">{p.builtin ? 'Vorlage' : 'Eigenes Profil'} · {describeRules(p.rules)[1]}</span>
            </button>
            <span className="row-actions">
              <button className="chip" onClick={() => {
                const c = duplicateProfile(p.id);
                navigate(`/regeln/${c.id}`);
              }}>Duplizieren</button>
              {!p.builtin && (
                <button className="chip danger" onClick={() => {
                  if (confirm(`Profil „${p.name}“ löschen?`)) {
                    deleteProfile(p.id);
                    refresh((x) => x + 1);
                  }
                }}>Löschen</button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <button className="btn primary block" onClick={create}>Neues Profil</button>
    </Screen>
  );
}

export function RuleEditor({ id }: { id: string }) {
  const original = getProfiles().find((p) => p.id === id);
  const [name, setName] = useState(original?.name ?? '');
  const [rules, setRules] = useState<Rules>(original?.rules ?? DEFAULT_RULES);
  const [saved, setSaved] = useState(false);

  if (!original) {
    return (
      <Screen title="Profil nicht gefunden" onBack={() => navigate('/regeln')}>
        <button className="btn primary block" onClick={() => navigate('/regeln')}>Zur Übersicht</button>
      </Screen>
    );
  }
  const ro = !!original.builtin;
  const set = <K extends keyof Rules>(key: K, value: Rules[K]) => {
    setRules((r) => sanitizeRules({ ...r, [key]: value }));
    setSaved(false);
  };
  const lim = RULE_LIMITS;

  const save = () => {
    saveProfile({ ...original, name, rules });
    setSaved(true);
  };

  return (
    <Screen title={ro ? original.name : 'Profil bearbeiten'} onBack={() => navigate('/regeln')}>
      {ro && <p className="note">Vorlagen lassen sich nicht ändern. Dupliziere sie, um eigene Regeln zu machen.</p>}
      <fieldset className="form" disabled={ro}>
        {!ro && (
          <Field label="Name des Profils">
            <input className="input" value={name} maxLength={40} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
          </Field>
        )}
        <div className="rule-grid">
          <div className="rule-row">
            <span><span className="field-label">Startsteine</span><span className="field-hint">Steine pro Spieler zu Beginn</span></span>
            <Stepper label="Startsteine" value={rules.startTiles} min={lim.startTiles[0]} max={lim.startTiles[1]} onChange={(v) => set('startTiles', v)} />
          </div>
          <div className="rule-row">
            <span><span className="field-label">Erste Auslage</span><span className="field-hint">Mindestpunkte, nur mit eigenen Steinen (0 = keine)</span></span>
            <Stepper label="Erste Auslage" value={rules.firstMeldMin} min={0} max={lim.firstMeldMin[1]} step={5} unit="P." onChange={(v) => set('firstMeldMin', v)} />
          </div>
          <div className="rule-row">
            <span><span className="field-label">Joker</span><span className="field-hint">Anzahl im Spiel</span></span>
            <Stepper label="Joker" value={rules.jokerCount} min={0} max={lim.jokerCount[1]} onChange={(v) => set('jokerCount', v)} />
          </div>
          <div className="rule-row">
            <span><span className="field-label">Jokerwert</span><span className="field-hint">Strafpunkte, wenn er am Ende auf der Bank liegt</span></span>
            <Stepper label="Jokerwert" value={rules.jokerValue} min={0} max={lim.jokerValue[1]} step={5} unit="P." onChange={(v) => set('jokerValue', v)} />
          </div>
          <div className="rule-row">
            <span><span className="field-label">Zeit pro Zug</span><span className="field-hint">0 = ohne Zeitlimit</span></span>
            <Stepper label="Zeit pro Zug" value={rules.turnSeconds} min={0} max={lim.turnSeconds[1]} step={15} unit="s" onChange={(v) => set('turnSeconds', v)} />
          </div>
          {rules.turnSeconds > 0 && (
            <>
              <div className="rule-row">
                <span><span className="field-label">Bei Zeitablauf ziehen</span><span className="field-hint">Steine aus dem Beutel</span></span>
                <Stepper label="Bei Zeitablauf ziehen" value={rules.timeoutDraw} min={0} max={lim.timeoutDraw[1]} onChange={(v) => set('timeoutDraw', v)} />
              </div>
              <div className="rule-row">
                <span><span className="field-label">Strafe bei Zeitablauf</span><span className="field-hint">zusätzliche Strafsteine</span></span>
                <Stepper label="Strafe bei Zeitablauf" value={rules.timeoutPenalty} min={0} max={lim.timeoutPenalty[1]} onChange={(v) => set('timeoutPenalty', v)} />
              </div>
            </>
          )}
          <div className="rule-row">
            <span><span className="field-label">Strafe für ungültigen Zug</span><span className="field-hint">0 = ungültige Züge werden nur abgelehnt</span></span>
            <Stepper label="Strafe für ungültigen Zug" value={rules.invalidPenalty} min={0} max={lim.invalidPenalty[1]} onChange={(v) => set('invalidPenalty', v)} />
          </div>
        </div>
        <Toggle label="Ziehen beendet den Zug" hint="Aus: Nach dem Ziehen darf man noch legen." checked={rules.drawEndsTurn} onChange={(v) => set('drawEndsTurn', v)} />
        <Toggle label="Schrittweise rückgängig" hint="Den ganzen Zug zurücksetzen geht immer." checked={rules.allowUndo} onChange={(v) => set('allowUndo', v)} />
        <Toggle label="Reihen über 13 hinaus" hint="Erlaubt 12-13-1 oder 13-1-2. Jede Zahl höchstens einmal, also höchstens 13 Steine." checked={rules.allowWrap} onChange={(v) => set('allowWrap', v)} />
        <Field label="Eigene Hausregeln (Notiz für alle)" hint={`${rules.note.length}/${NOTE_MAX} Zeichen`}>
          <textarea className="input" rows={3} maxLength={NOTE_MAX} value={rules.note} onChange={(e) => set('note', e.target.value)} placeholder="z. B. Wer verliert, mischt die nächste Runde." />
        </Field>
      </fieldset>
      {ro ? (
        <button className="btn primary block" onClick={() => navigate(`/regeln/${duplicateProfile(original.id).id}`)}>Als eigenes Profil kopieren</button>
      ) : (
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => { setRules({ ...DEFAULT_RULES, note: rules.note }); setSaved(false); }}>Standard</button>
          <button className="btn primary" onClick={save} disabled={!name.trim()}>{saved ? 'Gespeichert ✓' : 'Speichern'}</button>
        </div>
      )}
    </Screen>
  );
}
