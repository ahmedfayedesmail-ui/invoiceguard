// S1: nothing in the shipped web source can reach the network, store data, or run telemetry. Static scan plus CSP checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { read, shippedFiles, browserFiles, stripJsComments, ROOT } from './helpers.js';

// Every network or persistence primitive a page can use. A match in shipped code fails the test.
export const FORBIDDEN = [
  ['fetch', /\bfetch\s*\(/], ['XMLHttpRequest', /\bXMLHttpRequest\b/], ['sendBeacon', /\bsendBeacon\b/], ['WebSocket', /\bWebSocket\b/], ['EventSource', /\bEventSource\b/],
  ['WebTransport', /\bWebTransport\b/], ['RTCPeerConnection', /\bRTCPeerConnection\b|\bwebkitRTCPeerConnection\b/], ['Worker', /\b(Shared|Service)?Worker\s*\(/], ['importScripts', /\bimportScripts\b/],
  ['serviceWorker', /\bserviceWorker\b/], ['dynamic import', /\bimport\s*\(/], ['remote import', /\bimport\b[^;\n]*['"`]\s*(https?:)?\/\//],
  ['require', /\brequire\s*\(/], ['eval', /\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(\s*['"`]/], ['string timer', /\bset(Timeout|Interval)\s*\(\s*['"`]/],
  ['localStorage', /\blocalStorage\b/], ['sessionStorage', /\bsessionStorage\b/], ['indexedDB', /\bindexedDB\b/], ['CacheStorage', /\bcaches\s*\.|\bCacheStorage\b/], ['cookie', /\bdocument\s*\.\s*cookie\b|\bcookieStore\b/],
  ['file system access', /\bshowSaveFilePicker\b|\bshowOpenFilePicker\b|\bwebkitRequestFileSystem\b|\bnavigator\s*\.\s*storage\b/], ['clipboard', /\bnavigator\s*\.\s*clipboard\b/],
  ['window.open', /\bwindow\s*\.\s*open\s*\(/], ['location write', /\b(window\s*\.\s*)?location\s*(\.\s*(href|assign|replace)\s*)?(=[^=]|\()/], ['postMessage', /\bpostMessage\b/], ['BroadcastChannel', /\bBroadcastChannel\b/],
  ['document.write', /\bdocument\s*\.\s*write(ln)?\b/], ['innerHTML', /\b(inner|outer)HTML\b|\binsertAdjacentHTML\b|\bsrcdoc\b/], ['telemetry names', /\b(gtag|ga\s*\(|dataLayer|analytics|mixpanel|sentry|datadog|hotjar|posthog|amplitude|fullstory|matomo|telemetry|(plausible|clarity|segment|analytics)\s*\(|navigator\s*\.\s*connection|reportError|ReportingObserver|PerformanceReportingObserver)\b/i],
  ['Notification/geo/media', /\bnavigator\s*\.\s*(geolocation|mediaDevices|credentials|usb|bluetooth|serial|hid)\b/], ['resource sink', /\.\s*(src|srcset|action|formAction|poster|ping)\s*=[^=]|\bsetAttribute\s*\(\s*['"`](src|srcset|href|action|formaction|poster|ping)\b|\bnew\s+(Image|Audio)\s*\(|\bcreateElement\s*\(\s*['"`](script|link|img|iframe|object|embed|form|audio|video|source|track|base)\b/i], ['script or data URL', /['"`]\s*(javascript|vbscript|data)\s*:/i], ['remote URL in code', /['"`]\s*(https?|wss?|ftp):\/\//],
];
// Citation strings: these data files carry source URLs as plain text for the methodology page. They are never fetched.
// The allow-list is by exact path and lifts ONLY the 'remote URL in code' rule; fetch, XHR, beacon, WebSocket, imports and every other rule still apply to these files. A new file with a URL fails until it is added here on purpose.
// ONE PLACE for every exception to the "no URL in shipping code" rule (S1.2). Adding a data file with source URLs means adding a row here, on purpose, with a reason.
// kind 'data-only': the file is nothing but `export const NAME = <JSON literal>;` (proved by S1.1e, which fails if any code appears). Use this for every new data file.
// kind 'citation-text': older files exempted by path only; code is not excluded in them, only the URL-text rule lifts. Upgrade to data-only when the file allows it.
// kind 'exact-literal': one token in one file (S1.1f proves nothing else in that file, or in any other file, is exempt).
// Every kind lifts ONLY 'remote URL in code'. fetch, XHR, beacon, WebSocket, imports and every other rule still apply.
export const URL_EXEMPTIONS = [
  { path: 'src/report/eu-data.js', kind: 'data-only', reason: 'citations for EU rule data (forum posts, help pages), never requested', proof: 'S1.1e' },
  { path: 'src/data/claim-windows-data.js', kind: 'data-only', reason: 'claim-window rules with their source citations (GENERATED, one export const); read in full by F on feat/sfa-v2-deadlines @1aba3c6', proof: 'S1.1e' },
  { path: 'src/data/fee-calendar-data.js', kind: 'data-only', reason: 'fee-change calendar with source citations (GENERATED, one export const); read in full by F on feat/sfa-v2-deadlines @1aba3c6', proof: 'S1.1e' },
  { path: 'src/report/claim-form.js', kind: 'citation-text', reason: 'US/ES/DE claim-form pack: source URLs as plain strings. Read in full by F (9:41): only `export const` strings, arrays and objects, one alias (EU_FORM_RULES = FORM_RULES), no call, import or request; the one "fetch" in it is a comment word. Not JSON (single-quoted JS strings), so it cannot be data-only; every other S1.2 rule still applies and passes.', proof: 'S1.2 (every other rule still applies)' },
  { path: 'src/data/report-schemas.js', kind: 'citation-text', reason: 'schema source notes for the methodology page', proof: 'S1.2 (every other rule still applies)' },
  { path: 'src/ingest/value-sets.js', kind: 'citation-text', reason: 'value-set source notes', proof: 'S1.2 (every other rule still applies)' },
  { path: 'src/report/claim-data.js', kind: 'citation-text', reason: 'claim source citations', proof: 'S1.2 (every other rule still applies)' },
  { path: 'src/report/claim-checklist.js', kind: 'citation-text', reason: 'checklist source citations', proof: 'S1.2 (every other rule still applies)' },
  { path: 'src/runtime/client.js', kind: 'exact-literal', literal: "'http://page.invalid/'", reason: 'default base to resolve the worker URL in the guard that refuses cross-origin; .invalid cannot resolve (RFC 2606); never requested', proof: 'S1.1f' },
];
export const URL_TEXT_ALLOWED = new Set(URL_EXEMPTIONS.filter((e) => e.kind !== 'exact-literal').map((e) => e.path));

// S1.2 exemptions for the web app (Lane A, 6 Dec). ONE row per hit, each naming why the hit is not egress, plus the number
// of occurrences that file has: S1.2 fails if the count changes, so a new use cannot hide behind an old row, and a row whose
// hit is gone fails as stale. This lifts nothing but the named hit in the named file; every other rule still applies there.
// The innerHTML rows are held by a second guard that proves the escaping: test/f-safety/innerhtml-file-name.ui.test.js
// (a hostile uploaded file name, real Chrome, the handler must not run).
export const PRIMITIVE_EXEMPTIONS = [
  { hit: 'web/app/components/shell.js: remote URL in code', count: 2, pattern: "['\"`]\\s*(https?|wss?|ftp)://", reason: 'SVG namespace identifier, not an address: createElementNS needs the literal URI and requests nothing. The two are the only URL text in the file.' },
  { hit: 'web/app/components/ui.js: remote URL in code', count: 1, pattern: "['\"`]\\s*(https?|wss?|ftp)://", reason: 'the same SVG namespace string held in one const and passed to createElementNS. Nothing is requested; it is the only URL text in the file.' },
  { hit: 'web/app/components/shell.js: localStorage', count: 2, pattern: '\\blocalStorage\\b', reason: 'the reader\'s own theme flag ig.mode (light or advanced), never file data, never sent anywhere; both calls are inside try/catch so a blocked store cannot break the page.' },
  { hit: 'web/app/main.js: dynamic import', count: 2, pattern: '\\bimport\\s*\\(', reason: 'lazy route loading of two project modules, ./pages/process.js and ./pages/process-evidence.js: relative, same origin, and S6.2 fails any bare specifier or URL import in browser code.' },
  { hit: 'web/app/pages/case.js: innerHTML', count: 2, pattern: '\\.innerHTML\\s*=', reason: 'the page paints its own template string; every seller value in it goes through the file\'s esc() and the file-name guard test (innerhtml-file-name.ui.test.js) proves a hostile name cannot execute.' },
  { hit: 'web/app/pages/findings.js: innerHTML', count: 1, pattern: '\\.innerHTML\\s*=', reason: 'the same: one template string, every fact, label and process name escaped with esc(x.k) and esc(x.v) before it is concatenated.' },
  { hit: 'web/app/pages/process.js: innerHTML', count: 1, pattern: '\\.innerHTML\\s*=', reason: 'one repaint of render()\'s own template string, whose 48 interpolations run through esc(); no value from the loaded file is concatenated raw.' },
  { hit: "web/app/pages/not-found.js: el() sets href outside the download rule on a: '#/'", count: 1, pattern: "href:\\s*'#/'", reason: 'an in-page hash route, not a URL: #/ is the app\'s own home route and requests nothing. Every other href assignment is refused by the download rule.' },
];
// THE DOWNLOAD RULE (shared with workstream E, exact): the only permitted assignment to href is  a.href = <blobUrl>  where
//   (1) a was created in the same file by  a = document.createElement('a')  and also gets  a.download = ...  (or setAttribute('download', ...)), and
//   (2) <blobUrl> is  URL.createObjectURL(...)  written inline, or an identifier that the same file initialises with  URL.createObjectURL(...).
// Everything else that assigns href or src fails: href on any other element, any other value (http:, https:, //, javascript:, data:, a string, a variable not from createObjectURL),
// every .src / .srcset / .action / .formAction / .poster / .ping assignment (a blob: URL in an <img> src fails too), setAttribute of src/href, new Image/Audio, createElement of script/img/iframe/object/embed/form/audio/video/source/track/base/link.
// Reading is not assignment: new URL(x).href, a.href === b, and  const h = a.href  trip nothing.
export function hrefHits(src) {
  const hits = [];
  for (const m of src.matchAll(/([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*|\s*\[[^\]]*\]|\s*\([^()]*\))*)\s*\.\s*href\s*(\+?=)(?!=)\s*([^;\n]*)/g)) {
    const [, obj, op, valRaw] = m; const val = valRaw.trim().replace(/,+$/, '');
    const id = /^[A-Za-z_$][\w$]*$/.test(obj) ? obj : null; const esc = (x) => x.replace(/[$]/g, '\\$&');
    const anchor = id && new RegExp('\\b' + esc(id) + "\\s*=\\s*document\\s*\\.\\s*createElement\\s*\\(\\s*['\"`]a['\"`]\\s*\\)").test(src) && (new RegExp('\\b' + esc(id) + '\\s*\\.\\s*download\\s*=(?!=)').test(src) || new RegExp('\\b' + esc(id) + "\\s*\\.\\s*setAttribute\\s*\\(\\s*['\"`]download['\"`]").test(src));
    const blob = /^URL\s*\.\s*createObjectURL\s*\([^;]*\)$/.test(val) || (/^[A-Za-z_$][\w$]*$/.test(val) && new RegExp('\\b' + esc(val) + '\\s*=\\s*URL\\s*\\.\\s*createObjectURL\\s*\\(').test(src));
    if (!(op === '=' && anchor && blob)) hits.push('href assignment outside the download rule: ' + m[0].slice(0, 60));
  }
  return hits;
}

// The same rule for the el(tag, props) helper (web/ui/dom.js sets props with a dynamic setAttribute, which the assignment scan cannot see).
// el('a', { href: <blobUrl>, download: ... }) is allowed under the download rule; el('img'|'script'|'iframe'|..., ...) and any src/srcset/action/formaction/poster/ping prop are refused; href only on 'a' with a download prop and a createObjectURL value.
const BAD_TAGS = /^(script|img|iframe|frame|object|embed|form|audio|video|source|track|base|link|meta|style|svg|image|use)$/i;
export function elHits(src) {
  const hits = [];
  for (const m of src.matchAll(/\bel\s*\(\s*(['"`])([\w-]+)\1\s*(?:,\s*\{([^{}]*)\})?/g)) {
    const tag = m[2]; const props = m[3] ?? '';
    if (BAD_TAGS.test(tag)) hits.push('el() builds a forbidden element: ' + tag);
    if (/(^|[\s,{])(src|srcset|action|formaction|formAction|poster|ping|data|xlink:href)\s*:/.test(props)) hits.push('el() sets a resource prop on ' + tag);
    const h = props.match(/(?:^|[\s,{])href\s*:\s*([^,}]+)/);
    if (h) {
      const v = h[1].trim(); const blob = /^URL\s*\.\s*createObjectURL\s*\(/.test(v) || (/^[A-Za-z_$][\w$]*$/.test(v) && new RegExp('\\b' + v.replace(/[$]/g, '\\$&') + '\\s*=\\s*URL\\s*\\.\\s*createObjectURL\\s*\\(').test(src));
      if (!(tag.toLowerCase() === 'a' && /(^|[\s,{])download\s*:/.test(props) && blob)) hits.push('el() sets href outside the download rule on ' + tag + ': ' + v.slice(0, 40));
    }
  }
  if (/\bel\s*\(\s*[^'"`\s)]/.test(src.replace(/\bconst el = \(|export const el = \(|function el\s*\(/g, ''))) hits.push('el() called with a non-literal tag, so its element cannot be checked');
  return hits;
}
// The one place a prop becomes an attribute by a computed name. It is allowed in exactly this file, because every el() call is checked above.
// The el() helper is the one place a computed attribute NAME is set, and it must be the only place: these two files are
// the helper's app-side copies (components/dom.js and components/ui.js), each defining its own el(). Every other file that
// sets an attribute by a computed name fails, and web/app.js is allowed only while it defines its own el() helper.
export const DYNAMIC_ATTR_ALLOWED = new Set(['web/ui/dom.js', 'web/app/components/dom.js', 'web/app/components/ui.js']);
const dynAttr = (name, src) => (/\bsetAttribute\s*\(\s*[^'"`\s]/.test(src) && !(DYNAMIC_ATTR_ALLOWED.has(name) || (name === 'web/app.js' && /\bconst el = \(/.test(src))) ? [name + ': setAttribute with a computed attribute name'] : []);

// postMessage: the Worker protocol. Allowed ONLY in these two files, ONLY as <receiver>.postMessage(data[, transferList]) on the receiver named here, and NEVER with a string targetOrigin
// (a '*' or any string second argument is the cross-origin form). window/parent/top/opener/frames/globalThis/bare postMessage fail everywhere, including inside these two files.
export const POSTMESSAGE_ALLOWED = { 'web/worker/audit.worker.js': ['self'], 'src/runtime/client.js': ['w'] };
export function postMessageHits(name, src) {
  const hits = []; const ok = POSTMESSAGE_ALLOWED[name];
  for (const m of src.matchAll(/(?:([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*|\s*\[[^\]]*\])*)\s*\.\s*)?\bpostMessage\b(\s*\()?/g)) {
    const recv = m[1]?.replace(/\s+/g, '') ?? null; const label = (recv ? recv + '.' : '') + 'postMessage';
    if (!ok) { hits.push(label + ' outside the two Worker files'); continue; }
    if (!recv || !ok.includes(recv) || !m[2]) { hits.push(label + ': receiver is not the Worker (' + ok.join('/') + ')'); continue; }
    let i = m.index + m[0].length, depth = 1, arg = '', args = [], q = null;
    for (; i < src.length && depth > 0; i++) { const c = src[i];
      if (q) { arg += c; if (c === q && src[i - 1] !== '\\') q = null; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; arg += c; continue; }
      if ('([{'.includes(c)) depth++; if (')]}'.includes(c)) { depth--; if (depth === 0) break; }
      if (c === ',' && depth === 1) { args.push(arg.trim()); arg = ''; continue; } arg += c; }
    args.push(arg.trim());
    if (args.length > 2 || (args[1] !== undefined && /^['"`]/.test(args[1])) || (args[1] !== undefined && /targetOrigin|origin/i.test(args[1]))) hits.push(label + ': a second argument that is not a transfer list (targetOrigin): ' + args[1]?.slice(0, 30));
  }
  return hits;
}
// VOID IF: client.js ever uses this base for an actual request, rather than only to resolve the worker URL inside a guard that refuses cross-origin. Then this exemption is wrong and S1.1f must fail.
// One exact, reviewed literal: the default BASE for resolving the worker URL in the same-origin guard (never requested; .invalid cannot resolve, RFC 2606). Only that exact token, only in that file.
export const EXACT_URL_LITERAL = Object.fromEntries(URL_EXEMPTIONS.filter((e) => e.kind === 'exact-literal').map((e) => [e.path, e.literal]));
export const scan = (name, src0) => { const lit = EXACT_URL_LITERAL[name]; const src = lit ? src0.split(lit).join("'LITERAL'") : src0; return scan0(name, src); };
const scan0 = (name, src) => FORBIDDEN.filter(([k, re]) => k !== 'postMessage' && !(k === 'remote URL in code' && URL_TEXT_ALLOWED.has(name)) && re.test(src)).map(([k]) => `${name}: ${k}`).concat(postMessageHits(name, src).map((h) => `${name}: ${h}`), hrefHits(src).concat(elHits(src)).map((h) => `${name}: ${h}`), dynAttr(name, src));

test('S1.1 scanner self-check: each forbidden primitive is detected in a sample (so the scan cannot silently go blind)', () => {
  const samples = { fetch: "fetch('x')", XMLHttpRequest: 'new XMLHttpRequest()', sendBeacon: 'navigator.sendBeacon(u)', WebSocket: "new WebSocket('wss://x')", EventSource: 'new EventSource(u)', Worker: "new Worker('w.js')", importScripts: 'importScripts(u)', 'dynamic import': "import('x')", 'remote import': "import x from 'https://cdn/x.js'", eval: 'eval(s)', localStorage: 'localStorage.x', indexedDB: 'indexedDB.open(1)', cookie: 'document.cookie', 'window.open': "window.open('u')", 'location write': "location.href = 'u'", innerHTML: 'e.innerHTML = s', 'telemetry names': 'gtag("x")', 'remote URL in code': "const u = 'https://x.invalid'", serviceWorker: 'navigator.serviceWorker.register', postMessage: 'w.postMessage(1)' };
  for (const [k, code] of Object.entries(samples)) assert.ok(scan('sample', code).some((h) => h.endsWith(': ' + k) || (k === 'postMessage' && /: [\w.\[\]]*postMessage/.test(h))), k + ' not detected in: ' + code);
});

test('S1.1b the URL-text allow-list is path-specific: the same URL text fails in any other file, and the two allowed files still fail on every real network primitive', () => {
  const url = "const s = 'https://example.org/doc';";
  assert.deepEqual(scan('src/data/report-schemas.js', url), []); assert.deepEqual(scan('src/ingest/value-sets.js', url), []);
  assert.ok(scan('src/ingest/other.js', url).length > 0); assert.ok(scan('src/data/new-generated.js', url).length > 0); assert.ok(scan('src/data/report-schemas.js.evil.js', url).length > 0);
  for (const code of ["fetch('x')", 'new XMLHttpRequest()', 'navigator.sendBeacon(u)', "new WebSocket('wss://x')", "import('https://x/y.js')", "import x from 'https://x/y.js'", 'el.innerHTML = a', "el.src = 'https://x/p.png'"]) for (const f of URL_TEXT_ALLOWED) assert.ok(scan(f, code).length > 0, f + ' must still fail on: ' + code);
});

test('S1.1c download rule: anchor + blob + download is allowed; http, https, //, javascript, data, img src, non-anchor href, wrong value are refused; reads are not assignments', () => {
  const okA = "const a = document.createElement('a'); const u = URL.createObjectURL(blob); a.href = u; a.download = 'x.csv'; a.click(); URL.revokeObjectURL(u);";
  assert.deepEqual(scan('web/app.js', okA), []);
  assert.deepEqual(scan('web/app.js', "const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t])); a.setAttribute('download', 'x.csv');"), []);
  const bad = {
    http: "const a = document.createElement('a'); a.download = 'x'; a.href = 'http://x.test/f';", https: "const a = document.createElement('a'); a.download = 'x'; a.href = 'https://x.test/f';",
    protoRel: "const a = document.createElement('a'); a.download = 'x'; a.href = '//x.test/f';", js: "const a = document.createElement('a'); a.download = 'x'; a.href = 'javascript:alert(1)';",
    data: "const a = document.createElement('a'); a.download = 'x'; a.href = 'data:text/csv,a';", dataVar: "const a = document.createElement('a'); a.download = 'x'; const d = 'data:text/csv,a'; a.href = d;",
    noDownload: "const a = document.createElement('a'); const u = URL.createObjectURL(b); a.href = u;", notAnchor: "const l = document.createElement('link'); l.download = 'x'; const u = URL.createObjectURL(b); l.href = u;",
    foreignAnchor: "const u = URL.createObjectURL(b); other.href = u; other.download = 'x';", varNotBlob: "const a = document.createElement('a'); a.download = 'x'; const u = getUrl(); a.href = u;",
    imgSrc: "const i = new Image(); const u = URL.createObjectURL(b); i.src = u;", imgEl: "const i = document.getElementById('i'); i.src = URL.createObjectURL(b);", setAttr: "a.setAttribute('href', URL.createObjectURL(b));", setAttrSrc: "i.setAttribute('src', 'x');",
    plusEq: "const a = document.createElement('a'); a.download = 'x'; a.href += 'x';", mkImg: "document.createElement('img')", mkScript: "document.createElement('script')", mkIframe: "document.createElement('iframe')",
  };
  Object.assign(bad, { elHttp: "const u = 'x'; el('a', { href: 'https://x.test', download: 'n' })", elData: "el('a', { href: 'data:text/csv,a', download: 'n' })", elNoDl: "const u = URL.createObjectURL(b); el('a', { href: u })", elImg: "const u = URL.createObjectURL(b); el('img', { src: u })",
    elScript: "el('script', {})", elForeign: "el('a', { href: getUrl(), download: 'n' })", elNonLiteral: "el(tagName, {})", dynAttr: "e.setAttribute(k, v)" });
  for (const [k, code] of Object.entries(bad)) assert.ok(scan('web/app.js', code).length > 0, k + ' was not refused: ' + code);
  assert.deepEqual(scan('web/app.js', "const url = URL.createObjectURL(new Blob([t])); el('a', { href: url, download: name }, 'Save')"), [], 'el anchor + blob + download is allowed');
  assert.deepEqual(scan('web/ui/dom.js', 'e.setAttribute(k, v)'), [], 'the el helper itself is the one allowed dynamic setAttribute');
  for (const code of ["const h = new URL(x, 'http://a.test').href;", 'if (a.href === b.href) go();', 'const h = a.href;', 'f(new URL(x).href)']) assert.deepEqual(scan('web/app.js', code.replace("'http://a.test'", 'base')), [], 'a read tripped the gate: ' + code);
});

test('S1.1d postMessage is allowed only as the Worker protocol in two exact files; wildcard targetOrigin, window/parent/top/opener and every other file still fail', () => {
  const W = 'web/worker/audit.worker.js', C = 'src/runtime/client.js';
  assert.deepEqual(scan(W, "self.onmessage = (e) => run(e.data, (x) => self.postMessage(x)); self.postMessage({ type: 'ready' });"), []);
  assert.deepEqual(scan(C, "w.postMessage({ type: MSG.RUN, id, input }, transferList(input));"), []);
  const bad = [[W, "self.postMessage(x, '*')"], [W, "self.postMessage(x, 'https://x.test')"], [W, 'self.postMessage(x, origin)'], [W, "window.postMessage(x, '*')"], [W, "parent.postMessage(x, '*')"], [W, 'top.postMessage(x)'], [W, 'postMessage(x)'], [W, 'globalThis.postMessage(x)'], [W, 'opener.postMessage(x)'], [W, "frames[0].postMessage(x, '*')"], [W, 'self.postMessage(x, [a], extra)'],
    [C, "w.postMessage(x, '*')"], [C, "window.postMessage(x, '*')"], [C, "self.postMessage(x)"], [C, 'other.postMessage(x)'], [C, 'window.parent.postMessage(x)'],
    ['web/app.js', 'w.postMessage(x)'], ['web/app.js', "window.postMessage(x, '*')"], ['src/runtime/other.js', 'self.postMessage(x)'], ['web/worker/other.js', 'self.postMessage(x)'], ['web/worker/audit.worker.js.js', 'self.postMessage(x)']];
  for (const [f, code] of bad) assert.ok(scan(f, code).some((h) => /postMessage/.test(h)), f + ' was not refused: ' + code);
});

test('S1.2 no network, storage, telemetry, eval or HTML-injection primitive appears in any file the browser can load (web/, src/, gen/, excluding the Node-only loopback server)', () => {
  const hits = []; const sources = new Map();
  for (const f of browserFiles()) { const src = f.endsWith('.js') || f.endsWith('.mjs') ? stripJsComments(read(f)) : read(f); sources.set(f, src); if (f.endsWith('.js') || f.endsWith('.mjs')) hits.push(...scan(f, src)); }
  const explained = new Set(PRIMITIVE_EXEMPTIONS.map((e) => e.hit));
  assert.deepEqual(hits.filter((h) => !explained.has(h)), [], 'a send, storage or injection primitive with no reasoned exemption');
  for (const e of PRIMITIVE_EXEMPTIONS) {
    assert.ok(hits.includes(e.hit), 'stale exemption, the hit is gone so the row must go: ' + e.hit);
    assert.ok(typeof e.reason === 'string' && e.reason.length >= 80, 'an exemption needs a reason that says why it is not egress: ' + e.hit);
    const path = e.hit.split(': ')[0]; const n = (sources.get(path)?.match(new RegExp(e.pattern, 'g')) ?? []).length;
    assert.equal(n, e.count, `${e.hit}: the file now has ${n} occurrences, the exemption was written for ${e.count}; a new use needs its own row and its own reason`);
  }
});

test('S1.3 HTML pages: no remote resource, no form, no iframe/object/embed, no inline script or handler, no link/meta tag that can fetch', () => {
  for (const f of ['web/index.html', 'web/methodology.html']) {
    const h = read(f);
    const bad = [];
    for (const m of h.matchAll(/<(script|link|img|iframe|frame|object|embed|audio|video|source|track|form|base|meta)\b([^>]*)>/gi)) {
      const tag = m[1].toLowerCase(), attrs = m[2];
      if (tag === 'meta') { if (/http-equiv\s*=\s*["']?refresh/i.test(attrs)) bad.push('meta refresh'); continue; }
      if (tag === 'script') { if (!/\bsrc\s*=\s*["'][^"':/]+\.js["']/.test(attrs) || /\bsrc\s*=\s*["'](https?:)?\/\//i.test(attrs)) bad.push('script not a local .js file: ' + attrs); if (/>\s*\S/.test(m[0] + '')) { /* body checked below */ } continue; }
      bad.push(`<${tag}${attrs}>`);
    }
    if (/<script\b[^>]*>\s*[^<\s]/i.test(h)) bad.push('inline script body');
    if (/\son[a-z]+\s*=/i.test(h)) bad.push('inline event handler');
    if (/\bping\s*=|\bsrcset\s*=|\bformaction\s*=|\bposter\s*=|<style[^>]*>[\s\S]*?(@import|url\s*\(\s*['"]?(https?:)?\/\/)/i.test(h)) bad.push('ping/srcset/formaction/poster/@import/remote url()');
    for (const a of h.matchAll(/<a\b([^>]*)>/gi)) { const href = (a[1].match(/href\s*=\s*["']([^"']*)["']/i) || [])[1] ?? ''; if (!/^([\w.-]+\.html|#[\w-]+)$/.test(href)) bad.push('anchor leaves the site or is not a local page: ' + href); }
    assert.deepEqual(bad, [], f);
  }
});

const CSP = (f) => { const m = read(f).match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/); assert.ok(m, f + ' has no CSP meta tag'); return Object.fromEntries(m[1].split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v]; })); };
test('S1.4 CSP on both pages: default-src none, connect-src none, no remote origin, no unsafe-eval, form-action and base-uri none', () => {
  for (const f of ['web/index.html', 'web/methodology.html']) {
    const c = CSP(f);
    assert.deepEqual(c['default-src'], ["'none'"], f); assert.deepEqual(c['connect-src'], ["'none'"], f); assert.deepEqual(c['form-action'], ["'none'"], f); assert.deepEqual(c['base-uri'], ["'none'"], f);
    assert.deepEqual(c['img-src'], ['data:'], f); assert.ok(!c['font-src'] && !c['frame-src'] && !c['worker-src'] && !c['object-src'] && !c['media-src'] && !c['manifest-src'], f + ': directives that would loosen default-src none');
    for (const [k, v] of Object.entries(c)) for (const s of v) { assert.ok(!/^(https?:|wss?:|\*|\/\/)/.test(s) && s !== 'blob:' && s !== "'unsafe-eval'" && s !== "'wasm-unsafe-eval'" && s !== "'unsafe-hashes'", `${f} ${k} allows ${s}`); if (s === "'unsafe-inline'") assert.equal(k, 'style-src', `${f}: unsafe-inline only allowed for style-src`); }
  }
  assert.deepEqual(CSP('web/index.html')['script-src'], ["'self'"]);
  assert.equal(CSP('web/methodology.html')['script-src'], undefined, 'methodology page runs no script');
});

test('S1.1e every URL-allow-listed file is data only: each statement is `export const NAME = <JSON literal>;` (so a URL in it can be a citation and never code)', () => {
  for (const rel of URL_EXEMPTIONS.filter((e) => e.kind === 'data-only').map((e) => e.path)) { if (!existsSync(ROOT + rel)) continue; const src = read(rel).replace(/^\/\/[^\n]*\n/gm, '');
    assert.equal(src.split(/^export const /m)[0].trim(), '', rel + ': code before the first export'); const parts = src.split(/^export const /m).slice(1); assert.ok(parts.length >= 1, rel);
    for (const p of parts) { const m = p.match(/^([A-Z_0-9]+) = ([\s\S]*?);\s*$/); assert.ok(m, rel + ': a statement is not export const NAME = literal;'); assert.doesNotThrow(() => JSON.parse(m[2]), rel + ': ' + m[1] + ' is not a JSON literal'); } }
});

test('S1.1f the exact-literal exemption in src/runtime/client.js covers only that token: any other URL, or the same host with a different path, still fails', () => {
  const ok = "const b = 'http://page.invalid/';";
  assert.deepEqual(scan('src/runtime/client.js', ok).filter((x) => /remote URL/.test(x)), []);
  for (const bad of ["const b = 'http://page.invalid/x';", "const b = 'https://page.invalid/';", "const b = 'http://example.test/';", ok + " const c = 'https://evil.test/';"]) assert.ok(scan('src/runtime/client.js', bad).some((x) => /remote URL/.test(x)), bad);
  assert.ok(scan('src/other.js', ok).some((x) => /remote URL/.test(x)), 'the exemption must not apply to other files');
});

test('S1.1g the exemption registry is complete: every path in it is unique and has a reason and a proof, and no file outside it is exempt', () => {
  const paths = URL_EXEMPTIONS.map((e) => e.path); assert.equal(new Set(paths).size, paths.length, 'duplicate row');
  for (const e of URL_EXEMPTIONS) { assert.ok(e.reason && e.proof && ['data-only', 'citation-text', 'exact-literal'].includes(e.kind), e.path); }
  assert.deepEqual([...URL_TEXT_ALLOWED].sort(), URL_EXEMPTIONS.filter((e) => e.kind !== 'exact-literal').map((e) => e.path).sort());
});

// S1.1h: allow-list by FIELD NAME and structure, not by URL pattern. In a data-only file a URL may sit only in a citation field (source, sources, sourceUrls) or inside a prose field (policy, route, closedStatus, note, reportFields) where it is part of a sentence.
// A URL under any other key, a bare URL in a prose field, and any key named like something a program would open or fetch (url, href, src, uri, link, endpoint, action, api*, fetch*, download*, ping, poster) all fail.
// What would make this wrong: a program that reads a citation field and opens it. S1.2 bans every network primitive in shipped code, so there is no such reader today; this test plus S1.2 together are the distinction between "a string in a field nobody fetches" and "a string something might fetch".
export const CITATION_KEYS = new Set(['source', 'sources', 'sourceUrls']);
export const PROSE_KEYS = new Set(['policy', 'route', 'closedStatus', 'note', 'reportFields']);
const FETCHABLE_KEY = /^(url|urls|href|src|srcset|uri|link|links|endpoint|endpoints|action|api\w*|fetch\w*|download\w*|ping|poster)$/i;
const URL_IN_TEXT = /\b(?:https?:\/\/|www\.)\S+/i;
export function urlFieldProblems(value, where = '') {
  const out = [];
  (function walk(o, key, path) {
    if (typeof o === 'string') {
      if (!URL_IN_TEXT.test(o)) return;
      if (CITATION_KEYS.has(key)) return;
      if (PROSE_KEYS.has(key)) { if (/^\s*(?:https?:\/\/|www\.)\S+\s*$/i.test(o)) out.push(`${where}${path}: a bare URL in prose field "${key}"`); return; }
      out.push(`${where}${path}: URL under field "${key}"`);
    } else if (Array.isArray(o)) o.forEach((x, i) => walk(x, key, `${path}[${i}]`));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (FETCHABLE_KEY.test(k)) out.push(`${where}${path}.${k}: a key named like something to fetch or open`); walk(v, k, `${path}.${k}`); }
  })(value, '(root)', '');
  return out;
}
test('S1.1h in every data-only file a URL sits only in a citation field or inside a prose sentence, and no key is named like an endpoint', () => {
  for (const rel of URL_EXEMPTIONS.filter((e) => e.kind === 'data-only').map((e) => e.path)) { if (!existsSync(ROOT + rel)) continue;
    const src = read(rel).replace(/^\/\/[^\n]*\n/gm, '');
    for (const part of src.split(/^export const /m).slice(1)) { const m = part.match(/^([A-Z_0-9]+) = ([\s\S]*?);\s*$/); assert.ok(m, rel); assert.deepEqual(urlFieldProblems(JSON.parse(m[2]), rel + ' ' + m[1]), []); } }
});
test('S1.1i the field rule can see what it guards: a URL under an endpoint-like or unknown field, a bare URL in prose, and an endpoint-named key all fail; citations and sentences pass', () => {
  assert.deepEqual(urlFieldProblems({ source: 'https://a.test/x', sources: ['https://a.test/y'], sourceUrls: ['https://a.test/z'], note: 'See https://a.test/n for the rule.' }), []);
  for (const bad of [{ endpoint: 'https://a.test/x' }, { url: 'https://a.test/x' }, { href: 'x' }, { data: { link: 'https://a.test/x' } }, { title: 'https://a.test/x' }, { note: 'https://a.test/x' }, { items: [{ api: 1 }] }, { rate: 'www.a.test' }]) assert.ok(urlFieldProblems(bad).length > 0, JSON.stringify(bad));
});
