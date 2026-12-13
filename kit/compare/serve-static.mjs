#!/usr/bin/env node
/**
 * Serves an existing app's production build (a dist/ folder, e.g. a demo build with an in-browser
 * mock API) with SPA fallback, so it can run next to the rebuild for the side-by-side audit.
 * Copy the build to a scratch folder first — never run anything inside a read-only source folder.
 *   node kit/compare/serve-static.mjs <dist-folder> <port>
 * Local only (127.0.0.1). Pick a port the run owns.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const [dir, portArg] = process.argv.slice(2);
if (!dir || !portArg) {
  console.error('usage: node kit/compare/serve-static.mjs <dist-folder> <port>');
  process.exit(2);
}
const root = path.resolve(dir);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};
http
  .createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(Number(portArg), '127.0.0.1', () => console.log(`existing app: http://localhost:${portArg}`));
