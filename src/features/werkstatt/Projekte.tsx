import { Pencil, Plus } from 'lucide-react';
import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MOTION_TEMPLATES, checkMotionSize, motionSizeLabel, setupOf, templateLabel as motionTemplateLabel } from '../../domain/motion/doc';
import { BACKGROUND_LABELS, BILD_TEMPLATES, bildSizeLabel, checkBildSize, templateLabel } from '../../domain/bild/templates';
import { BILD_BACKGROUNDS, type BildBackground } from '../../domain/bild/types';
import { APP_LABELS, PROJECT_FORMATS, PROJECT_NAME_MAX, appOf, checkProjectName, formatLabel, type FreeProject, type ProjectApp } from '../../domain/projects';
import { useApp } from '../../state/appStore';
import { useNow } from '../../state/useNow';
import { Sheet } from '../../shell/Sheet';
import { formatDeadline } from '../auftraege/format';
import { StatusBadge } from '../auftraege/StatusBadge';
import { useStatusOf } from '../auftraege/useStatus';
import { appFilterOf, filterEntries, navOf, openedText, projectEntries, type AppFilter, type ProjectEntry } from './projectList';
import '../auftraege/auftraege.css';
import './projekte.css';
import './workspace.css';

/** Enter in einem Eingabefeld (auch Optionsfeld) schickt das Formular ab – ohne `requestSubmit` (fehlt in Safari 15). */
function enterSubmits(submit: () => void) {
  return (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    if ((e.target as HTMLElement).tagName !== 'INPUT') return;
    e.preventDefault();
    submit();
  };
}

