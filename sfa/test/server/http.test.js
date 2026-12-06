// Wave 5.1 Phase 2: the web layer. Design review items 11, 12 and 13.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtempSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { connect } from 'node:net';
import { EventEmitter } from 'node:events';
import { startServer, staticPath, sharedPath, parseJsonBody, parseFormBody, readBodyCapped, parseMultipart, parseMultipartBytes } from '../../src/server/http.js';

const root = () => {
  const d = mkdtempSync(join(tmpdir(), 'sfa-web-'));
  writeFileSync(join(d, 'index.html'), '<!doctype html><title>ok</title>');
  writeFileSync(join(d, 'app.js'), 'export const x = 1;');
  writeFileSync(join(d, '.env'), 'SECRET=1');
  mkdirSync(join(d, 'sub')); writeFileSync(join(d, 'sub', 'a.html'), '<p>a</p>');
  mkdirSync(join(d, '.priv')); writeFileSync(join(d, '.priv', 'a.js'), 'export const hidden = 1;');
  symlinkSync('/etc/passwd', join(d, 'escape.html'));
  return d;
};
const boot = async () => {
  const webRoot = root();
  const seen = [];
  const authz = { handle: ({ method, path }) => (path === '/api/boom' ? { status: 500, body: { error: 'x' } } : { status: 200, body: { ok: true, method, path } }) };
  const { server, url } = await startServer({ webRoot, port: 0, authz, log: (l) => seen.push(l) });
  return { server, url, webRoot, seen };
};

test('H-1 the server serves a known file and refuses a dotfile, a traversal and a symlink out of the root', async () => {
  const w = await boot();
  try {
    const ok = await fetch(w.url + '/index.html'); assert.equal(ok.status, 200); assert.match(await ok.text(), /ok/);
    assert.equal((await fetch(w.url + '/.env')).status, 404, 'a dotfile was served');
    assert.equal((await fetch(w.url + '/../package.json')).status, 404, 'a traversal was served');
    assert.equal((await fetch(w.url + '/escape.html')).status, 404, 'a symlink out of the root was served');
    assert.equal((await fetch(w.url + '/nope.html')).status, 404);
  } finally { w.server.close(); }
});

test('H-2 a foreign Host header is refused (DNS rebinding), the exact host and localhost are accepted', async () => {
  const w = await boot();
  try {
    const raw = (hostHeader) => new Promise((res, rej) => {
      const u = new URL(w.url + '/index.html');
      const r = request({ host: u.hostname, port: u.port, path: '/index.html', method: 'GET', headers: { Host: hostHeader } }, (resp) => { resp.resume(); res(resp.statusCode); });
      r.on('error', rej); r.end();
    });
    assert.equal(await raw('attacker.example'), 421, 'a foreign Host header was served');
    assert.equal(await raw('attacker.example:' + new URL(w.url).port), 421, 'a foreign host with the right port was served');
    const good = await fetch(w.url + '/index.html'); assert.equal(good.status, 200);
  } finally { w.server.close(); }
});

