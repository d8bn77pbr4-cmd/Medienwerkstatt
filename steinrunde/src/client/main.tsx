import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { applyPrefs } from './store.ts';
import './styles.css';

applyPrefs();
createRoot(document.getElementById('root')!).render(<App />);
document.getElementById('boot')?.remove();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* the game works without offline support */
    });
  });
}
