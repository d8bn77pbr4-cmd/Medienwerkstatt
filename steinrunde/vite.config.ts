import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const now = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
/** Shown in the footer as „Seitenversion“ (UTC build time). */
const VERSION = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`;

/** Emits sw.js with the list of built files to precache. */
function serviceWorker(): Plugin {
  return {
    name: 'steinrunde-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => /\.(js|css|svg|png|woff2?)$/.test(f)).map((f) => `/${f}`);
      const precache = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.svg', '/tex/wood.webp', '/tex/walnut.webp', ...files];
      const src = readFileSync(new URL('./src/client/sw-template.js', import.meta.url), 'utf8')
        .replace('__VERSION__', VERSION.replace(/\W/g, ''))
        .replace('__PRECACHE__', JSON.stringify([...new Set(precache)]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true } } },
});
