import { usePath } from './router.ts';
import { CODE_RE } from '../shared/protocol.ts';
import { Home, CreateScreen } from './screens/Home.tsx';
import { RoomScreen } from './screens/RoomScreen.tsx';
import { RulesList, RuleEditor } from './screens/Rules.tsx';
import { HelpScreen, SettingsScreen } from './screens/Info.tsx';
import { NotFound } from './ui/common.tsx';

export function App() {
  const path = usePath().replace(/\/+$/, '') || '/';
  let screen: React.ReactNode;
  let m: RegExpMatchArray | null;
  if (path === '/') screen = <Home />;
  else if (path === '/neu') screen = <CreateScreen />;
  else if ((m = path.match(/^\/r\/([A-Za-z0-9]{6})$/)) && CODE_RE.test(m[1].toUpperCase())) {
    const code = m[1].toUpperCase();
    screen = <RoomScreen key={code} code={code} />;
  } else if (path === '/regeln') screen = <RulesList />;
  else if ((m = path.match(/^\/regeln\/([\w-]+)$/))) screen = <RuleEditor key={m[1]} id={m[1]} />;
  else if (path === '/einstellungen') screen = <SettingsScreen />;
  else if (path === '/anleitung') screen = <HelpScreen />;
  else screen = <NotFound />;
  return (
    <div className="app" key={path.startsWith('/r/') ? 'room' : path}>
      {screen}
    </div>
  );
}
