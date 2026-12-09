# DevOps – steinrunde-v2 (2026-12-09)

- Deploy unverändert: `npm run build` → `wrangler deploy` (Account-ID ohne Suffix aus der Umgebung). Live-Version 2026-12-09: Worker-Version d58a9e5f.
- Neue statische Dateien `public/tex/*.webp` (zusammen ~40 KB) im Service-Worker-Precache, damit Offline-Start und Erstanzeige ohne Nachladen gehen.
- Kein Migrationsschritt nötig: Durable Objects migrieren ihren Zustand beim nächsten Laden selbst.
- Rollback: vorherige Worker-Version in Cloudflare wiederherstellen. v1-Code kennt `turn.drawn`/`tablePos` nicht (Verhalten mit v2-Zuständen nicht getestet) – Rollback daher nur, wenn keine Partie läuft, oder betroffene Räume neu starten.
