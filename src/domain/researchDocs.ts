import type { ResearchTemplateId } from './assignments/types';
import { RESEARCH_TEMPLATES } from './chef/research';
import { uuid } from './uuid';

/** Vorlage einer freien Recherche: eine der Auftrags-Vorlagen oder die „Freie Notiz“ (nur Titel, Notizen, Quellen). */
export type ResearchDocTemplate = ResearchTemplateId | 'notiz';

/** Eine Recherche des Recherche-Hubs (ohne Auftrag). Auftrags-Recherchen bleiben in `AppState.research`. */
export type ResearchDocEntry = {
  /** `r-<uuid>` */
  id: string;
  title: string;
  templateId: ResearchDocTemplate;
  fields: Record<string, string>;
  sources: string[];
  notes: string;
  /** IDs freier Projekte (`p-…`) und Auftragsprojekte (Auftrags-ID). */
  linkedProjectIds: string[];
  createdAt: number;
  updatedAt: number;
};

export const NOTE_LABEL = 'Freie Notiz';
export const RESEARCH_TITLE_MAX = 80;

export const templateLabelOf = (t: ResearchDocTemplate): string => (t === 'notiz' ? NOTE_LABEL : (RESEARCH_TEMPLATES[t]?.label ?? NOTE_LABEL));

const FIRST: ResearchDocTemplate[] = ['expose', 'meinung', 'geschichte', 'erklaer', 'drehplan', 'shotlist'];

/** Vorlagen für „Neue Recherche“: zuerst die gängigen, dann die übrigen Auftrags-Vorlagen, die freie Notiz am Ende. */
export const DOC_TEMPLATES: { id: ResearchDocTemplate; label: string }[] = [
  ...[...FIRST, ...(Object.keys(RESEARCH_TEMPLATES) as ResearchTemplateId[]).filter((t) => !FIRST.includes(t)), 'notiz' as const].map((id) => ({ id, label: templateLabelOf(id) })),
];

export function newResearchDoc(templateId: ResearchDocTemplate, now: number): ResearchDocEntry {
  return { id: `r-${uuid()}`, title: templateLabelOf(templateId), templateId, fields: {}, sources: [], notes: '', linkedProjectIds: [], createdAt: now, updatedAt: now };
}

/** Fehlende Felder älterer oder unvollständiger Einträge auffüllen; kaputte Einträge fallen weg. */
export function normalizeResearchDocs(raw: unknown): ResearchDocEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ResearchDocEntry[] = [];
  for (const r of raw as Partial<ResearchDocEntry>[]) {
    if (!r || typeof r.id !== 'string') continue;
    const templateId = r.templateId === 'notiz' || (r.templateId && r.templateId in RESEARCH_TEMPLATES) ? r.templateId : 'notiz';
    out.push({
      id: r.id,
      title: typeof r.title === 'string' ? r.title : templateLabelOf(templateId),
      templateId,
      fields: r.fields && typeof r.fields === 'object' ? r.fields : {},
      sources: Array.isArray(r.sources) ? r.sources.filter((x) => typeof x === 'string') : [],
      notes: typeof r.notes === 'string' ? r.notes : '',
      linkedProjectIds: Array.isArray(r.linkedProjectIds) ? r.linkedProjectIds.filter((x) => typeof x === 'string') : [],
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : 0,
    });
  }
  return out;
}

/** Recherchen, die mit diesem Projekt verknüpft sind (zuletzt geändert zuerst). */
export const docsForProject = (docs: readonly ResearchDocEntry[] | undefined, projectId: string): ResearchDocEntry[] =>
  (docs ?? []).filter((d) => d.linkedProjectIds.includes(projectId)).sort((a, b) => b.updatedAt - a.updatedAt);
