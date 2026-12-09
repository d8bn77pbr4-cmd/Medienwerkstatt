import { useEffect, useState } from 'react';

/** Minimal History-API router. Paths: /, /neu, /r/CODE, /regeln, /regeln/ID, /einstellungen, /anleitung */
export function navigate(path: string, replace = false): void {
  if (path === location.pathname + location.search) return;
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  window.dispatchEvent(new Event('sr:navigate'));
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    window.addEventListener('popstate', update);
    window.addEventListener('sr:navigate', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('sr:navigate', update);
    };
  }, []);
  return path;
}

export function back(fallback = '/'): void {
  navigate(fallback);
}
