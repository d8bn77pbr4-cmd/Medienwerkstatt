import type { Backend } from '../backend/Backend';
import { isBildProject } from '../domain/projects';
import { useApp } from './appStore';
import { useBild } from './bildStore';
import { refOf, targetKey, useProject, type OpenTarget } from './projectStore';

/** Ziel gehört zum Bildprogramm (freies Projekt mit `app: 'bild'`). */
export const isBildTarget = (t: OpenTarget): boolean => t.kind === 'free' && isBildProject(t.project);

/**
 * Öffnet das Ziel in der Werkstatt – im passenden Programm: Bild-Projekte in `useBild`, alles andere im Schnitt (`useProject`).
 * Vorher wird das offene Projekt des jeweils anderen Programms gesichert und geschlossen; gelingt das nicht, bleibt es offen
 * (`switchError` dort) und das Ergebnis ist `false`. Merkt sich das Ziel im App-Zustand (`lastOpened`, bei freien Projekten
 * `openedAt`) – nur ein bereitstehendes Projekt zählt.
 */
export async function openTarget(t: OpenTarget, backend?: Backend): Promise<boolean> {
  if (t.kind === 'free' && isBildProject(t.project)) {
    const project = t.project;
    if (!(await useProject.getState().close())) return false;
    const ok = await useBild.getState().open(project, backend);
    const s = useBild.getState();
    if (ok && s.status === 'ready' && s.project?.id === project.id) useApp.getState().noteOpened(refOf(t));
    return ok;
  }
  if (!(await useBild.getState().close())) return false;
  const ok = await useProject.getState().open(t, backend);
  const s = useProject.getState();
  if (ok && s.status === 'ready' && s.target && targetKey(s.target) === targetKey(t)) useApp.getState().noteOpened(refOf(t));
  return ok;
}
