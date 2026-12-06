#!/usr/bin/env node
// Serve the product surface and the modules it imports, so a page can be opened in a browser while working on it.
// This is not the product server: no data directory, no accounts, no audit log, no writes. `npm start` is the product
// server and refuses to start without a bootstrapped data directory; this exists so a page needs nothing set up.
//
// Usage: node tools/serve-app.mjs [--port 8788] [--host 127.0.0.1]
// Then open http://127.0.0.1:8788/ (which serves web/app/index.html) and use the hash routes, e.g. #/data.
//
// The root is the package root, not web/app, because a page imports modules from ../../src and ../../gen. Every
// response is no-store, so a reload always shows the file on disk.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
const PORT = Number(arg('port', '8788'));
const HOST = arg('host', '127.0.0.1');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.map': 'application/json',
};

http.createServer(async (req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400); res.end('bad request'); return; }
  const relative = normalize(pathname).replace(/^([/\\])+/, '');
  // The app entry is served at its own path, never at "/": a page imports its styles and modules by relative path, so a
  // document at "/" would look for /styles/... and load nothing.
  if (relative === '' || relative === 'app' || relative === 'app/') { res.writeHead(302, { location: '/web/app/index.html' }); res.end(); return; }
  const wanted = relative.endsWith('/') ? relative + 'index.html' : relative;
  const target = resolve(join(ROOT, wanted));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) { res.writeHead(403); res.end('outside the package'); return; }
  try {
    const body = await readFile(target);
    res.writeHead(200, { 'content-type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end('not found: ' + pathname);
  }
}).listen(PORT, HOST, () => {
  console.log(`serving ${ROOT} on http://${HOST}:${PORT}/ (open / for the app, #/data for the data page)`);
});
