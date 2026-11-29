import type { AppState } from '../../backend/types';
import { appOf, APP_LABELS } from '../../domain/projects';
import { projectEntries } from '../werkstatt/projectList';

/** Ein Projekt, mit dem sich eine Recherche verknüpfen lässt (freies Projekt oder Auftragsprojekt). */
export type ProjectOption = { id: string; name: string; appLabel: string; nav: { projectId: string } | { assignmentId: string } };

/** Alle verknüpfbaren Projekte (Reihenfolge wie die Projektübersicht). Die ID ist die des freien Projekts bzw. des Auftrags. */
export function projectOptions(state: AppState): ProjectOption[] {
  return projectEntries(state).map((e) =>
    e.kind === 'free'
      ? { id: e.project.id, name: e.project.name, appLabel: APP_LABELS[appOf(e.project)], nav: { projectId: e.project.id } }
      : { id: e.assignment.id, name: `Auftrag #${e.assignment.number}: ${e.assignment.title}`, appLabel: APP_LABELS.schnitt, nav: { assignmentId: e.assignment.id } },
  );
}
