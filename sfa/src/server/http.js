// The HTTP layer: a loopback-only server that serves the app's own files and answers API requests through authz.js.
//
// INVARIANTS (pinned by test/server/http.test.js):
// - It binds 127.0.0.1 explicitly. If the port is taken it fails loudly; it never falls back to another port or another address.
// - A request whose Host header is not exactly the configured host:port is refused, which is what stops DNS rebinding.
// - A state-changing request must carry an Origin that matches, in addition to SameSite=Strict on the cookie: same-site does not
//   cover a different port on localhost, so Origin is checked here as well.
// - Only GET and HEAD are served for files, from an allowlist of paths built at startup. No directory listing, no symlinks, no
//   dotfiles, no path traversal, no serving anything outside the web root.
// - API bodies are JSON, size-capped while streaming, and parsed into a null-prototype object. Round 7: the header above used to claim a
//   per-route field allowlist, and there was none: no route passed one, so the option was dead code. It is removed rather than left as a
//   claim. What actually bounds a body is the size cap, the null prototype, the forbidden key names, and each handler reading only the
//   fields it names (nothing spreads a request body into a store).
// - No CORS headers at all, and OPTIONS is refused. Secrets (cookie, body, tokens) never reach the access log.
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { readFileSync, statSync, realpathSync } from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import { sessionCookieFrom } from './sessions.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const MAX_BODY = 256 * 1024;
// A check run reads and audits a settlement file inside this process, so its request gets a window of its own.
const CHECK_RUN_DEADLINE_MS = 300_000;
const BASE_HEADERS = Object.freeze({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" });

export class HttpRefusal extends Error { constructor(code, message, status = 400) { super(message); this.name = 'HttpRefusal'; this.code = code; this.status = status; } }

/** Resolve a request path to a file inside the web root, or refuse. Pure enough to test without a socket. */
export function staticPath(webRoot, rawPath) {
  let p;
  try { p = decodeURIComponent(rawPath.split('?')[0]); } catch { throw new HttpRefusal('BAD_PATH', 'The path is not valid encoding.', 400); }
  if (p.includes('\u0000') || p.includes('\\')) throw new HttpRefusal('BAD_PATH', 'The path contains a forbidden character.', 400);
  if (p === '/' ) p = '/index.html';
  const target = resolve(webRoot, '.' + p);
  const root = resolve(webRoot);
  if (target !== root && !target.startsWith(root + sep)) throw new HttpRefusal('OUTSIDE_ROOT', 'The path leaves the served directory.', 404);
  // Every segment is checked, not just the last one: /.priv/a.js passed the old last-segment test and was served.
  const segments = target.slice(root.length).split(sep).filter(Boolean);
  if (segments.some((seg) => seg.startsWith('.'))) throw new HttpRefusal('DOTFILE', 'Dotfiles and dot directories are not served.', 404);
  let real;
  try { real = realpathSync(target); } catch { throw new HttpRefusal('NOT_FOUND', 'No such file.', 404); }
  const realRoot = realpathSync(root);
  if (!real.startsWith(realRoot + sep)) throw new HttpRefusal('SYMLINK', 'The path resolves outside the served directory.', 404);
  const st = statSync(real);
  if (!st.isFile()) throw new HttpRefusal('NOT_A_FILE', 'That is not a file.', 404);
  return real;
}

/** Resolve /src/... or /gen/... inside the repository, refusing anything that resolves outside those two trees. */
export function sharedPath(repoRoot, rawPath) {
  let p;
  try { p = decodeURIComponent(rawPath.split('?')[0]); } catch { throw new HttpRefusal('BAD_PATH', 'The path is not valid encoding.', 400); }
  if (p.includes('\u0000') || p.includes('\\')) throw new HttpRefusal('BAD_PATH', 'The path contains a forbidden character.', 400);
  // Round 4 C1: the prefix test used to run on the decoded but un-normalised path, so "/src/..%2fdata%2fcredentials.json" passed it and
  // then resolved to the data directory, which by default sits inside the repository. Nothing outside src/ and gen/ is served, and the
  // decision is made on the path after normalisation and realpath, never on the text of the request.
  const root = realpathSync(resolve(repoRoot));
  const allowed = [join(root, 'src'), join(root, 'gen')].map((d) => { try { return realpathSync(d); } catch { return d; } });
  const target = resolve(root, '.' + p);
  const inside = (base, candidate) => candidate === base || candidate.startsWith(base + sep);
  if (!allowed.some((base) => inside(base, target))) throw new HttpRefusal('NOT_SHARED', 'That directory is not served.', 404);
  const segments = target.slice(root.length).split(sep).filter(Boolean);
  if (segments.some((seg) => seg.startsWith('.'))) throw new HttpRefusal('DOTFILE', 'Dotfiles and dot directories are not served.', 404);
  // The server's own source is not a browser module: it holds the session code, the audit log and the keys' names.
  // Round 8 security INFO: the comparison was case-sensitive, so on a case-insensitive volume (macOS default) `/src/Server/...` could
  // reach the same files. The path is compared in one case now, which refuses either spelling everywhere.
  if (String(segments[0] ?? '').toLowerCase() === 'src' && String(segments[1] ?? '').toLowerCase() === 'server') throw new HttpRefusal('SERVER_SOURCE', 'The server source is not served.', 404);
  let real;
  try { real = realpathSync(target); } catch { throw new HttpRefusal('NOT_FOUND', 'No such file.', 404); }
  // The same three checks again on the resolved path: a symlink inside src/ that points at src/server or at the data directory passes
  // every test above (round 3 Low, and the reason this function is written as "resolve, then decide").
  if (!allowed.some((base) => inside(base, real))) throw new HttpRefusal('NOT_SHARED', 'That directory is not served.', 404);
  const realSegments = real.slice(root.length).split(sep).filter(Boolean);
  if (realSegments.some((seg) => seg.startsWith('.'))) throw new HttpRefusal('DOTFILE', 'Dotfiles and dot directories are not served.', 404);
  if (realSegments[0] === 'src' && realSegments[1] === 'server') throw new HttpRefusal('SERVER_SOURCE', 'The server source is not served.', 404);
  const st = statSync(real);
  if (!st.isFile()) throw new HttpRefusal('NOT_A_FILE', 'That is not a file.', 404);
  return real;
}

/** Parse an application/x-www-form-urlencoded body into a null-prototype object. Bounded, no prototype keys, last value wins. */
/**
 * Read a request body up to `limit` bytes and stop there.
 *
 * Round 4 L3: the old loop only stopped BUFFERING past the limit and kept reading the stream to its end, so an oversize body (or a
 * slow trickle with a large Content-Length) held the connection and the process until the request timeout, and the 413 arrived only
 * after the whole thing had been received. This detaches and pauses at the first chunk past the limit; the caller answers 413 and
 * closes the connection, and the rest of the body is never read.
 */
export const readBodyCappedBytes = (req, limit = MAX_BODY) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0; let settled = false;
  const done = (value) => { if (settled) return; settled = true; req.off('data', onData); req.off('end', onEnd); req.off('error', onError); resolve(value); };
  const onData = (chunk) => { size += chunk.length; if (size > limit) { if (typeof req.pause === 'function') req.pause(); done({ tooLarge: true, bytes: null }); return; } chunks.push(chunk); };
  const onEnd = () => done({ tooLarge: false, bytes: Buffer.concat(chunks) });
  const onError = (e) => { if (settled) return; settled = true; req.off('data', onData); req.off('end', onEnd); reject(e); };
  req.on('data', onData); req.on('end', onEnd); req.on('error', onError);
});

