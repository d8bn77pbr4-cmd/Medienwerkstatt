// Builds the app, starts `wrangler dev` with test hooks and runs the protocol and browser tests.
// Usage: npm run test:e2e            (local)
//        npm run test:e2e -- https://… (against a deployed URL: no seeds, reduced checks)
import { spawn, spawnSync } from 'node:child_process';

const remote = process.argv.slice(2).find((a) => a.startsWith('http'));
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit', env: process.env }).status ?? 1;
const node = (file, extra = []) => run(process.execPath, ['--experimental-strip-types', '--no-warnings', file, ...extra]);

if (remote) {
  const code = node('tests/e2e/browser.mjs', [remote, '--no-seed']);
  process.exit(code);
}

if (run('npm', ['run', 'build', '--silent']) !== 0) process.exit(1);
const port = 8799;
const base = `http://localhost:${port}`;
const dev = spawn('npx', ['wrangler', 'dev', '--port', String(port), '--var', 'TEST_HOOKS:1'], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
let log = '';
dev.stdout.on('data', (d) => (log += d));
dev.stderr.on('data', (d) => (log += d));
const stop = () => { try { dev.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);

let up = false;
for (let i = 0; i < 60 && !up; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  up = await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false);
}
if (!up) {
  console.error('wrangler dev did not start:\n' + log.slice(-2000));
  process.exit(1);
}
let failed = node('tests/e2e/protocol.mjs', [base]);
failed ||= node('tests/e2e/browser.mjs', [base]);
failed ||= node('tests/e2e/browser.mjs', [base, '--starter', '1']);
failed ||= node('tests/e2e/v3.mjs', [base]);
stop();
process.exit(failed ? 1 : 0);