function NameField({ id, value, error, onChange }: { id: string; value: string; error: string | null; onChange(v: string): void }) {
  return (
    <div className="field">
      <label htmlFor={id}>Name</label>
      <input
        id={id}
        type="text"
        data-autofocus
        autoComplete="off"
        maxLength={PROJECT_NAME_MAX}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <p id={`${id}-err`} className="ws-warn" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const APP_HINTS: Record<ProjectApp, string> = {
  schnitt: 'Videos schneiden: Clips, Timeline, Ton, Farbe, Export.',
  bild: 'Bilder gestalten: Ebenen, Pinsel, Text, Formen, Export als PNG oder JPG.',
  motion: 'Animieren: Komposition mit Text, Formen und Bildern, Keyframes, Rendern als MP4 oder ProRes.',
  ton: 'Ton bearbeiten: Wellenform, Schneiden, Effekte, Lautheit, Export als WAV oder M4A.',
};
const CUSTOM = 'eigene';

/** Zahl aus einem Eingabefeld (leer/ungültig = NaN). */
const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')));

/**
 * „Neues Projekt“: zuerst das Programm (Schnitt oder Bild), dann Name und die Einstellungen des Programms – Schnitt: Format;
 * Bild: Vorlage oder eigene Größe mit Auflösung und Hintergrund. Enter legt an, Esc bricht ab.
 */
function NewProjectSheet({ initialApp, onClose, onCreated }: { initialApp: ProjectApp; onClose(): void; onCreated(p: FreeProject): void }) {
  const create = useApp((s) => s.createProject);
  const createBild = useApp((s) => s.createBildProject);
  const createMotion = useApp((s) => s.createMotionProject);
  const createTon = useApp((s) => s.createTonProject);
  const [app, setApp] = useState<ProjectApp>(initialApp);
  const [name, setName] = useState('');
  const [formatId, setFormatId] = useState(PROJECT_FORMATS[0].id);
  const [templateId, setTemplateId] = useState(BILD_TEMPLATES[0].id);
  const [custom, setCustom] = useState({ width: '1920', height: '1080', ppi: '72' });
  const [background, setBackground] = useState<BildBackground>('white');
  const [motionTpl, setMotionTpl] = useState(MOTION_TEMPLATES[0].id);
  const [motionCustom, setMotionCustom] = useState({ width: '1920', height: '1080', fps: '25', seconds: '5' });
  const [motionBg, setMotionBg] = useState<'color' | 'transparent'>('color');
  const [motionColor, setMotionColor] = useState('#000000');
  const [error, setError] = useState<string | null>(null);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const submit = () => {
    const check = checkProjectName(name);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (app === 'schnitt') {
      const format = (PROJECT_FORMATS.find((f) => f.id === formatId) ?? PROJECT_FORMATS[0]).format;
      const p = create(check.name, format);
      if (p) onCreated(p);
      return;
    }
    if (app === 'ton') {
      const p = createTon(check.name);
      if (p) onCreated(p);
      return;
    }
    if (app === 'motion') {
      const t = MOTION_TEMPLATES.find((x) => x.id === motionTpl);
      const bg = motionBg === 'transparent' ? null : motionColor;
      const setup = t
        ? setupOf(t, bg)
        : { width: num(motionCustom.width), height: num(motionCustom.height), fps: num(motionCustom.fps), durationFrames: Math.round(num(motionCustom.seconds) * num(motionCustom.fps)), background: bg };
      const ok = t ? ({ ok: true } as const) : checkMotionSize(setup.width, setup.height, setup.fps, num(motionCustom.seconds));
      if (!ok.ok) {
        setSizeError(ok.error);
        return;
      }
      const p = createMotion(check.name, setup);
      if (p) onCreated(p);
      return;
    }
    const t = BILD_TEMPLATES.find((x) => x.id === templateId);
    const size = t ? { width: t.width, height: t.height, ppi: t.ppi } : { width: num(custom.width), height: num(custom.height), ppi: num(custom.ppi) };
    const ok = checkBildSize(size.width, size.height, size.ppi);
    if (!ok.ok) {
      setSizeError(ok.error);
      return;
    }
    const p = createBild(check.name, { ...size, background });
    if (p) onCreated(p);
  };
  const setSize = (k: keyof typeof custom, v: string) => {
    setCustom((c) => ({ ...c, [k]: v }));
    if (sizeError) setSizeError(null);
  };
  return (
    <Sheet
      id="neu-h"
      title="Neues Projekt"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="neu-form" className="btn btn-primary">
            Anlegen
          </button>
        </>
      }
    >
      <form
        id="neu-form"
        noValidate
        onKeyDown={enterSubmits(submit)}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset className="proj-apps">
          <legend>Programm</legend>
          {(['schnitt', 'bild', 'motion', 'ton'] as const).map((a) => (
            <label key={a} className={`proj-app-choice${app === a ? ' is-checked' : ''}`}>
              <input type="radio" name="neu-app" value={a} checked={app === a} aria-labelledby={`neu-app-${a}-name`} aria-describedby={`neu-app-${a}`} onChange={() => setApp(a)} />
              <span id={`neu-app-${a}-name`} className="proj-app-name">
                {APP_LABELS[a]}
              </span>
              <span id={`neu-app-${a}`} className="proj-app-hint">
                {APP_HINTS[a]}
              </span>
            </label>
          ))}
        </fieldset>
        <NameField
          id="neu-name"
          value={name}
          error={error}
          onChange={(v) => {
            setName(v);
            if (error) setError(null);
          }}
        />
        {app === 'schnitt' ? (
          <fieldset className="proj-formats">
            <legend>Format</legend>
            {PROJECT_FORMATS.map((f) => (
              <label key={f.id} className="proj-format">
                <input type="radio" name="neu-format" value={f.id} checked={formatId === f.id} onChange={() => setFormatId(f.id)} />
                <span>{f.label}</span>
              </label>
            ))}
          </fieldset>
        ) : app === 'ton' ? null : app === 'motion' ? (
          <>
            <fieldset className="proj-formats">
              <legend>Vorlage</legend>
              {MOTION_TEMPLATES.map((t) => (
                <label key={t.id} className="proj-format">
                  <input type="radio" name="neu-komposition" value={t.id} checked={motionTpl === t.id} onChange={() => setMotionTpl(t.id)} />
                  <span>{motionTemplateLabel(t)}</span>
                </label>
              ))}
              <label className="proj-format">
                <input type="radio" name="neu-komposition" value={CUSTOM} checked={motionTpl === CUSTOM} onChange={() => setMotionTpl(CUSTOM)} />
                <span>Eigene Größe</span>
              </label>
            </fieldset>
            {motionTpl === CUSTOM && (
              <div className="proj-size">
                {(
                  [
                    ['width', 'Breite (px)', 'm-breite'],
                    ['height', 'Höhe (px)', 'm-hoehe'],
                    ['fps', 'Bildrate (fps)', 'm-fps'],
                    ['seconds', 'Länge (s)', 'm-laenge'],
                  ] as const
                ).map(([k, label, id]) => (
                  <div className="field" key={k}>
                    <label htmlFor={id}>{label}</label>
                    <input id={id} type="number" min={1} step={k === 'seconds' ? 0.5 : 1} value={motionCustom[k]} aria-invalid={sizeError ? true : undefined} onChange={(e) => { setMotionCustom((c) => ({ ...c, [k]: e.target.value })); if (sizeError) setSizeError(null); }} />
                  </div>
                ))}
              </div>
            )}
            {sizeError && (
              <p className="ws-warn" role="alert">
                {sizeError}
              </p>
            )}
            <fieldset className="proj-formats proj-bg">
              <legend>Hintergrund</legend>
              <label className="proj-format">
                <input type="radio" name="neu-m-hintergrund" value="color" checked={motionBg === 'color'} onChange={() => setMotionBg('color')} />
                <span>Farbe</span>
                <input type="color" aria-label="Hintergrundfarbe" value={motionColor} onChange={(e) => { setMotionColor(e.target.value); setMotionBg('color'); }} />
              </label>
              <label className="proj-format">
                <input type="radio" name="neu-m-hintergrund" value="transparent" checked={motionBg === 'transparent'} onChange={() => setMotionBg('transparent')} />
                <span className="proj-swatch is-transparent" aria-hidden="true" />
                <span>Transparent</span>
              </label>
            </fieldset>
          </>
        ) : (
          <>
            <fieldset className="proj-formats">
              <legend>Vorlage</legend>
              {BILD_TEMPLATES.map((t) => (
                <label key={t.id} className="proj-format">
                  <input type="radio" name="neu-vorlage" value={t.id} checked={templateId === t.id} onChange={() => setTemplateId(t.id)} />
                  <span>{templateLabel(t)}</span>
                </label>
              ))}
              <label className="proj-format">
                <input type="radio" name="neu-vorlage" value={CUSTOM} checked={templateId === CUSTOM} onChange={() => setTemplateId(CUSTOM)} />
                <span>Eigene Größe</span>
              </label>
            </fieldset>
            {templateId === CUSTOM && (
              <div className="proj-size">
                <div className="field">
                  <label htmlFor="neu-breite">Breite (px)</label>
                  <input id="neu-breite" type="number" min={1} max={8000} step={1} value={custom.width} onChange={(e) => setSize('width', e.target.value)} aria-invalid={sizeError ? true : undefined} />
                </div>
                <div className="field">
                  <label htmlFor="neu-hoehe">Höhe (px)</label>
                  <input id="neu-hoehe" type="number" min={1} max={8000} step={1} value={custom.height} onChange={(e) => setSize('height', e.target.value)} aria-invalid={sizeError ? true : undefined} />
                </div>
                <div className="field">
                  <label htmlFor="neu-ppi">Auflösung (ppi)</label>
                  <input id="neu-ppi" type="number" min={1} max={1200} step={1} value={custom.ppi} onChange={(e) => setSize('ppi', e.target.value)} aria-invalid={sizeError ? true : undefined} />
                </div>
              </div>
            )}
            {sizeError && (
              <p className="ws-warn" role="alert">
                {sizeError}
              </p>
            )}
            <fieldset className="proj-formats proj-bg">
              <legend>Hintergrund</legend>
              {BILD_BACKGROUNDS.map((b) => (
                <label key={b} className="proj-format">
                  <input type="radio" name="neu-hintergrund" value={b} checked={background === b} onChange={() => setBackground(b)} />
                  <span className={`proj-swatch is-${b}`} aria-hidden="true" />
                  <span>{BACKGROUND_LABELS[b]}</span>
                </label>
              ))}
            </fieldset>
          </>
        )}
      </form>
    </Sheet>
  );
}

/** Anzeigenamen eines freien Projekts ändern (der Ordner bleibt gleich). */
function RenameSheet({ project, onClose }: { project: FreeProject; onClose(): void }) {
  const rename = useApp((s) => s.renameProject);
  const [name, setName] = useState(project.name);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const check = checkProjectName(name);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (rename(project.id, check.name)) onClose();
  };
  return (
    <Sheet
      id="umbenennen-h"
      title="Projekt umbenennen"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="umbenennen-form" className="btn btn-primary">
            Umbenennen
          </button>
        </>
      }
    >
      <form
        id="umbenennen-form"
        noValidate
        onKeyDown={enterSubmits(submit)}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          submit();
        }}
      >
        <NameField
          id="umbenennen-name"
          value={name}
          error={error}
          onChange={(v) => {
            setName(v);
            if (error) setError(null);
          }}
        />
        <p className="muted proj-hint">Der Ordner auf deinem Mac behält seinen Namen.</p>
      </form>
    </Sheet>
  );
}