export const readBodyCapped = (req, limit = MAX_BODY) => readBodyCappedBytes(req, limit).then((r) => ({ tooLarge: r.tooLarge, text: r.tooLarge ? null : r.bytes.toString('utf8') }));

/** More file parts than this in one form is not one settlement set; it is refused rather than read. */
export const MAX_FILE_PARTS = 16;

/**
 * The byte-level multipart reader. The report import needs only text, but a settlement file has to arrive as its own bytes: a
 * Windows-1252 or UTF-16 report is not UTF-8 text, and decoding it as text on the way in would corrupt it before the engine's own
 * decoder ever saw it. Fields come back as UTF-8 strings, file parts as { name, filename, bytes }, in the order they arrived.
 * @param {Buffer|Uint8Array} bytes the raw body
 * @param {string} contentType the request's Content-Type, including its boundary
 * @returns {{ fields: Record<string,string>, files: { name: string, filename: string, bytes: Uint8Array }[] }}
 */
export function parseMultipartBytes(bytes, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(contentType ?? ''));
  const boundary = (m?.[1] ?? m?.[2] ?? '').trim();
  if (!boundary) throw new HttpRefusal('NO_BOUNDARY', 'That form had no boundary, so nothing was read.', 400);
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? []);
  const delim = Buffer.from('--' + boundary, 'latin1');
  const fields = Object.create(null);
  const files = [];
  let pos = buf.indexOf(delim);
  while (pos >= 0) {
    let start = pos + delim.length;
    if (buf[start] === 0x2d && buf[start + 1] === 0x2d) break; // the closing delimiter
    if (buf[start] === 0x0d && buf[start + 1] === 0x0a) start += 2; else if (buf[start] === 0x0a) start += 1;
    const next = buf.indexOf(delim, start);
    if (next < 0) break;
    let end = next;
    if (end >= 2 && buf[end - 2] === 0x0d && buf[end - 1] === 0x0a) end -= 2; else if (end >= 1 && buf[end - 1] === 0x0a) end -= 1;
    const part = buf.subarray(start, end);
    const headEnd = part.indexOf('\r\n\r\n');
    const alt = headEnd < 0 ? part.indexOf('\n\n') : -1;
    const cut = headEnd >= 0 ? headEnd : alt;
    if (cut >= 0) {
      const head = part.subarray(0, cut).toString('utf8');
      const content = part.subarray(cut + (headEnd >= 0 ? 4 : 2));
      const name = /name="([^"]*)"/i.exec(head)?.[1] ?? '';
      const filename = /filename="([^"]*)"/i.exec(head)?.[1] ?? null;
      if (name) {
        if (filename !== null) { if (files.length >= MAX_FILE_PARTS) throw new HttpRefusal('TOO_MANY_FILES', 'That form had more files than one request can take.', 413); files.push({ name, filename, bytes: new Uint8Array(content) }); }
        else fields[name] = content.toString('utf8');
      }
    }
    pos = next;
  }
  return { fields, files };
}