test('H-3 a state-changing API request needs a matching Origin and a JSON content type; OPTIONS is refused', async () => {
  const w = await boot();
  try {
    const noOrigin = await fetch(w.url + '/api/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(noOrigin.status, 403, 'a POST with no Origin was accepted');
    const foreign = await fetch(w.url + '/api/x', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
    assert.equal(foreign.status, 403);
    const wrongType = await fetch(w.url + '/api/x', { method: 'POST', headers: { Origin: w.url, 'Content-Type': 'text/plain' }, body: '{}' });
    assert.equal(wrongType.status, 415);
    const good = await fetch(w.url + '/api/x', { method: 'POST', headers: { Origin: w.url, 'Content-Type': 'application/json' }, body: '{"a":1}' });
    assert.equal(good.status, 200);
    const opts = await fetch(w.url + '/api/x', { method: 'OPTIONS' }); assert.equal(opts.status, 405);
  } finally { w.server.close(); }
});

test('H-4 no CORS headers are ever sent, and an oversize body is refused', async () => {
  const w = await boot();
  try {
    const r = await fetch(w.url + '/api/x');
    assert.equal(r.headers.get('access-control-allow-origin'), null, 'a CORS header was sent');
    const big = 'x'.repeat(300 * 1024);
    const over = await fetch(w.url + '/api/x', { method: 'POST', headers: { Origin: w.url, 'Content-Type': 'application/json' }, body: JSON.stringify({ big }) });
    assert.equal(over.status, 413);
  } finally { w.server.close(); }
});

test('H-5 a body is parsed into a null-prototype object and prototype keys are refused', () => {
  const o = parseJsonBody('{"a":1,"b":"two"}');
  assert.equal(Object.getPrototypeOf(o), null);
  assert.equal(o.a, 1);
  for (const bad of ['{"__proto__":{"polluted":1}}', '{"constructor":{"x":1}}', '[1,2]', '"text"', 'not json']) assert.throws(() => parseJsonBody(bad), /forbidden|must be|not JSON/);
  // Round 7: the per-route allowlist this line used to exercise was never passed by any route, so it is gone; what is left is the size
  // cap, the null prototype and the forbidden key names, and the handlers read only the fields they name.
});

test('H-6 the served path resolver refuses encoded traversal and backslashes', () => {
  const d = root();
  for (const p of ['/%2e%2e/package.json', '/..%2fpackage.json', '/sub/..%5c..%5cetc%5cpasswd', '/sub\\a.html']) assert.throws(() => staticPath(d, p), /leaves|forbidden|No such file/);
  assert.doesNotThrow(() => staticPath(d, '/sub/a.html'));
});

test('H-F1 a form body decodes percent and plus encoding into a null-prototype object', () => {
  const b = parseFormBody('id=c1&name=Haddad+Trading&csrf=abc');
  assert.equal(Object.getPrototypeOf(b), null);
  assert.deepEqual({ ...b }, { id: 'c1', name: 'Haddad Trading', csrf: 'abc' });
});
test('H-F2 a form body refuses a prototype key and an oversized body', () => {
  assert.throws(() => parseFormBody('__proto__=x'), /forbidden field/i);
  assert.throws(() => parseFormBody('a=' + 'x'.repeat(300000)), /too large/i);
});
test('H-F3 an empty form body is an empty object, not a crash', () => {
  assert.deepEqual({ ...parseFormBody('') }, {});
});

test('H-DOT a file inside a dot directory is not served', async () => {
  // A security reviewer fetched /.priv/a.js: staticPath checked only the last segment, so a dot directory was a way past the
  // dotfile rule. Every segment is checked now.
  const w = await boot();
  try {
    assert.equal((await fetch(w.url + '/.priv/a.js')).status, 404, 'a dot directory was served');
    assert.equal((await fetch(w.url + '/sub/../.priv/a.js')).status, 404);
  } finally { w.server.close(); }
});

test('H-CRASH-1 a form body that cannot be decoded is a 400, and the server keeps answering', async () => {
  // A security reviewer killed the server with one unauthenticated request: `--data 'a=%'` threw a URIError out of the form parser
  // and nothing caught it. A malformed body is a refusal, not a crash.
  const webRoot = root();
  const adminUi = { handle: () => { throw new Error('never reached'); } };
  const authz = { handle: () => ({ status: 200, body: { ok: true } }) };
  const { server, url } = await startServer({ webRoot, port: 0, authz, adminUi });
  try {
    const r = await fetch(url + '/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=%', signal: AbortSignal.timeout(3000) });
    assert.equal(r.status, 400);
    assert.equal((await fetch(url + '/index.html', { signal: AbortSignal.timeout(3000) })).status, 200, 'the server stopped answering');
  } finally { server.close(); }
});

test('H-CRASH-2 a handler that throws answers 500 and the server keeps answering', async () => {
  const webRoot = root();
  const authz = { handle: () => { throw new TypeError('boom'); } };
  const adminUi = { handle: () => { throw new TypeError('boom'); } };
  const { server, url } = await startServer({ webRoot, port: 0, authz, adminUi });
  try {
    assert.equal((await fetch(url + '/api/clients', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: '{}', signal: AbortSignal.timeout(3000) })).status, 500);
    assert.equal((await fetch(url + '/admin', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=1', signal: AbortSignal.timeout(3000) })).status, 500);
    assert.equal((await fetch(url + '/index.html')).status, 200, 'the server stopped answering');
  } finally { server.close(); }
});

test('H-CRASH-3 the form parser refuses an undecodable body with a 400 rather than throwing a URIError', () => {
  assert.throws(() => parseFormBody('a=%'), (e) => e.status === 400 && /form/i.test(e.message));
  assert.throws(() => parseFormBody('a=%E0%A4%A'), (e) => e.status === 400);
});

test('H-QUERY the admin pages receive the query string, so a confirmation can be shown', async () => {
  // A UX reviewer recorded a decision, was redirected to ?recorded=..., and never saw the banner: http.js handed the admin
  // renderer the path with the query stripped, so the page could not know it had just saved something.
  const webRoot = root();
  const seen = [];
  const adminUi = { handle: ({ path }) => { seen.push(path); return { status: 200, body: 'ok' }; } };
  const authz = { handle: () => ({ status: 200, body: {} }) };
  const { server, url } = await startServer({ webRoot, port: 0, authz, adminUi });
  try {
    await fetch(url + '/admin/clients/acme?recorded=F-1');
    assert.equal(seen.at(-1), '/admin/clients/acme?recorded=F-1');
  } finally { server.close(); }
});

test('H-SRC the browser modules the office pages import are served, and src/server is not', async () => {
  // A UX reviewer opened /office/queue.html under npm start: it imports ../src/*.js, the server served only web/, so about twenty
  // module requests 404'd and the page rendered an empty shell. src/ and gen/ are served read-only; src/server never is.
  const d = mkdtempSync(join(tmpdir(), 'sfa-root-'));
  mkdirSync(join(d, 'web')); writeFileSync(join(d, 'web', 'index.html'), '<!doctype html><title>ok</title>');
  mkdirSync(join(d, 'src', 'office'), { recursive: true }); writeFileSync(join(d, 'src', 'office', 'store.js'), 'export const x = 1;');
  mkdirSync(join(d, 'src', 'server'), { recursive: true }); writeFileSync(join(d, 'src', 'server', 'serve.mjs'), 'export const secret = 1;');
  mkdirSync(join(d, 'gen')); writeFileSync(join(d, 'gen', 'generate.js'), 'export const g = 1;');
  const authz = { handle: () => ({ status: 200, body: {} }) };
  const { server, url } = await startServer({ webRoot: join(d, 'web'), port: 0, authz });
  try {
    assert.equal((await fetch(url + '/src/office/store.js')).status, 200, 'a module the pages import was not served');
    assert.equal((await fetch(url + '/gen/generate.js')).status, 200, 'the generator module was not served');
    assert.equal((await fetch(url + '/src/server/serve.mjs')).status, 404, 'the server source was served to the browser');
    assert.equal((await fetch(url + '/src/server/../server/serve.mjs')).status, 404);
  } finally { server.close(); }
});

test('H-NOTFOUND a mistyped web address answers a page in words, not a JSON body (UX-15)', async () => {
  // UX round 2 item 15: a browser asking for /nope got {"error":"not_found"}.
  const d = mkdtempSync(join(tmpdir(), 'sfa-root-'));
  mkdirSync(join(d, 'web')); writeFileSync(join(d, 'web', 'index.html'), '<!doctype html><title>ok</title>');
  const authz = { handle: () => ({ status: 200, body: {} }) };
  const { server, url } = await startServer({ webRoot: join(d, 'web'), port: 0, authz });
  try {
    const r = await fetch(url + '/nope');
    assert.equal(r.status, 404);
    assert.match(String(r.headers.get('content-type')), /text\/html/);
    const body = await r.text();
    assert.match(body, /That page is not here/);
    assert.match(body, /href="\/admin"/);
  } finally { server.close(); }
});

test('H-SYMLINK a symlink inside the tree cannot reach the server source (round 3 Low)', () => {
  // Round 3 security Low: the "src/server is never served" check read the requested path, so src/office/x.js pointing at
  // src/server/serve.mjs was served and the session code, audit log and key names were readable. The resolved path decides.
  const repo = mkdtempSync(join(tmpdir(), 'sfa-shared-'));
  mkdirSync(join(repo, 'src', 'office'), { recursive: true });
  mkdirSync(join(repo, 'src', 'server'), { recursive: true });
  writeFileSync(join(repo, 'src', 'server', 'serve.mjs'), 'export const key = "secret";');
  writeFileSync(join(repo, 'src', 'office', 'real.js'), 'export const ok = 1;');
  symlinkSync(join(repo, 'src', 'server', 'serve.mjs'), join(repo, 'src', 'office', 'x.js'));
  assert.match(sharedPath(repo, '/src/office/real.js'), /real\.js$/);
  assert.throws(() => sharedPath(repo, '/src/office/x.js'), /server source is not served/i);
  assert.throws(() => sharedPath(repo, '/src/server/serve.mjs'), /server source is not served/i);
});

test('H-TRAVERSAL the shared trees cannot be walked out of with any encoding (round 4 C1)', () => {
  // Round 4 C1: the "/src/ or /gen/" prefix test ran on the decoded but un-normalised path, so GET /src/..%2fdata%2fcredentials.json
  // resolved to the data directory and served credentials, registry, invites and audit to anyone. The data directory sits inside the
  // repository by default, which is what made it reachable.
  const repo = mkdtempSync(join(tmpdir(), 'sfa-c1-'));
  mkdirSync(join(repo, 'src', 'office'), { recursive: true });
  mkdirSync(join(repo, 'gen'), { recursive: true });
  mkdirSync(join(repo, 'data'), { recursive: true });
  writeFileSync(join(repo, 'src', 'office', 'page.js'), 'export const ok = 1;');
  writeFileSync(join(repo, 'gen', 'v.js'), 'export const v = 1;');
  writeFileSync(join(repo, 'data', 'credentials.json'), '{"users":[]}');
  writeFileSync(join(repo, 'package.json'), '{}');
  const probes = [
    '/src/..%2fdata%2fcredentials.json', '/src/../data/credentials.json', '/src/%2e%2e/data/credentials.json',
    '/src/..%2f..%2fdata%2fcredentials.json', '/gen/..%2fdata%2fcredentials.json', '/gen/../data/credentials.json',
    '/src/office/..%2f..%2fdata%2fcredentials.json', '/src/..%2fpackage.json', '/src/office/..%2f..%2fpackage.json',
    '//src/..%2fdata%2fcredentials.json', '/src/%2E%2E%2Fdata%2Fcredentials.json', '/src/..;/data/credentials.json',
  ];
  for (const probe of probes) {
    assert.throws(() => sharedPath(repo, probe), /not served|server source|No such file/i, probe + ' was served');
  }
  assert.match(sharedPath(repo, '/src/office/page.js'), /page\.js$/);
  assert.match(sharedPath(repo, '/gen/v.js'), /v\.js$/);
});

test('L3 an oversize body stops being read at the limit instead of being drained to its end', async () => {
  // Round 4 L3: the body loop only stopped BUFFERING past the limit; it kept reading the rest of the stream, so a 2 GB body or a slow
  // trickle held the connection and the process until the request timeout, and the answer was a 413 sent after the whole thing had
  // arrived. The reader now detaches at the first chunk past the limit.
  const req = new EventEmitter(); req.pause = () => { req.paused = true; };
  const p = readBodyCapped(req, 250);
  for (let i = 0; i < 20; i += 1) req.emit('data', Buffer.alloc(100, 0x61));
  req.emit('end');
  const out = await p;
  assert.equal(out.tooLarge, true);
  assert.equal(req.listenerCount('data'), 0, 'the reader was still attached after the limit');
  assert.equal(req.paused, true, 'the stream was not paused');
  // A body under the limit still comes back whole and as text.
  const req2 = new EventEmitter(); req2.pause = () => {};
  const p2 = readBodyCapped(req2, 250);
  req2.emit('data', Buffer.from('{"a":1}')); req2.emit('end');
  assert.deepEqual(await p2, { tooLarge: false, text: '{"a":1}' });
});

test('L3b a body that keeps coming is answered 413 at the limit, without waiting for the whole stream', async () => {
  const w = await boot();
  const port = new URL(w.url).port;
  const socket = connect(Number(port), '127.0.0.1');
  try {
    await new Promise((r) => socket.once('connect', r));
    socket.write('POST /api/x HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nOrigin: ' + w.url + '\r\nContent-Type: application/json\r\nContent-Length: 10000000\r\n\r\n');
    socket.write('x'.repeat(300 * 1024));
    // The client stops here, as a slow or hostile sender would. The old server waited for the remaining 9.7 MB until its 15-second
    // request timeout; this one has already answered.
    const seen = await new Promise((resolve) => { let buf = ''; socket.on('data', (d) => { buf += d.toString(); if (/^HTTP\/1\.1 413/.test(buf)) resolve(buf); }); setTimeout(() => resolve(buf), 3000); });
    assert.match(seen, /^HTTP\/1\.1 413/, 'no 413 arrived while the body was still open: ' + JSON.stringify(seen.slice(0, 80)));
  } finally { socket.destroy(); w.server.close(); }
});

test('H-R7-F5 a slow body is cut off by the socket timer, and the connection count is capped', async () => {
  // Round 7 F5: headersTimeout/requestTimeout are evaluated on Node's ~30 s sweep, so a client sending a byte at a time held a socket
  // for half a minute, and nothing capped concurrent connections.
  const webRoot = mkdtempSync(join(tmpdir(), 'sfa-http-f5-'));
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>t</title>');
  const { server, url } = await startServer({ webRoot, port: 0, authz: { handle: () => ({ status: 200, body: {} }) }, limits: { socketIdleMs: 300, maxConnections: 4 } });
  const port = Number(new URL(url).port);
  try {
    // A request that starts and then goes quiet: the socket must close on its own timer, well before Node's sweep.
    const started = Date.now();
    const slow = net.connect(port, '127.0.0.1');
    const closed = await new Promise((resolve) => {
      slow.on('close', () => resolve(true));
      slow.on('error', () => resolve(true));
      slow.write('POST /api/org/teams HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nOrigin: http://127.0.0.1:' + port + '\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"a":');
      setTimeout(() => resolve(false), 4000);
    });
    assert.equal(closed, true, 'a socket that went quiet mid-body was still open after 4 s');
    assert.ok(Date.now() - started < 4000);
    // More sockets than the cap: the extras do not stay open.
    const socks = [];
    let refused = 0;
    for (let i = 0; i < 12; i += 1) {
      const s = net.connect(port, '127.0.0.1');
      s.on('error', () => { refused += 1; });
      s.on('close', () => { refused += 1; });
      socks.push(s);
    }
    await new Promise((r) => setTimeout(r, 600));
    assert.ok(refused > 0, 'twelve connections against a cap of four were all held open');
    for (const s of socks) s.destroy();
  } finally { server.close(); }
});

test('H-R7-H1 with the server running, / leads to the admin product and the prototype keeps its own address', async () => {
  // Round 7 UX H1: / served the static auditor, which says "synthetic data only" and invites a real seller file, with no link to the
  // sign-in. A person handed the server's address landed in a different product.
  const webRoot = mkdtempSync(join(tmpdir(), 'sfa-http-h1-'));
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>auditor</title>');
  const authz = { handle: () => ({ status: 200, body: {} }) };
  const adminUi = { handle: async ({ path }) => ({ status: 200, body: '<!doctype html><title>admin ' + path + '</title>' }) };
  const withAdmin = await startServer({ webRoot, port: 0, authz, adminUi });
  try {
    for (const p of ['/', '/auditor']) {
      const r = await fetch(withAdmin.url + p, { redirect: 'manual' });
      assert.equal(r.status, 303, p + ' answered ' + r.status);
      assert.equal(r.headers.get('location'), p === '/' ? '/admin' : '/index.html');
    }
    const admin = await fetch(withAdmin.url + '/admin', { redirect: 'manual' });
    assert.equal(admin.status, 200, 'the redirect target does not answer');
  } finally { withAdmin.server.close(); }
  // Without a server there is nothing to sign in to, so the static product is still what / serves.
  const staticOnly = await startServer({ webRoot, port: 0, authz });
  try {
    const r = await fetch(staticOnly.url + '/');
    assert.equal(r.status, 200);
    assert.match(await r.text(), /auditor/);
  } finally { staticOnly.server.close(); }
});

test('R8-L3 a request is over at the deadline whatever the client drips, and one source cannot hold every connection', async () => {
  // Round 8 security L3: the idle timer reset on every chunk, so a body dripped a byte at a time held a connection for 33 s, and
  // nothing capped how many connections one client could hold while a legitimate request waited.
  const webRoot = root();
  const authz = { handle: () => ({ status: 200, body: { ok: true } }) };
  const { server, url } = await startServer({ webRoot, port: 0, authz, limits: { requestDeadlineMs: 300, perSourceConnections: 2, socketIdleMs: 5000 } });
  try {
    const { port } = new URL(url);
    // One byte every 100 ms: the idle timer never fires, the deadline must.
    const dripped = await new Promise((resolve) => {
      const s = connect({ host: '127.0.0.1', port: Number(port) });
      const started = Date.now();
      let closed = false;
      s.on('connect', () => {
        s.write('POST /api/x HTTP/1.1\r\nHost: localhost:' + port + '\r\nOrigin: http://localhost:' + port + '\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n');
        const t = setInterval(() => { try { s.write('{'); } catch { /* closed */ } }, 100);
        const stop = () => { clearInterval(t); if (!closed) { closed = true; resolve(Date.now() - started); } };
        s.on('close', stop); s.on('error', stop);
        setTimeout(() => { if (!closed) { closed = true; clearInterval(t); s.destroy(); resolve(Date.now() - started); } }, 4000);
      });
    });
    assert.ok(dripped < 3000, 'a dripped body was held ' + dripped + ' ms past a 300 ms deadline');
    // The third socket from one source is dropped while the first two are held open.
    const held = [connect({ host: '127.0.0.1', port: Number(port) }), connect({ host: '127.0.0.1', port: Number(port) })];
    await new Promise((r) => setTimeout(r, 100));
    const third = connect({ host: '127.0.0.1', port: Number(port) });
    const closedThird = await new Promise((resolve) => {
      let done = false;
      third.on('close', () => { if (!done) { done = true; resolve(true); } });
      third.on('error', () => { if (!done) { done = true; resolve(true); } });
      setTimeout(() => { if (!done) { done = true; resolve(false); } }, 1500);
    });
    for (const s of held) s.destroy();
    assert.equal(closedThird, true, 'a third connection from one source was held open past a cap of two');
  } finally { server.close(); }
});

test('R8-H1 the multipart reader takes one file and its fields, and refuses a body with no boundary', () => {
  // Round 8 UX H1: the admin pages have no script (CSP default-src 'none'), so a report file arrives as a plain form post.
  const boundary = 'X-BOUNDARY-123';
  const body = [
    '--' + boundary,
    'Content-Disposition: form-data; name="csrf"',
    '',
    'the-csrf-token',
    '--' + boundary,
    'Content-Disposition: form-data; name="report"; filename="report.json"',
    'Content-Type: application/json',
    '',
    '{"findings":[]}',
    '--' + boundary + '--',
    '',
  ].join('\r\n');
  const out = parseMultipart(body, 'multipart/form-data; boundary=' + boundary);
  assert.equal(out.fields.csrf, 'the-csrf-token');
  assert.equal(out.file.filename, 'report.json');
  assert.equal(out.file.text, '{"findings":[]}');
  assert.throws(() => parseMultipart(body, 'multipart/form-data'), /boundary/i);
});

test('UXR8-L9 a page that is not there is served in the app\'s own look, not bare black serif', async () => {
  // Round 8 UX L9: this page is answered outside the admin frame, so it arrived unstyled with no header and a signed-in person lost the
  // way back. It carries the same look and the same tap-sized links as the admin pages.
  const w = await boot();
  try {
    const r = await fetch(w.url + '/nope.html');
    assert.equal(r.status, 404);
    const body = await r.text();
    assert.match(body, /<style>/, 'the not-found page carries no styles');
    assert.match(body, /<header><strong>InvoiceGuard admin<\/strong><\/header>/, 'the not-found page has no header naming the product');
    assert.match(body, /href="\/admin"/, 'the not-found page has no way back to the organization');
    assert.doesNotMatch(body, /padding:24px/, 'the old bare page is still what is served');
  } finally { w.server.close(); }
});

// Mutation survivor 2005 (wave 5.1 run): with the first src/server check switched off, a request for /src/server/... still got the same refusal from the
// second check, which runs on the resolved path, so every test passed. The first check is the one that also compares in one case: the second one is
// case-sensitive. On a case-insensitive volume the resolved path keeps the spelling that was asked for, so `/src/Server/...` reaches the same files and only
// the first check stops it. A real directory spelled `Server` stands in for that volume here (the test cannot create a case-insensitive one).
test('S-6 the server source is refused in any letter case, before the file is looked up', () => {
  const repo = mkdtempSync(join(tmpdir(), 'sfa-shared-case-'));
  mkdirSync(join(repo, 'src', 'Server'), { recursive: true });
  mkdirSync(join(repo, 'src', 'SERVER'), { recursive: true });
  writeFileSync(join(repo, 'src', 'Server', 'serve.mjs'), 'export const key = "secret";');
  writeFileSync(join(repo, 'src', 'SERVER', 'serve.mjs'), 'export const key = "secret";');
  for (const p of ['/src/Server/serve.mjs', '/src/SERVER/serve.mjs']) {
    assert.throws(() => sharedPath(repo, p), (e) => e.code === 'SERVER_SOURCE' || /server source is not served/i.test(e.message), p + ' was not refused as the server source');
  }
});

test('CR-H1 the byte multipart reader keeps each file part as its own bytes and reads a repeated file field', () => {
  // The check run needs the file's own bytes: a Windows-1252 or UTF-16 settlement report is not UTF-8 text, and reading it as text on
  // the way in would corrupt it before the engine's own decoder saw it. Two parts under the same field name are one settlement set.
  const boundary = 'B-CR';
  const bin = Buffer.from([0xff, 0xfe, 0x41, 0x00]); // a UTF-16 BOM and one code unit: not valid UTF-8 text
  const head = (n, f) => 'Content-Disposition: form-data; name="' + n + '"' + (f ? '; filename="' + f + '"' : '');
  const body = Buffer.concat([
    Buffer.from('--' + boundary + '\r\n' + head('csrf') + '\r\n\r\nabc\r\n'),
    Buffer.from('--' + boundary + '\r\n' + head('settlement', 'one.csv') + '\r\n\r\nfile-one\r\n'),
    Buffer.from('--' + boundary + '\r\n' + head('settlement', 'two.csv') + '\r\nContent-Type: text/csv\r\n\r\n'),
    bin,
    Buffer.from('\r\n--' + boundary + '--\r\n'),
  ]);
  const out = parseMultipartBytes(body, 'multipart/form-data; boundary=' + boundary);
  assert.equal(out.fields.csrf, 'abc');
  assert.deepEqual(out.files.map((f) => f.name), ['settlement', 'settlement'], 'the repeated file field was not read twice');
  assert.equal(new TextDecoder().decode(out.files[0].bytes), 'file-one');
  assert.deepEqual([...out.files[1].bytes], [...bin], 'the second file part did not keep its own bytes');
  assert.throws(() => parseMultipartBytes(body, 'multipart/form-data'), /boundary/i);
});

// Re-review finding 4 (MEDIUM, security): the 60 MB cap and the long check deadline used to go to any signed-in session, and the
// permission check happened only after the whole body was read, so a viewer or a nonexistent client id could make the process read
// 20+ MB before the 403. The cap now needs what the route itself needs: a session that may create a check on a client that exists.
test('SEC-4 the big upload cap needs a session that could actually run that check', async () => {
  const webRoot = root();
  const authz = { handle: () => ({ status: 200, body: {} }) };
  const boot = async (can) => {
    const adminUi = { hasSession: () => true, canRunCheck: () => can, bodyLimitFor: () => 60e6, handle: () => ({ status: 200, body: 'ok' }) };
    return startServer({ webRoot, port: 0, authz, adminUi });
  };
  const big = 'x'.repeat(300 * 1024); // over MAX_BODY (256 KB), far under the 60 MB check cap
  const post = (url) => fetch(url + '/admin/clients/c1/check', {
    method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=B', Origin: url },
    body: '--B\r\nContent-Disposition: form-data; name="settlement"; filename="a.csv"\r\n\r\n' + big + '\r\n--B--\r\n', signal: AbortSignal.timeout(8000),
  });
  const denied = await boot(false);
  try { assert.equal((await post(denied.url)).status, 413, 'a session that cannot run this check still gets the big upload cap'); } finally { denied.server.close(); }
  const allowed = await boot(true);
  try { assert.equal((await post(allowed.url)).status, 200, 'a session that can run the check was held to the small cap'); } finally { allowed.server.close(); }
});
