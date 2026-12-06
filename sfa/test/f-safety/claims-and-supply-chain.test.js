// S5: every privacy or offline claim in seller-facing text is registered and mapped to a test that proves it. S6: supply chain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, shippedFiles, browserFiles } from './helpers.js';

// Claim registry. re = finds the claim text, test = the test in test/f-safety whose passing run substantiates it.
// An unregistered claim fails S5.1 on purpose: add the proof first, then the entry. test starting with NONE = not substantiated, must be removed or reworded.
export const CLAIMS = [
  { re: /Everything runs inside this page: the file is read here and is not sent anywhere/, test: 'p-verify PU9 (real Chrome: every request goes to the page origin, a fetch is blocked by CSP) + net-static S1.2 (no send primitive in any shipped file)' }, // named test change by Pick A
  { re: /Nothing is stored between visits/, test: 'office-storage S2.3 (no storage primitive in web/office; web/verify is covered by net-static S1.2 which bans every storage primitive in all shipped files)' }, // named test change by Pick A
  { re: /These records are pseudonymous, not anonymous: a file holder can test guessed lines using the stored salt/, test: 'b2-workspace fp-r1 FPR1-2 privacy + line-fingerprint canonical identity and salt storage tests' },
  { re: /read(s)? (on|by) this page only/i, test: 'browser-egress S2.1 (no request) + S2.2 (no storage)' },
  { re: /CSV or TSV[^\n]*the file is read in this browser, nothing is sent anywhere/, test: 'browser-egress S2.1 (no request leaves the page) + S2.2 (no storage) + net-static S1.2 (no send primitive in any shipped file)' }, // the home screen drop zone, added 00:58: the claim was in the product and had no registry entry
  { re: /never sent anywhere/i, test: 'browser-egress S2.1 (canary server never reached) + S2.2 (hostile-file journey, no request carries user data) + net-static S1.2 (no send primitive in any shipped file)' },
  { re: /code makes no network requests, its security policy blocks them/i, test: 'net-static S1.2/S1.4 (every send primitive banned in shipped files; policy string checked) + browser-egress S2.1 (15 send routes, every attempt blocked by CSP, canary zero hits)' },
  { re: /a test tries every route a page can use to send data and finds none/i, test: 'browser-egress S2.1 (15 routes tried: fetch, xhr, beacon, websocket, eventsource, worker, blob worker, img, script, css, link-prefetch, iframe, form)' },
  { re: /loads it from where it is hosted; your files are not part of that/i, test: 'browser-egress S2.1/S2.2 (only own files requested; no request path or URL carries user data)' },
  { re: /does not use browser storage|closing the tab discards everything/i, test: 'browser-egress S2.2 (no localStorage, sessionStorage, cookie, IndexedDB, Cache, service worker)' },
  { re: /keeps nothing after you close it/i, test: 'browser-egress S2.2 (no localStorage, sessionStorage, cookie, IndexedDB, Cache, service worker)' },
  { re: /Nothing was sent anywhere/i, test: 'browser-egress S2.1 + S2.2' },
  { re: /Nothing from this file is in use/i, test: 'ui.test.js P1-1 (failed upload clears state)' },
  { re: /Nothing is uploaded: this page opens no connection/i, test: 'b7-office office-page.test.js (Chrome: zero external requests over the whole flow; CSP connect-src none)' },
  { re: /Nothing is uploaded\./, test: 'attention inbox.ui.test.js + workspace-open.ui.test.js (real Chrome: every request is same-origin or data: across the demo flow and the open-real-workspace flow; the static scan bans send/storage primitives in every page file) + net-static S1.2 (no send primitive in any shipped file)' }, // the office page and the workspace page, exact sentence: they relied on the broad /nothing is uploaded/i entry until 01:02
  { re: /Read from the file you opened; nothing is uploaded/i, test: 'attention inbox.ui.test.js + workspace-open.ui.test.js (real Chrome: every request is same-origin or data: across the demo flow and the open-real-workspace flow; the static scan in inbox.ui.test.js bans send/storage primitives in every page file incl. attention-workspace.js) + net-static S1.2 (no send primitive in any shipped file)' }, // attention inbox: header and source line. Narrowed 01:02 from /nothing is uploaded/i, which matched ANY future sentence containing that phrase and could pass a claim nobody reviewed; S5.1 now names a new sentence instead of hiding it behind this entry.
  { re: /The workspace was changed while the check ran, so nothing was stored\./, test: 'b2-workspace b2b-ui-race.test.js UI-R1/UI-R2 (mid-check workspace change is refused; the period lands in the workspace the check began in or nowhere)' },
  { re: /They are not anonymous\./, test: 'n1-timeline persist P4 (feeDigest holds only the documented fields; SKU and fee-line labels are stored in plain text, stated as such) + b2-workspace FPR1-2 (lineFingerprints hold no raw identifier)' },
  { re: /keeps nothing between visits/i, test: 'f-safety office-storage S2.3 (no storage or send primitive in any office page file) + b7-office office-page.test.js (zero external requests, CSP connect-src none)' },
];
// Phrasings that must NOT ship: a claim the page cannot prove. The first is the removed Resource Timing counter (BUG S-1).
export const BANNED_CLAIMS = [/Network requests made since the page loaded/, /\b0 network requests\b/i, /no network requests? (were |was )?made/i];
// Removed 10:17: /makes no network request/i. It was banned with the S-1 counter. The shipped sentence "The page's code makes no network requests, its security policy blocks them" is a claim about the code and the policy, and it is registered above with the tests that prove it (static ban of every send primitive, 15-route canary test). The counter-style phrasings stay banned.
const WORDS = /\b(offline|private(ly)?|privacy|secure(ly)?|encrypt\w*|anonymous\w*|confidential|never (leaves|sent|uploaded)|no (network|upload|tracking|telemetry|analytics|server)|not (uploaded|sent|stored|shared|tracked)|nothing (is |was )?(sent|stored|uploaded|leaves|leaving)|(sent|uploaded|stored) anywhere|stays? (on|in) (this|your)|keeps nothing|on this page only|your (data|files?) (stay|never)|network (request|call|connection)|browser storage|discards everything|read (on|by) this page|refuse (any|every))\b/i;
// Sentences that hit WORDS but make no privacy claim (exact text, each with the reason). Anything else must be registered.
export const NOT_A_CLAIM = [/Check that the file was not uploaded twice\./, /^Privacy$/, /^It is client-confidential data/]; // third: classifies the workspace FILE's contents and advises where to keep it; it claims nothing about what the page does // first: duplicate-row advice about uploading the same file twice, says nothing about where data goes. second: the one-word badge label beside the registered privacy sentence
// Each string literal is its own candidate sentence. Splitting on punctuation and tags alone joined a run of short literals
// into one blob, so an unregistered claim was reported as a fragment of source code (", text: label }), el(") instead of the
// sentence a reader would recognise. A literal is the unit that reaches the page, so it is the unit checked and reported.
const sentences = (s) => s.split(/\n+|<[^>]+>|(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
const texts = () => shippedFiles().filter((x) => /web\/|src\/export|src\/report/.test(x)).map((f) => { const src = read(f); return [f, f.endsWith('.html') ? src.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ') : [...src.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n]){12,})\1/g)].map((m) => m[2]).join('\n')]; });

test('S5.1 every privacy / offline / network claim in the UI, methodology page and report strings is registered with a proving test', () => {
  const unregistered = [];
  for (const [f, text] of texts()) for (const s of sentences(text)) if (WORDS.test(s) && !NOT_A_CLAIM.some((re) => re.test(s)) && !CLAIMS.some((c) => c.re.test(s))) unregistered.push(`${f}: ${s.slice(0, 140)}`);
  assert.deepEqual(unregistered, [], 'unregistered claims: add a proving test and a CLAIMS entry, or remove the claim');
});

test('S5.2 [was BUG S-1] no shipped claim is unsubstantiated: the counter that could not see blocked attempts is gone and no registry entry is NONE', () => {
  const blob = shippedFiles().map(read).join('\n');
  assert.deepEqual(CLAIMS.filter((c) => c.test.startsWith('NONE')).map((c) => String(c.re)), [], 'a registered claim has no proof');
  assert.deepEqual(BANNED_CLAIMS.filter((re) => re.test(blob)).map(String), [], 'a removed or unprovable claim is back in the shipped text');
});

test('S5.3 every registered claim still appears in shipped text (stale registry entries are removed)', () => {
  const blob = shippedFiles().map(read).join('\n'); for (const c of CLAIMS) assert.ok(c.re.test(blob), 'registry entry no longer in the product: ' + c.re);
});

// S6.1 runtime allowlist. A runtime dependency is code that ships to the seller's browser, so it is held tighter than a
// dev dependency: named here on purpose, pinned to one exact version (no ^ and no ~), and the only entry is the table core
// the findings table is built on, vendored under web/app/vendor and never fetched at runtime.
export const RUNTIME_DEPS = { '@tanstack/table-core': '8.21.3' };
const lock = () => JSON.parse(read('package-lock.json')); const pkg = () => JSON.parse(read('package.json'));
test('S6.1 no unlisted runtime dependency, no install-time script, dev dependency set is exactly puppeteer-core', () => {
  const p = pkg(); for (const k of ['optionalDependencies', 'peerDependencies', 'bundledDependencies']) assert.equal(p[k], undefined, k);
  assert.deepEqual(Object.keys(p.dependencies ?? {}).sort(), Object.keys(RUNTIME_DEPS).sort(), 'runtime dependency set changed: review it');
  for (const [name, want] of Object.entries(RUNTIME_DEPS)) {
    const got = p.dependencies?.[name];
    assert.equal(got, want, name + ' must be pinned to the reviewed version ' + want + ', not ' + got);
    assert.match(String(got), /^\d+\.\d+\.\d+$/, name + ' is not an exact version: ' + got);
  }
  for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(p.scripts?.[k], undefined, 'install-time script ' + k);
  assert.deepEqual(Object.keys(p.devDependencies ?? {}).sort(), ['puppeteer-core'], 'dev dependency set changed: review it');
});
test('S6.2 browser-loaded code imports only relative project files: no bare specifier, no node: module, no URL', () => {
  for (const f of browserFiles().filter((x) => /\.m?js$/.test(x))) for (const m of read(f).matchAll(/(?:^|\n)\s*(?:import|export)\b[^;'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)) { const s = m[1] ?? m[2]; assert.ok(/^\.\.?\//.test(s), `${f} imports ${s}`); }
});
test('S6.2b no browser file imports the loopback server, and the pages load no server module', () => {
  const server = browserFiles().filter((f) => /\.m?js$/.test(f)).flatMap((f) => [...read(f).matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)].map((m) => [f, m[1]])).filter(([, s]) => /(^|\/)server\//.test(s));
  assert.deepEqual(server, [], 'a browser file imports server code: ' + JSON.stringify(server));
  for (const h of ['web/index.html', 'web/methodology.html']) assert.equal(/src\/server\//.test(read(h)), false, h + ' loads server code');
});
test('S6.3 lockfile: every package is dev-only or the reviewed runtime package, from registry.npmjs.org, has an integrity hash, runs no install script', () => {
  const bad = []; for (const [k, v] of Object.entries(lock().packages)) { if (!k) continue; if (!v.dev && !(k.replace(/^node_modules\//, '') in RUNTIME_DEPS)) bad.push(k + ': not dev-only'); if (!/^https:\/\/registry\.npmjs\.org\//.test(v.resolved ?? '')) bad.push(k + ': resolved ' + v.resolved); if (!/^sha(512|384|256)-/.test(v.integrity ?? '')) bad.push(k + ': no integrity'); if (v.hasInstallScript) bad.push(k + ': install script'); }
  assert.deepEqual(bad, []);
  for (const [name, want] of Object.entries(RUNTIME_DEPS)) {
    assert.equal(lock().packages['node_modules/' + name]?.version, want, 'the lock installs ' + name + ' at a version the allowlist does not name');
    assert.equal(lock().packages['']?.dependencies?.[name], want, 'the lock root still asks for ' + name + ' at ' + lock().packages['']?.dependencies?.[name] + ': npm would resolve it by range, not to the reviewed version');
  }
});
test('S6.4 the dev dependency tree stays under 40 packages and uses only permissive licenses', () => {
  const lic = new Map(); for (const [k, v] of Object.entries(lock().packages)) if (k) lic.set(k, v.license ?? 'UNKNOWN');
  assert.ok(lic.size < 40, 'tree grew to ' + lic.size);
  for (const [n, l] of lic) assert.match(String(l), /^(MIT|ISC|Apache-2\.0|BSD-[23]-Clause|0BSD|BlueOak-1\.0\.0|MIT-0|CC0-1\.0|Python-2\.0|\(.*\))$/, n + ' license ' + l);
});