type StatusOf = ReturnType<typeof useStatusOf>;

/** Marke des Programms: Text mit Rahmen (nie nur Farbe). */
function AppBadge({ app }: { app: ProjectApp }) {
  return <span className={`proj-app is-${app}`}>{APP_LABELS[app]}</span>;
}

const FILTERS: { id: AppFilter; label: string }[] = [
  { id: 'alle', label: 'Alle' },
  { id: 'schnitt', label: 'Schnitt' },
  { id: 'bild', label: 'Bild' },
  { id: 'motion', label: 'Motion' },
  { id: 'ton', label: 'Ton' },
];

function EntryRow({ e, now, statusOf, onOpen, onRename }: { e: ProjectEntry; now: number; statusOf: StatusOf; onOpen(): void; onRename?(): void }) {
  if (e.kind === 'free') {
    const p = e.project;
    return (
      <li className="proj-row">
        <button type="button" className="proj-open pressable" onClick={onOpen}>
          <span className="proj-main">
            <span className="proj-name">{p.name}</span>
            <span className="proj-meta">
              {p.app === 'bild' ? bildSizeLabel(p.bild) : p.app === 'motion' ? motionSizeLabel(p.motion) : p.app === 'ton' ? 'Audio' : formatLabel(p.format)} · {openedText(p.openedAt, now)}
            </span>
          </span>
          <span className="proj-side">
            <AppBadge app={appOf(p)} />
          </span>
        </button>
        <button type="button" className="icon-btn proj-rename" aria-label={`„${p.name}“ umbenennen`} title="Umbenennen" onClick={onRename}>
          <Pencil aria-hidden="true" />
        </button>
      </li>
    );
  }
  const a = e.assignment;
  const { status, countdown } = statusOf(a);
  return (
    <li className="proj-row">
      <button type="button" className="proj-open pressable" onClick={onOpen}>
        <span className="proj-main">
          <span className="proj-badge">Auftrag #{a.number}</span>
          <span className="proj-name">{a.title}</span>
          <span className="proj-meta">
            {a.client.name}
            {a.status === 'open' && <> · Frist {formatDeadline(a.deadline)}</>}
          </span>
        </span>
        <span className="proj-side">
          <AppBadge app="schnitt" />
          <StatusBadge status={status} />
          {countdown && <span className={`countdown${countdown.late ? ' is-late' : ''}`}>{countdown.text}</span>}
        </span>
      </button>
      {/* Platz des Umbenennen-Knopfs freier Projekte: alle Zeilen enden bündig. */}
      <span className="proj-rename-slot" aria-hidden="true" />
    </li>
  );
}