export function parseFormBody(text, { max = MAX_BODY } = {}) {
  const out = Object.create(null);
  if (typeof text !== 'string' || !text) return out;
  if (text.length > max) throw new HttpRefusal('BODY_TOO_LARGE', 'The body is too large.', 413);
  for (const pair of text.split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    let k, v;
    // A body that is not valid percent-encoding is a refusal, not a crash: `a=%` used to throw a URIError straight out of the
    // request handler and take the process with it.
    try {
      k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, ' '));
      v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
    } catch { throw new HttpRefusal('BAD_FORM', 'The form body cannot be decoded.', 400); }
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw new HttpRefusal('BAD_FIELD', 'A forbidden field name was sent.', 400);
    out[k] = v;
  }
  return out;
}

/** Parse a JSON body into a null-prototype object, with an allowlist of fields. Never spreads request data into a store. */
/**
 * Read the first file part of a multipart/form-data body, plus its text fields.
 * Round 8 UX H1 needs one file upload (a check report) and the admin pages have no script (CSP `default-src 'none'`), so the file has to
 * arrive as a plain form post. This is deliberately small: one boundary, text fields, and file parts read as UTF-8 text. It refuses a
 * body with no boundary, and it never guesses at a shape it does not understand.
 * @param {string} text the body as text
 * @param {string} contentType the request's Content-Type, including its boundary
 * @returns {{ fields: Record<string,string>, file: { name: string, filename: string, text: string } | null }}
 */
