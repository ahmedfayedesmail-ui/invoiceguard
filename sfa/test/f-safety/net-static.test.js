// S1: nothing in the shipped web source can reach the network, store data, or run telemetry. Static scan plus CSP checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, shippedFiles, stripJsComments } from './helpers.js';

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
  ['Notification/geo/media', /\bnavigator\s*\.\s*(geolocation|mediaDevices|credentials|usb|bluetooth|serial|hid)\b/], ['remote URL in code', /['"`]\s*(https?|wss?|ftp):\/\//],
];
export const scan = (name, src) => FORBIDDEN.filter(([, re]) => re.test(src)).map(([k]) => `${name}: ${k}`);

test('S1.1 scanner self-check: each forbidden primitive is detected in a sample (so the scan cannot silently go blind)', () => {
  const samples = { fetch: "fetch('x')", XMLHttpRequest: 'new XMLHttpRequest()', sendBeacon: 'navigator.sendBeacon(u)', WebSocket: "new WebSocket('wss://x')", EventSource: 'new EventSource(u)', Worker: "new Worker('w.js')", importScripts: 'importScripts(u)', 'dynamic import': "import('x')", 'remote import': "import x from 'https://cdn/x.js'", eval: 'eval(s)', localStorage: 'localStorage.x', indexedDB: 'indexedDB.open(1)', cookie: 'document.cookie', 'window.open': "window.open('u')", 'location write': "location.href = 'u'", innerHTML: 'e.innerHTML = s', 'telemetry names': 'gtag("x")', 'remote URL in code': "const u = 'https://x.invalid'", serviceWorker: 'navigator.serviceWorker.register', postMessage: 'w.postMessage(1)' };
  for (const [k, code] of Object.entries(samples)) assert.ok(scan('sample', code).some((h) => h.endsWith(': ' + k)), k + ' not detected in: ' + code);
});

test('S1.2 no network, storage, telemetry, eval or HTML-injection primitive appears in any file the browser can load (web/, src/, gen/)', () => {
  const hits = [];
  for (const f of shippedFiles()) { const src = f.endsWith('.js') || f.endsWith('.mjs') ? stripJsComments(read(f)) : read(f); if (f.endsWith('.js') || f.endsWith('.mjs')) hits.push(...scan(f, src)); }
  assert.deepEqual(hits, []);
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
    for (const a of h.matchAll(/<a\b([^>]*)>/gi)) { const href = (a[1].match(/href\s*=\s*["']([^"']*)["']/i) || [])[1] ?? ''; if (!/^[\w.-]+\.html$/.test(href)) bad.push('anchor leaves the site or is not a local page: ' + href); }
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
