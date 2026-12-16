#!/usr/bin/env node
/**
 * Hostable demo without a service worker. Serves the production build (dist/, built with no
 * in-browser mocks) and answers /api with the same MSW handlers the app uses in dev
 * (src/mocks/handlers.ts), run in Node. Works in embedded browsers, private windows and locked-down
 * machines, where the service-worker demo boots to the "Demo data could not start" screen.
 *
 *   npm run demo:serve                         build + serve on :8790
 *   PORT=9000 DEMO_SCENARIO=error npm run demo:serve -- --no-build
 *   Per tab: ?msw=error / ?state=… / ?open=… work (VITE_QA_HOOKS build); --no-qa-hooks for a clean demo.
 *
 * Any host that runs Node can serve it (a VM behind Caddy/nginx: reverse_proxy to this port).
 * Mock data lives in memory: it resets when the server restarts.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getResponse } from 'msw';
import { createServer as createVite } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT ?? 8790);
const API = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/config.json'), 'utf8')).apiBaseUrl ?? '/api';

if (!process.argv.includes('--no-build')) {
  // VITE_QA_HOOKS: ?state= / ?open= / ?msw= work on the demo (auditors and QA open states by URL).
  const r = spawnSync('npm', ['run', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, VITE_QA_HOOKS: process.argv.includes('--no-qa-hooks') ? 'false' : 'true' },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing: run npm run build first (or drop --no-build).');
  process.exit(1);
}

// Vite only loads the TypeScript handlers (aliases, TS); it serves nothing.
const vite = await createVite({
  root: ROOT,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});
const { handlers } = await vite.ssrLoadModule('/src/mocks/handlers.ts');
const scenario = await vite.ssrLoadModule('/src/mocks/scenario.ts');
if (process.env.DEMO_SCENARIO) scenario.setServerScenario(process.env.DEMO_SCENARIO);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

async function answerApi(req, res) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
  const request = new Request(new URL(req.url, `http://${req.headers.host}`), {
    method: req.method,
    headers: Object.entries(req.headers).flatMap(([k, v]) =>
      Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]],
    ),
    body,
  });
  // ?msw=<scenario> in the tab → x-demo-scenario header (src/shared/lib/http.ts); else DEMO_SCENARIO.
  const wanted = req.headers['x-demo-scenario'];
  scenario.setServerScenario(
    typeof wanted === 'string' && scenario.SCENARIOS.includes(wanted) ? wanted : (process.env.DEMO_SCENARIO ?? 'default'),
  );
  const response = await getResponse(handlers, request, { baseUrl: `http://${req.headers.host}` });
  if (!response) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: 'not_found', message: `No mock for ${req.method} ${req.url}` }));
    return;
  }
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(DIST, urlPath);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
    file = path.join(DIST, 'index.html'); // client-side routes: every deep link loads the app
  const ext = path.extname(file);
  res.writeHead(200, {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'cache-control': urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

http
  .createServer((req, res) => {
    const handle = req.url.startsWith(`${API}/`)
      ? answerApi(req, res)
      : Promise.resolve(serveStatic(req, res));
    handle.catch((error) => {
      console.error(error);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 'server', message: 'Mock server error' }));
    });
  })
  .listen(PORT, () => console.log(`demo: http://localhost:${PORT}  (mock API at ${API}, no service worker)`));