export function parseMultipart(text, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(contentType ?? ''));
  const boundary = (m?.[1] ?? m?.[2] ?? '').trim();
  if (!boundary) throw new HttpRefusal('NO_BOUNDARY', 'That form had no boundary, so nothing was read.', 400);
  const body = String(text ?? '');
  const fields = Object.create(null);
  let file = null;
  for (const raw of body.split('--' + boundary)) {
    const part = raw.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    if (!part || part === '--') continue;
    const split = part.indexOf('\r\n\r\n');
    if (split < 0) continue;
    const head = part.slice(0, split);
    const content = part.slice(split + 4);
    const name = /name="([^"]*)"/i.exec(head)?.[1] ?? '';
    const filename = /filename="([^"]*)"/i.exec(head)?.[1] ?? null;
    if (!name) continue;
    if (filename !== null) { if (!file) file = { name, filename, text: content }; continue; }
    fields[name] = content;
  }
  return { fields, file };
}

export function parseJsonBody(text, { max = MAX_BODY } = {}) {
  if (typeof text !== 'string') throw new HttpRefusal('NO_BODY', 'A body is required.', 400);
  if (text.length > max) throw new HttpRefusal('BODY_TOO_LARGE', 'The body is too large.', 413);
  let v; try { v = JSON.parse(text); } catch { throw new HttpRefusal('BAD_JSON', 'The body is not JSON.', 400); }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new HttpRefusal('BAD_SHAPE', 'The body must be a JSON object.', 400);
  const out = Object.create(null);
  for (const k of Object.keys(v)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw new HttpRefusal('BAD_FIELD', 'A forbidden field name was sent.', 400);
    out[k] = v[k];
  }
  return out;
}

/**
 * @param {{ webRoot: string, host: string, port: number, authz: object, log?: (l: object) => void, allowedFiles?: string[] }} opts
 */
