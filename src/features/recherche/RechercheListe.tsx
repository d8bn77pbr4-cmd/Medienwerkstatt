import { Plus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RESEARCH_TEMPLATES } from '../../domain/chef/research';
import { DOC_TEMPLATES, templateLabelOf, type ResearchDocTemplate } from '../../domain/researchDocs';
import { useApp } from '../../state/appStore';
import { Sheet } from '../../shell/Sheet';
import '../auftraege/auftraege.css';
import './recherche.css';

const dateFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

type Row = { key: string; to: string; title: string; template: string; changed: string | null; auftrag: number | null; haystack: string; at: number };

export function NewResearchSheet({ onClose, onCreated }: { onClose(): void; onCreated(id: string): void }) {
  const create = useApp((s) => s.createResearchDoc);
  const [tpl, setTpl] = useState<ResearchDocTemplate>(DOC_TEMPLATES[0].id);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const d = create(tpl);
    if (d) onCreated(d.id);
  };
  return (
    <Sheet
      id="rs-neu-h"
      title="Neue Recherche"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="rs-neu-form" className="btn btn-primary">
            Anlegen
          </button>
        </>
      }
    >
      <form id="rs-neu-form" onSubmit={submit}>
        <fieldset className="rs-templates">
          <legend>Womit fängst du an?</legend>
          {DOC_TEMPLATES.map((t, i) => (
            <label key={t.id} className="rs-template">
              <input type="radio" name="rs-vorlage" value={t.id} data-autofocus={i === 0 ? true : undefined} checked={tpl === t.id} onChange={() => setTpl(t.id)} />
              <span>{t.label}</span>
            </label>
          ))}
        </fieldset>
      </form>
    </Sheet>
  );
}

/** Recherche-Hub `/recherche`: freie Recherchen und die Entwürfe der Auftrags-Recherchen, mit Suche und „Neue Recherche“. */
export function RechercheListe({ lead }: { lead: string }) {
  const navigate = useNavigate();
  const ready = useApp((s) => s.ready);
  const docs = useApp((s) => s.state?.researchDocs);
  const assignments = useApp((s) => s.state?.assignments);
  const drafts = useApp((s) => s.state?.research);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const rows = useMemo(() => {
    const free: Row[] = (docs ?? []).map((d) => ({
      key: d.id,
      to: `/recherche/${d.id}`,
      title: d.title || 'Ohne Titel',
      template: templateLabelOf(d.templateId),
      changed: dateFmt.format(new Date(d.updatedAt)),
      auftrag: null,
      haystack: [d.title, templateLabelOf(d.templateId), d.notes, ...Object.values(d.fields), ...d.sources].join(' '),
      at: d.updatedAt,
    }));
    const assigned: Row[] = [];
    for (const a of assignments ?? []) {
      for (const dl of a.deliverables) {
        if (dl.kind !== 'research' || !dl.researchTemplate) continue;
        const draft = drafts?.[`${a.id}/${dl.id}`];
        const template = RESEARCH_TEMPLATES[dl.researchTemplate].label;
        assigned.push({
          key: `${a.id}/${dl.id}`,
          to: `/recherche/auftrag/${a.id}/${dl.id}`,
          title: dl.label,
          template,
          changed: null,
          auftrag: a.number,
          haystack: [dl.label, template, a.title, ...Object.values(draft?.fields ?? {}), ...(draft?.sources ?? [])].join(' '),
          at: -a.number,
        });
      }
    }
    return [...free.sort((x, y) => y.at - x.at), ...assigned.sort((x, y) => y.at - x.at)];
  }, [docs, assignments, drafts]);

  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.haystack.toLowerCase().includes(q)) : rows;
  const newButton = (
    <button type="button" className="btn btn-primary pressable" onClick={() => setCreating(true)}>
      <Plus aria-hidden="true" /> Neue Recherche
    </button>
  );

  return (
    <main className="main">
      <div className="page">
        <p className="page-kicker">Recherche</p>
        <div className="rs-head">
          <div>
            <h1>Recherche</h1>
            <p className="page-lead">{lead}</p>
          </div>
          {ready && newButton}
        </div>

        {!ready ? (
          <p className="muted">Wird geladen …</p>
        ) : rows.length === 0 ? (
          <section className="rs-empty" aria-labelledby="rs-empty-h">
            <h2 id="rs-empty-h">Noch keine Recherche</h2>
            <p className="muted">Leg eine an, etwa ein Exposé oder eine freie Notiz. Du brauchst dafür keinen Auftrag.</p>
          </section>
        ) : (
          <section aria-labelledby="rs-list-h">
            <h2 id="rs-list-h" className="sr-only">
              Alle Recherchen
            </h2>
            <div className="field rs-search">
              <label htmlFor="rs-suche">Recherchen durchsuchen</label>
              <input id="rs-suche" type="search" autoComplete="off" placeholder="Titel, Vorlage, Text oder Link" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {shown.length === 0 ? (
              <p className="muted">Nichts gefunden zu „{query.trim()}“.</p>
            ) : (
              <ul className="rs-list" role="list">
                {shown.map((r) => (
                  <li key={r.key}>
                    <Link to={r.to} className="auftrag-card pressable">
                      <span className="auftrag-card-main">
                        <span className="auftrag-title">{r.title}</span>
                        <span className="auftrag-meta">
                          {r.template}
                          {r.changed && <> · geändert {r.changed}</>}
                        </span>
                      </span>
                      {r.auftrag !== null && (
                        <span className="auftrag-card-side">
                          <span className="rs-badge">Auftrag #{r.auftrag}</span>
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      {creating && <NewResearchSheet onClose={() => setCreating(false)} onCreated={(id) => navigate(`/recherche/${id}`)} />}
    </main>
  );
}
