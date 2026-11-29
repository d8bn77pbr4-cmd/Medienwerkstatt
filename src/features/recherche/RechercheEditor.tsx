import { Check, CircleAlert, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getBackend } from '../../backend';
import { RESEARCH_TEMPLATES, type ResearchDoc, type SourceStatus } from '../../domain/chef/research';
import { RESEARCH_TITLE_MAX, templateLabelOf, type ResearchDocEntry } from '../../domain/researchDocs';
import { researchKey, useApp } from '../../state/appStore';
import { Sheet } from '../../shell/Sheet';
import { ResearchFields } from '../auftraege/ResearchForm';
import { projectOptions } from './links';
import '../auftraege/auftraege.css';
import './recherche.css';

const validUrl = (s: string) => /^https?:\/\/\S+$/.test(s.trim());

const STATUS_TEXT: Record<SourceStatus, string> = {
  ok: 'Link erreichbar',
  notFound: 'Seite nicht gefunden',
  unreachable: 'Nicht erreichbar (kein Netz oder gesperrt)',
};

/** Quellenliste mit „Links prüfen“ (höchstens sechs Adressen, nur die eingetragenen werden aufgerufen). */
function Sources({ sources, onChange }: { sources: string[]; onChange(next: string[]): void }) {
  const [results, setResults] = useState<Record<string, SourceStatus>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const urls = sources.map((s) => s.trim()).filter(validUrl);
  const check = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const out = await getBackend().checkUrls(urls);
      setResults(Object.fromEntries(out.map((r) => [r.url.trim(), r.result])));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <fieldset className="sources">
      <legend>Quellen</legend>
      <p className="muted">Trag Links mit https://… ein. „Links prüfen“ ruft nur diese Adressen kurz online auf, höchstens sechs auf einmal.</p>
      {sources.map((s, i) => {
        const r = results[s.trim()];
        return (
          <div key={i} className="rs-source">
            <div className="source-row">
              <label className="sr-only" htmlFor={`rs-src-${i}`}>
                Quelle {i + 1}
              </label>
              <input
                id={`rs-src-${i}`}
                type="url"
                inputMode="url"
                placeholder="https://…"
                value={s}
                aria-invalid={s.trim() !== '' && !validUrl(s)}
                aria-describedby={r ? `rs-src-${i}-s` : undefined}
                onChange={(e) => onChange(sources.map((x, j) => (j === i ? e.target.value : x)))}
              />
              <button type="button" className="icon-btn pressable" aria-label={`Quelle ${i + 1} entfernen`} onClick={() => onChange(sources.filter((_, j) => j !== i))}>
                <X aria-hidden="true" />
              </button>
            </div>
            {r && (
              <span id={`rs-src-${i}-s`} className={`rs-status is-${r}`}>
                {r === 'ok' ? <Check aria-hidden="true" /> : <CircleAlert aria-hidden="true" />} {STATUS_TEXT[r]}
              </span>
            )}
          </div>
        );
      })}
      <div className="rs-source-actions">
        <button type="button" className="btn pressable" onClick={() => onChange([...sources, ''])}>
          <Plus aria-hidden="true" /> Quelle hinzufügen
        </button>
        <button type="button" className="btn pressable" disabled={busy || urls.length === 0} onClick={() => void check()}>
          {busy ? 'Prüfe …' : 'Links prüfen'}
        </button>
      </div>
      <p className="rs-live muted" role="status">
        {failed ? 'Die Prüfung ging nicht. Versuch es gleich noch einmal.' : ''}
      </p>
    </fieldset>
  );
}