/** Projektübersicht `/projekte`: alle freien Projekte und Auftragsprojekte, Filter nach Programm, „Neues Projekt“. Immer dunkel wie die Werkstatt. */
export function Projekte() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const state = useApp((s) => s.state);
  const ready = useApp((s) => s.ready);
  const now = useNow();
  const statusOf = useStatusOf();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<FreeProject | null>(null);
  const filter = appFilterOf(params.get('app'));
  const all = useMemo(() => (state ? projectEntries(state) : []), [state]);
  const entries = useMemo(() => filterEntries(all, filter), [all, filter]);

  const setFilter = (f: AppFilter) => {
    const next = new URLSearchParams(params);
    if (f === 'alle') next.delete('app');
    else next.set('app', f);
    setParams(next, { replace: true });
  };
  const open = (e: ProjectEntry) => navigate('/', { state: navOf(e) });
  const newButton = (
    <button type="button" className="btn btn-primary pressable" onClick={() => setCreating(true)}>
      <Plus aria-hidden="true" /> Neues Projekt
    </button>
  );

  return (
    <main className="main werkstatt">
      <div className="werkstatt-page proj-page">
        <p className="page-kicker">Werkstatt</p>
        <div className="proj-head">
          <div>
            <h1>Projekte</h1>
            <p className="page-lead">Schneide und gestalte, was du willst – eigene Projekte gehen immer. Aufträge kommen einfach dazu.</p>
          </div>
          {ready && all.length > 0 && newButton}
        </div>

        {!ready ? (
          <p className="muted proj-loading">Wird geladen …</p>
        ) : all.length === 0 ? (
          <section className="proj-empty" aria-labelledby="proj-empty-h">
            <h2 id="proj-empty-h">Noch keine Projekte</h2>
            <p className="muted">Leg dein erstes Projekt an: einen Film im Schnitt oder ein Bild. Ganz ohne Auftrag und ohne Frist.</p>
            {newButton}
          </section>
        ) : (
          <section aria-labelledby="proj-list-h">
            <div className="proj-list-bar">
              <h2 id="proj-list-h" className="proj-list-h">
                Zuletzt geöffnet
              </h2>
              <div className="proj-filter" role="group" aria-label="Nach Programm filtern">
                {FILTERS.map((f) => (
                  <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            {entries.length === 0 ? (
              <div className="proj-empty proj-empty-filter">
                <p className="muted">{filter === 'bild' ? 'Noch kein Bild-Projekt. Leg eins an – etwa ein YouTube-Thumbnail oder ein Plakat.' : filter === 'motion' ? 'Noch kein Motion-Projekt. Leg eins an – etwa eine Bauchbinde oder ein Intro.' : filter === 'ton' ? 'Noch kein Ton-Projekt. Leg eins an – etwa für ein Interview oder einen Podcast.' : 'Noch kein Schnitt-Projekt.'}</p>
                {newButton}
              </div>
            ) : (
              <ul className="proj-list" role="list">
                {entries.map((e) => (
                  <EntryRow
                    key={e.kind === 'free' ? e.project.id : e.assignment.id}
                    e={e}
                    now={now}
                    statusOf={statusOf}
                    onOpen={() => open(e)}
                    onRename={e.kind === 'free' ? () => setRenaming(e.project) : undefined}
                  />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      {creating && (
        <NewProjectSheet
          initialApp={filter === 'bild' || filter === 'motion' || filter === 'ton' ? filter : 'schnitt'}
          onClose={() => setCreating(false)}
          onCreated={(p) => {
            setCreating(false);
            navigate('/', { state: { projectId: p.id } });
          }}
        />
      )}
      {renaming && <RenameSheet project={renaming} onClose={() => setRenaming(null)} />}
    </main>
  );
}
