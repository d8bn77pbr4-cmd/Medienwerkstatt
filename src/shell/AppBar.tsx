import { useLocation, useNavigate } from 'react-router-dom';
import { APP_LABELS, type AppId, type ProjectApp } from '../domain/projects';
import { appFilterOf, latestOfApp, navOf } from '../features/werkstatt/projectList';
import { useApp } from '../state/appStore';
import { useBild } from '../state/bildStore';
import { useMotion } from '../state/motionStore';
import { useProject } from '../state/projectStore';

const SOON: Record<'ton', string> = {
  ton: 'Ton kommt bald: Wellenform, Mischen und Rauschminderung, wie in Audition.',
};
const APPS: AppId[] = ['schnitt', 'bild', 'motion', 'ton'];

/**
 * App-Leiste der Werkstatt (Segmentsteuerung in der Kopfleiste): Schnitt, Bild, Motion und Ton („Bald“). Ein Programm wählen
 * öffnet sein zuletzt geöffnetes Projekt, ohne Projekt die Übersicht mit diesem Filter. Nie animiert (Werkzeugwechsel).
 */
export function AppBar() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const state = useApp((s) => s.state);
  const bildOpen = useBild((s) => s.project !== null);
  const motionOpen = useMotion((s) => s.project !== null);
  const schnittOpen = useProject((s) => s.target !== null);
  let current: ProjectApp | null = null;
  if (pathname === '/') current = bildOpen ? 'bild' : motionOpen ? 'motion' : schnittOpen ? 'schnitt' : null;
  else if (pathname.startsWith('/projekte')) {
    const f = appFilterOf(new URLSearchParams(search).get('app'));
    current = f === 'alle' ? null : f;
  }

  const go = (app: ProjectApp) => {
    if (app === current && pathname === '/') return;
    const latest = state ? latestOfApp(state, app) : null;
    if (latest) navigate('/', { state: navOf(latest) });
    else navigate(`/projekte?app=${app}`);
  };

  return (
    <div className="appbar" role="group" aria-label="Programme der Werkstatt">
      {APPS.map((a) =>
        a === 'ton' ? (
          <button key={a} type="button" className="appbar-item is-soon" aria-disabled="true" aria-describedby={`appbar-${a}`} title={SOON[a]}>
            {APP_LABELS[a]} <span className="appbar-soon">Bald</span>
            <span id={`appbar-${a}`} className="sr-only">
              {SOON[a]}
            </span>
          </button>
        ) : (
          <button key={a} type="button" className="appbar-item" aria-pressed={current === a} onClick={() => go(a)}>
            {APP_LABELS[a]}
          </button>
        ),
      )}
    </div>
  );
}