function LinkSheet({ doc, onClose }: { doc: ResearchDocEntry; onClose(): void }) {
  const state = useApp((s) => s.state);
  const link = useApp((s) => s.linkResearchDoc);
  const unlink = useApp((s) => s.unlinkResearchDoc);
  const options = state ? projectOptions(state) : [];
  return (
    <Sheet
      id="rs-link-h"
      title="Mit Projekten verknüpfen"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Fertig
        </button>
      }
    >
      {options.length === 0 ? (
        <p className="muted">Du hast noch kein Projekt. Leg in der Werkstatt eins an, dann kannst du es hier verknüpfen.</p>
      ) : (
        <ul className="plain-list" role="list">
          {options.map((o, i) => (
            <li key={o.id}>
              <label className="rs-template">
                <input
                  type="checkbox"
                  data-autofocus={i === 0 ? true : undefined}
                  checked={doc.linkedProjectIds.includes(o.id)}
                  onChange={(e) => (e.target.checked ? link(doc.id, o.id) : unlink(doc.id, o.id))}
                />
                <span>
                  {o.name} <span className="rs-badge">{o.appLabel}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function LinkedProjects({ doc }: { doc: ResearchDocEntry }) {
  const navigate = useNavigate();
  const state = useApp((s) => s.state);
  const unlink = useApp((s) => s.unlinkResearchDoc);
  const [picking, setPicking] = useState(false);
  const options = state ? projectOptions(state) : [];
  const linked = doc.linkedProjectIds.flatMap((id) => options.filter((o) => o.id === id));
  return (
    <section className="rs-linked" aria-labelledby="rs-linked-h">
      <h2 id="rs-linked-h">Verknüpfte Projekte</h2>
      {linked.length === 0 ? (
        <p className="muted">Noch mit keinem Projekt verknüpft.</p>
      ) : (
        <ul className="rs-chips" role="list">
          {linked.map((o) => (
            <li key={o.id} className="rs-chip">
              <span className="rs-chip-name">{o.name}</span>
              <span className="rs-badge">{o.appLabel}</span>
              <button type="button" className="btn btn-small pressable" aria-label={`Öffnen: „${o.name}“`} onClick={() => navigate('/', { state: o.nav })}>
                Öffnen
              </button>
              <button type="button" className="icon-btn pressable" aria-label={`Verknüpfung mit „${o.name}“ lösen`} onClick={() => unlink(doc.id, o.id)}>
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn pressable" onClick={() => setPicking(true)}>
        Verknüpfen …
      </button>
      {picking && <LinkSheet doc={doc} onClose={() => setPicking(false)} />}
    </section>
  );
}

function NotFound({ ready }: { ready: boolean }) {
  return (
    <main className="main">
      <div className="page">
        <p className="page-kicker">Recherche</p>
        <h1>{ready ? 'Recherche nicht gefunden' : 'Recherche'}</h1>
        <p className="page-lead">{ready ? 'Diese Recherche gibt es nicht (mehr).' : 'Wird geladen …'}</p>
        <p className="back-row">
          <Link to="/recherche" className="btn">
            Zur Recherche
          </Link>
        </p>
      </div>
    </main>
  );
}

function FreeDoc({ doc }: { doc: ResearchDocEntry }) {
  const navigate = useNavigate();
  const update = useApp((s) => s.updateResearchDoc);
  const duplicate = useApp((s) => s.duplicateResearchDoc);
  const remove = useApp((s) => s.deleteResearchDoc);
  const [confirming, setConfirming] = useState(false);
  const template = doc.templateId === 'notiz' ? null : RESEARCH_TEMPLATES[doc.templateId];
  const title = doc.title.trim() || 'Ohne Titel';
  return (
    <main className="main">
      <div className="page">
        <p className="page-kicker">
          <Link to="/recherche" className="crumb">
            Recherche
          </Link>{' '}
          · {templateLabelOf(doc.templateId)}
        </p>
        <h1>{title}</h1>
        <p className="page-lead">Änderungen werden automatisch gespeichert.</p>

        <form className="card research-form" onSubmit={(e) => e.preventDefault()} aria-label={`${title} bearbeiten`}>
          <div className="field">
            <label htmlFor="rs-titel">Titel</label>
            <input id="rs-titel" type="text" maxLength={RESEARCH_TITLE_MAX} autoComplete="off" value={doc.title} onChange={(e) => update(doc.id, { title: e.target.value })} />
          </div>
          {template && <ResearchFields template={template} fields={doc.fields} onChange={(key, value) => update(doc.id, { fields: { ...doc.fields, [key]: value } })} />}
          <div className="field">
            <label htmlFor="rs-notizen">Notizen</label>
            <textarea id="rs-notizen" rows={6} value={doc.notes} onChange={(e) => update(doc.id, { notes: e.target.value })} />
          </div>
          <Sources sources={doc.sources} onChange={(sources) => update(doc.id, { sources })} />
        </form>

        <LinkedProjects doc={doc} />

        <div className="actions">
          <button
            type="button"
            className="btn pressable"
            onClick={() => {
              const copy = duplicate(doc.id);
              if (copy) navigate(`/recherche/${copy.id}`);
            }}
          >
            Duplizieren
          </button>
          <button type="button" className="btn pressable" onClick={() => setConfirming(true)}>
            Löschen …
          </button>
          <Link to="/recherche" className="btn">
            Zurück zur Liste
          </Link>
        </div>
      </div>
      {confirming && (
        <Sheet
          id="rs-del-h"
          title="Recherche löschen?"
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button type="button" className="btn" data-autofocus onClick={() => setConfirming(false)}>
                Abbrechen
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  remove(doc.id);
                  navigate('/recherche');
                }}
              >
                Löschen
              </button>
            </>
          }
        >
          <p>„{title}“ wird gelöscht, samt Notizen und Quellen. Das lässt sich nicht rückgängig machen (nur über eine ältere Sicherungsversion).</p>
        </Sheet>
      )}
    </main>
  );
}

/** Entwurf einer Auftrags-Recherche: dieselben Daten wie im Auftrag, hier nur anders erreichbar. Abgegeben wird im Auftrag. */
function AssignmentDoc({ assignmentId, deliverableId }: { assignmentId: string; deliverableId: string }) {
  const ready = useApp((s) => s.ready);
  const assignment = useApp((s) => s.state?.assignments.find((a) => a.id === assignmentId));
  const saved = useApp((s) => s.state?.research[researchKey(assignmentId, deliverableId)]);
  const save = useApp((s) => s.saveResearch);
  const deliverable = assignment?.deliverables.find((d) => d.id === deliverableId && d.kind === 'research');
  const template = deliverable?.researchTemplate ? RESEARCH_TEMPLATES[deliverable.researchTemplate] : null;
  if (!assignment || !deliverable || !template) return <NotFound ready={ready} />;
  const doc: ResearchDoc = saved ?? { templateId: template.id, fields: {}, sources: [] };
  const update = (patch: Partial<ResearchDoc>) => save(assignmentId, deliverableId, { ...doc, ...patch });
  return (
    <main className="main">
      <div className="page">
        <p className="page-kicker">
          <Link to="/recherche" className="crumb">
            Recherche
          </Link>{' '}
          · {template.label} · Auftrag #{assignment.number}
        </p>
        <h1>{deliverable.label}</h1>
        <p className="page-lead">Das ist dein Entwurf zu Auftrag #{assignment.number}. Änderungen werden automatisch gespeichert, abgegeben wird im Auftrag.</p>
        <form className="card research-form" onSubmit={(e) => e.preventDefault()} aria-label={`${template.label} ausfüllen`}>
          <ResearchFields template={template} fields={doc.fields} onChange={(key, value) => update({ fields: { ...doc.fields, [key]: value } })} />
          <Sources sources={doc.sources} onChange={(sources) => update({ sources })} />
        </form>
        <div className="actions">
          <Link to={`/auftraege/${assignment.id}`} className="btn btn-primary">
            Zum Auftrag
          </Link>
          <Link to="/recherche" className="btn">
            Zurück zur Liste
          </Link>
        </div>
      </div>
    </main>
  );
}

/** `/recherche/:id` (freie Recherche) und `/recherche/auftrag/:assignmentId/:deliverableId` (Entwurf eines Auftrags). */
export function RechercheEditor() {
  const { id = '', assignmentId, deliverableId } = useParams();
  const ready = useApp((s) => s.ready);
  const doc = useApp((s) => s.state?.researchDocs?.find((d) => d.id === id));
  if (assignmentId && deliverableId) return <AssignmentDoc assignmentId={assignmentId} deliverableId={deliverableId} />;
  return doc ? <FreeDoc key={doc.id} doc={doc} /> : <NotFound ready={ready} />;
}
