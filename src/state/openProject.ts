import type { Backend } from '../backend/Backend';
import { isBildProject, isMotionProject, isTonProject } from '../domain/projects';
import { useApp } from './appStore';
import { useBild } from './bildStore';
import { useMotion } from './motionStore';
import { useTon } from './tonStore';
import { refOf, targetKey, useProject, type OpenTarget } from './projectStore';

/** Ziel gehört zum Bildprogramm (freies Projekt mit `app: 'bild'`). */
export const isBildTarget = (t: OpenTarget): boolean => t.kind === 'free' && isBildProject(t.project);
/** Ziel gehört zum Motion-Programm (freies Projekt mit `app: 'motion'`). */
export const isMotionTarget = (t: OpenTarget): boolean => t.kind === 'free' && isMotionProject(t.project);

/**
 * Öffnet das Ziel in der Werkstatt – im passenden Programm: Bild-Projekte in `useBild`, Motion-Projekte in `useMotion`, alles andere im Schnitt (`useProject`).
 * Vorher wird das offene Projekt des jeweils anderen Programms gesichert und geschlossen; gelingt das nicht, bleibt es offen
 * (`switchError` dort) und das Ergebnis ist `false`. Merkt sich das Ziel im App-Zustand (`lastOpened`, bei freien Projekten
 * `openedAt`) – nur ein bereitstehendes Projekt zählt.
 */
export async function openTarget(t: OpenTarget, backend?: Backend): Promise<boolean> {
  if (t.kind === 'free' && isTonProject(t.project)) {
    const project = t.project;
    if (!(await useProject.getState().close()) || !(await useBild.getState().close()) || !(await useMotion.getState().close())) return false;
    const ok = await useTon.getState().open(project, backend);
    const s = useTon.getState();
    if (ok && s.status === 'ready' && s.project?.id === project.id) useApp.getState().noteOpened(refOf(t));
    return ok;
  }
  if (t.kind === 'free' && isMotionProject(t.project)) {
    const project = t.project;
    if (!(await useProject.getState().close()) || !(await useBild.getState().close()) || !(await useTon.getState().close())) return false;
    const ok = await useMotion.getState().open(project, backend);
    const s = useMotion.getState();
    if (ok && s.status === 'ready' && s.project?.id === project.id) useApp.getState().noteOpened(refOf(t));
    return ok;
  }
  if (t.kind === 'free' && isBildProject(t.project)) {
    const project = t.project;
    if (!(await useProject.getState().close()) || !(await useMotion.getState().close()) || !(await useTon.getState().close())) return false;
    const ok = await useBild.getState().open(project, backend);
    const s = useBild.getState();
    if (ok && s.status === 'ready' && s.project?.id === project.id) useApp.getState().noteOpened(refOf(t));
    return ok;
  }
  if (!(await useBild.getState().close()) || !(await useMotion.getState().close()) || !(await useTon.getState().close())) return false;
  const ok = await useProject.getState().open(t, backend);
  const s = useProject.getState();
  if (ok && s.status === 'ready' && s.target && targetKey(s.target) === targetKey(t)) useApp.getState().noteOpened(refOf(t));
  return ok;
}