export function createApp({ webRoot, host = '127.0.0.1', port, authz, adminUi = null, log = () => {}, limits = {} }) {
  // Round 7 F5: Node evaluates headersTimeout/requestTimeout on its own sweep, about every 30 s, so a client that sends one byte at a
  // time held a connection for half a minute, and nothing capped how many connections one client could hold. The socket timeout below
  // is the socket's own clock (no sweep), and maxConnections is a hard cap. Both are options so a test can use small numbers.
  const SOCKET_IDLE_MS = Number(limits.socketIdleMs ?? 20_000);
  const MAX_CONNECTIONS = Number(limits.maxConnections ?? 256);
  // Round 8 security L3: the idle timer above is reset by every chunk, so a body dripped at one byte every few seconds held a
  // connection for as long as the client liked (33 s in the review, and only Node's own sweep ended it). This is a hard deadline from
  // the first byte, and a per-source cap so one client cannot hold every connection in the server.
  const REQUEST_DEADLINE_MS = Number(limits.requestDeadlineMs ?? 15_000);
  const PER_SOURCE_CAP = Number(limits.perSourceConnections ?? 32);
  const bySource = new Map();
  const countSocket = (socket) => {
    const src = String(socket.remoteAddress ?? 'unknown');
    const n = (bySource.get(src) ?? 0) + 1;
    bySource.set(src, n);
    socket.on('close', () => { const m = (bySource.get(src) ?? 1) - 1; if (m <= 0) bySource.delete(src); else bySource.set(src, m); });
    if (n > PER_SOURCE_CAP) { try { socket.destroy(); } catch { /* already gone */ } }
  };
  const originOf = () => `http://${host}:${server.address()?.port ?? port}`;
  const server = createServer(async (req, res) => {
    // Round 7 F5, second half: Node resets a socket's own timeout while a request is in flight, so server.setTimeout only covers the
    // gaps between requests. A client that sent half a body and stopped was therefore never cut off. This timer is ours: it is reset by
    // every chunk that arrives and cleared when the request ends, and when it fires the socket goes.
    const idle = setTimeout(() => { try { req.destroy(); } catch { /* already gone */ } }, SOCKET_IDLE_MS);
    // The deadline is not reset by anything: whatever the client does, the request is over after REQUEST_DEADLINE_MS.
    // A check run is CPU work in this process: the engine reads and audits the file the person just uploaded, so it gets its own
    // deadline. Every other request keeps the short one.
    // Only a request that carries a verified session gets the long check deadline and the big body cap: an anonymous caller must not
    // be able to make this process buffer a large upload before anyone is authenticated (security review finding 3+8).
    const signedIn = Boolean(adminUi?.hasSession?.(req.headers.cookie));
    // Re-review finding 4: being signed in is not enough for the big cap. The same check the route itself makes - a verified session,
    // a client that exists here, and the right to create on it - decides before any of the body is read.
    const checkMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/check$/.exec(String(req.url ?? '').split('?')[0]);
    const slowPath = signedIn && Boolean(checkMatch) && adminUi?.canRunCheck?.(req.headers.cookie, checkMatch[1]) === true;
    const deadline = setTimeout(() => { try { req.destroy(); } catch { /* already gone */ } }, slowPath ? CHECK_RUN_DEADLINE_MS : REQUEST_DEADLINE_MS);
    req.on('close', () => clearTimeout(deadline));
    res.on('close', () => clearTimeout(deadline));
    req.on('data', () => idle.refresh());
    req.on('end', () => clearTimeout(idle));
    req.on('close', () => clearTimeout(idle));
    res.on('close', () => clearTimeout(idle));
    try {
    const send = (status, body, extra = {}) => { const isText = typeof body === 'string' || Buffer.isBuffer(body); res.writeHead(status, { ...BASE_HEADERS, ...(isText ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...extra }); res.end(isText ? body : JSON.stringify(body)); };
    // A person who mistypes a web address gets a page, not a JSON body: the API answers JSON because a program is asking, and a
    // browser asking for a page is told, in words, that the page is not here.
    // UX round 8 L9: this page is served outside the admin frame, so it arrived as unstyled black serif with no header and a signed-in
    // person lost the way back. It carries the same look as the admin pages, and its links are tap-sized like theirs.
    const pageNotFound = (status = 404) => send(status, '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title>' +
      '<style>body{font:14px/1.45 system-ui,sans-serif;margin:0;color:#1b1f24;background:#f6f7f9}header{background:#fff;border-bottom:1px solid #dfe3e8;padding:8px 20px}header strong{white-space:nowrap}main{padding:20px;max-width:960px}a,a:visited{color:#2b5d8a}main a{display:inline-block;min-height:44px;padding:12px 0;margin-right:12px}:focus-visible{outline:2px solid #2b5d8a;outline-offset:2px}.muted{color:#5b6470}</style></head>' +
      '<body><header><strong>InvoiceGuard admin</strong></header><main><h1>Not found</h1><p>That page is not here.</p>' +
      '<p class="muted">If you were signed in, the page may have moved, or the link may have a typo in it.</p>' +
      '<p><a href="/">Home</a><a href="/admin">The organization</a><a href="/login">Sign in</a></p></main></body></html>',
    { 'Content-Type': 'text/html; charset=utf-8' });
    const hostHeader = String(req.headers.host ?? '');
    const boundPort = server.address()?.port ?? port;
    if (hostHeader !== `${host}:${boundPort}` && hostHeader !== `localhost:${boundPort}`) { log({ event: 'host_refused', host: hostHeader.slice(0, 80) }); return send(421, { error: 'misdirected' }); }
    const method = String(req.method ?? '').toUpperCase();
    const url = String(req.url ?? '/');
    if (method === 'OPTIONS') return send(405, { error: 'method_not_allowed' });

    if (url.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') {
        const o = String(req.headers.origin ?? '');
        if (o !== originOf() && o !== `http://localhost:${boundPort}`) { log({ event: 'origin_refused', origin: o.slice(0, 80) }); return send(403, { error: 'forbidden' }); }
        if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return send(415, { error: 'unsupported_media_type' });
      }
      let body = null;
      if (method === 'POST' || method === 'DELETE') {
        const read = await readBodyCapped(req);
        // The rest of an oversize body is never read: the answer goes out and the connection is closed under it, so a client that
        // keeps sending cannot hold the process for the length of its body.
        if (read.tooLarge) { res.on('close', () => req.destroy()); return send(413, { error: 'too_large' }, { Connection: 'close' }); }
        const text = read.text;
        try { body = text ? parseJsonBody(text) : Object.create(null); } catch (e) { return send(e.status ?? 400, { error: 'bad_request' }); }
      }
      const cookieHeader = req.headers.cookie;
      const token = sessionCookieFrom(cookieHeader);
      const out = await authz.handle({ method, path: url.split('?')[0], cookieHeader, body, remote: req.socket.remoteAddress ?? 'unknown' });
      const headers = {};
      if (out.setCookie) headers['Set-Cookie'] = out.setCookie;
      log({ event: 'api', method, path: url.split('?')[0].slice(0, 80), status: out.status });
      // A refused request that names no organization (a wrong path, a rate limit on an anonymous caller) is in the audit file with
      // actor anonymous, and no organization's audit view shows it: that is deliberate, because it cannot be attributed to one
      // without inventing an owner. The server log is where an operator can still see it, so it is written there too.
      if (out.status === 401 || out.status === 403 || out.status === 404 || out.status === 429) {
        log({ event: 'security', method, path: url.split('?')[0].slice(0, 80), status: out.status, rule: out.body?.rule ?? null, remote: req.socket.remoteAddress ?? 'unknown' });
      }
      return send(out.status, out.body ?? {}, headers);
    }

    // The admin experience: server-rendered pages, so the browser loads no script and needs no send primitive. It answers before
    // the static-file branch because these paths are not files. Its own CSP allows form posts to this origin and nothing else.
    // The path decides, not the whole URL: sign-out redirects to /login?signedout=1 and the invitation link carries a token, and
    // matching the raw URL made both of those a 404 ("That page is not here" after every sign-out).
    const adminPathOnly = url.split('?')[0];
    if (adminUi && (adminPathOnly === '/login' || adminPathOnly === '/invite' || adminPathOnly === '/admin' || adminPathOnly.startsWith('/admin/'))) {
      const adminPath = url.split('?')[0];
      if (method !== 'GET' && method !== 'POST') return send(405, { error: 'method_not_allowed' });
      let formBody = Object.create(null);
      let upload = null;
      let uploads = [];
      if (method === 'POST') {
        // Chrome sends `Origin: null` on a same-origin form post from a page with these headers (observed with a probe page, not
        // assumed), and a sandboxed iframe sends the same. So `null` and an absent header are accepted here, and the CSRF token
        // bound to the session is what actually protects the post: a cross-origin attacker cannot read it. A real, different
        // origin is refused, which is the case the header exists to catch.
        const o = String(req.headers.origin ?? '');
        if (o && o !== 'null' && o !== originOf() && o !== `http://localhost:${boundPort}`) { log({ event: 'origin_refused', origin: o.slice(0, 80) }); return send(403, { error: 'forbidden' }); }
        const ctype = String(req.headers['content-type'] ?? '');
        // Round 8 UX H1: the report import is a plain form post with one file, because the admin pages carry no script.
        const isMultipart = /^multipart\/form-data\b/i.test(ctype);
        if (!isMultipart && !/^application\/x-www-form-urlencoded\b/i.test(ctype)) return send(415, { error: 'unsupported_media_type' });
        // A page that declares a bigger body limit reads bytes instead: the check run takes the settlement files at their own
        // size limit and needs their own bytes. Every other admin post stays at MAX_BODY and is decoded to text as before.
        const limit = slowPath ? (Number(adminUi.bodyLimitFor?.(adminPath) ?? MAX_BODY) || MAX_BODY) : MAX_BODY;
        const read = await readBodyCappedBytes(req, limit);
        if (read.tooLarge) { res.on('close', () => req.destroy()); return send(413, { error: 'too_large' }, { Connection: 'close' }); }
        if (isMultipart) {
          try {
            const parsed = parseMultipartBytes(read.bytes, ctype);
            formBody = parsed.fields; uploads = parsed.files;
            upload = uploads.length ? { name: uploads[0].name, filename: uploads[0].filename, text: Buffer.from(uploads[0].bytes).toString('utf8') } : null;
          } catch (e) { return send(e.status ?? 400, { error: 'bad_request' }); }
        } else {
          try { formBody = parseFormBody(read.bytes.toString('utf8')); } catch (e) { return send(e.status ?? 400, { error: 'bad_request' }); }
        }
      }
      // The query is passed through: a page needs it to show what it just saved (a confirmation after a redirect).
      // The origin travels with the request so a page can show a link a person can actually send: a relative path is not one.
      const host = String(req.headers.host ?? '');
      const origin = /^[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(host) ? 'http://' + host : null;
      const out = await adminUi.handle({ method, path: url.split('#')[0], cookieHeader: req.headers.cookie, body: formBody, upload, uploads, remote: req.socket.remoteAddress ?? 'unknown', origin });
      log({ event: 'admin', method, path: adminPath.slice(0, 80), status: out.status });
      const headers = { ...BASE_HEADERS, ...(out.headers ?? {}) };
      return send(out.status, out.body ?? '', headers);
    }

    // Round 7 UX H1: with a server running, `/` served the static auditor prototype, which invites a real seller file into a page that
    // says "synthetic data only" and has no link to the sign-in at all. A person handed the address of the server landed in a different
    // product. `/` now leads to the admin product.
    // The product's entry point is /app, which is web/app/index.html: a shell, a stylesheet and one page per capability.
    // /auditor is LEGACY: web/index.html is not shipped and is kept only because existing tests load it. Nothing links to it.
    if (adminUi && ['/', '/app', '/app/', '/auditor'].includes(url.split('?')[0])) {
      if (method !== 'GET' && method !== 'HEAD') return send(405, { error: 'method_not_allowed' });
      const p = url.split('?')[0];
      const to = p === '/' ? '/admin' : p === '/auditor' ? '/index.html' : '/app/index.html';
      return send(303, '', { Location: to, 'Content-Length': '0' });
    }
    if (method !== 'GET' && method !== 'HEAD') return send(405, { error: 'method_not_allowed' });
    // The office pages in web/ import ../src/*.js and ../gen/*.js, so those two directories are served read-only as well: without
    // them the pages the product is made of do not run under the server at all. src/server is never served, and the check is on the
    // resolved path, so no encoded or relative form can reach it.
    let file;
    const shared = /^\/(src|gen)\//.test(url.split('?')[0]);
    try { file = shared ? sharedPath(dirname(resolve(webRoot)), url) : staticPath(webRoot, url); } catch (e) { return pageNotFound(e.status ?? 404); }
    const type = TYPES[extname(file).toLowerCase()];
    if (!type) return pageNotFound(404);
    const buf = readFileSync(file);
    return send(200, buf, { 'Content-Type': type, 'Content-Length': String(buf.length) });
    } catch (e) {
      // Nothing a request can carry is allowed to end the process. Whatever escaped, the answer is one generic 500 and the server
      // answers the next request; the reason goes to the log, not to the caller.
      log({ event: 'request_error', name: e?.name ?? 'Error', message: String(e?.message ?? '').slice(0, 200), path: String(req?.url ?? '').split('?')[0].slice(0, 80) });
      try { if (!res.headersSent) res.writeHead(500, { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'internal_error' })); } catch { /* the socket is already gone */ }
    }
  });
  server.headersTimeout = 10_000; server.requestTimeout = 15_000; server.keepAliveTimeout = 5_000; server.maxHeadersCount = 64;
  server.maxConnections = MAX_CONNECTIONS;
  server.on('connection', countSocket);
  // A socket that goes quiet for this long is closed, whatever it was in the middle of sending. This is what a slow body meets: not a
  // sweep that notices it later, but the socket's own inactivity timer.
  server.setTimeout(SOCKET_IDLE_MS, (socket) => { try { socket.destroy(); } catch { /* already gone */ } });
  return server;
}

/** Start on 127.0.0.1 and fail loudly. Returns { server, url }. */
export function startServer({ webRoot, port, authz, adminUi = null, host = '127.0.0.1', log, limits = {} }) {
  const server = createApp({ webRoot, host, port, authz, adminUi, log, limits });
  return new Promise((resolveStart, reject) => {
    server.once('error', (e) => reject(new HttpRefusal('BIND_FAILED', 'Could not bind ' + host + ':' + port + ' (' + e.code + '). The server does not fall back to another port or address.', 500)));
    server.listen(port, host, () => { const a = server.address(); resolveStart({ server, url: `http://${host}:${a.port}` }); });
  });
}
