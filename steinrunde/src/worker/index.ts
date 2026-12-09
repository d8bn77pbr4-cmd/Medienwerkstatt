import { Room } from './room.ts';
import { CODE_ALPHABET, CODE_LENGTH, CODE_RE } from '../shared/protocol.ts';

export { Room };

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  /** Only set in local tests: allows a fixed shuffle seed. Never set in production. */
  TEST_HOOKS?: string;
}

const MAX_BODY = 8 * 1024;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** 6 characters from a 32-letter alphabet without 0/O/1/I: about one billion codes. */
function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  let code = '';
  for (const b of bytes) code += CODE_ALPHABET[b & 31];
  return code;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const v = JSON.parse(text || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

function roomStub(env: Env, code: string) {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/health') return json({ ok: true });

  if (url.pathname === '/api/rooms') {
    if (request.method !== 'POST') return json({ error: 'method' }, 405);
    const body = await readJson(request);
    if (!body) return json({ error: 'bad', message: 'Ungültige Anfrage.' }, 400);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newCode();
      const res = await roomStub(env, code).fetch('https://room/create', {
        method: 'POST',
        body: JSON.stringify({ ...body, code }),
      });
      if (res.status !== 409) return res;
    }
    return json({ error: 'busy', message: 'Bitte gleich noch einmal versuchen.' }, 503);
  }

  const m = url.pathname.match(/^\/api\/rooms\/([^/]+)\/(join|info|ws|test)$/);
  if (!m || !CODE_RE.test(m[1])) return json({ error: 'not_found' }, 404);
  const stub = roomStub(env, m[1]);
  switch (m[2]) {
    case 'info':
      return stub.fetch('https://room/info');
    case 'join': {
      if (request.method !== 'POST') return json({ error: 'method' }, 405);
      const body = await readJson(request);
      if (!body) return json({ error: 'bad', message: 'Ungültige Anfrage.' }, 400);
      return stub.fetch('https://room/join', { method: 'POST', body: JSON.stringify(body) });
    }
    case 'ws':
      return stub.fetch(new Request(`https://room/ws${url.search}`, request));
    case 'test':
      // scenario setup for local end-to-end tests only; never available without TEST_HOOKS=1
      if (env.TEST_HOOKS !== '1' || request.method !== 'POST') return json({ error: 'not_found' }, 404);
      return stub.fetch('https://room/test', { method: 'POST', body: await request.text() });
  }
  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (e) {
        console.error('api error', e);
        return json({ error: 'internal', message: 'Interner Fehler.' }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
