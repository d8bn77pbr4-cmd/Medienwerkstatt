import { BookOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { docsForProject, templateLabelOf } from '../../domain/researchDocs';
import { useApp } from '../../state/appStore';
import './recherche.css';

/**
 * „Recherche“ in der Kopfleiste der Werkstatt (Schnitt und Bild): zählt die mit dem Projekt verknüpften Recherchen und
 * öffnet eine kleine Liste zum schnellen Wechsel nach `/recherche/:id`.
 */
export function RechercheButton({ projectId }: { projectId: string }) {
  const docs = useApp((s) => s.state?.researchDocs);
  const linked = docsForProject(docs, projectId);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="rs-pop-root" ref={root}>
      <button ref={button} type="button" className="btn btn-small" aria-expanded={open} aria-controls="rs-pop" onClick={() => setOpen((o) => !o)}>
        <BookOpen aria-hidden="true" /> Recherche
        {linked.length > 0 && <span className="rs-count"> ({linked.length})</span>}
      </button>
      {open && (
        // Werkstatt-Kürzel (Leertaste, Pfeile …) wirken nicht in der Liste.
        <div id="rs-pop" className="rs-pop" role="group" aria-label="Verknüpfte Recherchen" onKeyDown={(e) => e.nativeEvent.stopImmediatePropagation?.()}>
          {linked.length === 0 ? (
            <p className="rs-pop-empty">Zu diesem Projekt gibt es noch keine verknüpfte Recherche.</p>
          ) : (
            <ul role="list">
              {linked.map((d) => (
                <li key={d.id}>
                  <Link to={`/recherche/${d.id}`}>
                    <span className="rs-pop-title">{d.title || 'Ohne Titel'}</span>
                    <span className="rs-pop-meta">{templateLabelOf(d.templateId)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link to="/recherche" className="rs-pop-all">
            Alle Recherchen
          </Link>
        </div>
      )}
    </div>
  );
}
