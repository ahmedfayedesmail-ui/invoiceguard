// S5: every privacy or offline claim in seller-facing text is registered and mapped to a test that proves it. S6: supply chain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, shippedFiles } from './helpers.js';

// Claim registry. re = finds the claim text, test = the test in test/f-safety whose passing run substantiates it.
// An unregistered claim fails S5.1 on purpose: add the proof first, then the entry. test starting with NONE = not substantiated, must be removed or reworded.
export const CLAIMS = [
  { re: /read(s)? (on|by) this page only/i, test: 'browser-egress S2.1 (no request) + S2.2 (no storage)' },
  { re: /never sent anywhere/i, test: 'browser-egress S2.1 (canary server never reached) + S2.2 (hostile-file journey, no request carries user data) + net-static S1.2 (no send primitive in any shipped file)' },
  { re: /code makes no network requests, its security policy blocks them/i, test: 'net-static S1.2/S1.4 (every send primitive banned in shipped files; policy string checked) + browser-egress S2.1 (15 send routes, every attempt blocked by CSP, canary zero hits)' },
  { re: /a test tries every route a page can use to send data and finds none/i, test: 'browser-egress S2.1 (15 routes tried: fetch, xhr, beacon, websocket, eventsource, worker, blob worker, img, script, css, link-prefetch, iframe, form)' },
  { re: /loads it from where it is hosted; your files are not part of that/i, test: 'browser-egress S2.1/S2.2 (only own files requested; no request path or URL carries user data)' },
  { re: /does not use browser storage|closing the tab discards everything/i, test: 'browser-egress S2.2 (no localStorage, sessionStorage, cookie, IndexedDB, Cache, service worker)' },
  { re: /keeps nothing after you close it/i, test: 'browser-egress S2.2 (no localStorage, sessionStorage, cookie, IndexedDB, Cache, service worker)' },
  { re: /Nothing was sent anywhere/i, test: 'browser-egress S2.1 + S2.2' },
  { re: /Nothing from this file is in use/i, test: 'ui.test.js P1-1 (failed upload clears state)' },
];
// Phrasings that must NOT ship: a claim the page cannot prove. The first is the removed Resource Timing counter (BUG S-1).
export const BANNED_CLAIMS = [/Network requests made since the page loaded/, /\b0 network requests\b/i, /no network requests? (were |was )?made/i];
// Removed 10:17: /makes no network request/i. It was banned with the S-1 counter. The shipped sentence "The page's code makes no network requests, its security policy blocks them" is a claim about the code and the policy, and it is registered above with the tests that prove it (static ban of every send primitive, 15-route canary test). The counter-style phrasings stay banned.
const WORDS = /\b(offline|private(ly)?|privacy|secure(ly)?|encrypt\w*|anonymous\w*|confidential|never (leaves|sent|uploaded)|no (network|upload|tracking|telemetry|analytics|server)|not (uploaded|sent|stored|shared|tracked)|nothing (is |was )?(sent|stored|uploaded|leaves|leaving)|(sent|uploaded|stored) anywhere|stays? (on|in) (this|your)|keeps nothing|on this page only|your (data|files?) (stay|never)|network (request|call|connection)|browser storage|discards everything|read (on|by) this page|refuse (any|every))\b/i;
// Sentences that hit WORDS but make no privacy claim (exact text, each with the reason). Anything else must be registered.
export const NOT_A_CLAIM = [/Check that the file was not uploaded twice\./, /^Privacy$/]; // first: duplicate-row advice about uploading the same file twice, says nothing about where data goes. second: the one-word badge label beside the registered privacy sentence
const sentences = (s) => s.split(/(?<=[.!?])\s+|<[^>]+>/).map((x) => x.trim()).filter(Boolean);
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

const lock = () => JSON.parse(read('package-lock.json')); const pkg = () => JSON.parse(read('package.json'));
test('S6.1 no runtime dependency, no install-time script, dev dependency set is exactly puppeteer-core', () => {
  const p = pkg(); for (const k of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies']) assert.equal(p[k], undefined, k);
  for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(p.scripts?.[k], undefined, 'install-time script ' + k);
  assert.deepEqual(Object.keys(p.devDependencies ?? {}).sort(), ['puppeteer-core'], 'dev dependency set changed: review it');
});
test('S6.2 browser-loaded code imports only relative project files: no bare specifier, no node: module, no URL', () => {
  for (const f of shippedFiles().filter((x) => /\.m?js$/.test(x))) for (const m of read(f).matchAll(/(?:^|\n)\s*(?:import|export)\b[^;'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)) { const s = m[1] ?? m[2]; assert.ok(/^\.\.?\//.test(s), `${f} imports ${s}`); }
});
test('S6.3 lockfile: every package is dev-only, from registry.npmjs.org, has an integrity hash, runs no install script', () => {
  const bad = []; for (const [k, v] of Object.entries(lock().packages)) { if (!k) continue; if (!v.dev) bad.push(k + ': not dev-only'); if (!/^https:\/\/registry\.npmjs\.org\//.test(v.resolved ?? '')) bad.push(k + ': resolved ' + v.resolved); if (!/^sha(512|384|256)-/.test(v.integrity ?? '')) bad.push(k + ': no integrity'); if (v.hasInstallScript) bad.push(k + ': install script'); }
  assert.deepEqual(bad, []);
});
test('S6.4 the dev dependency tree stays under 40 packages and uses only permissive licenses', () => {
  const lic = new Map(); for (const [k, v] of Object.entries(lock().packages)) if (k) lic.set(k, v.license ?? 'UNKNOWN');
  assert.ok(lic.size < 40, 'tree grew to ' + lic.size);
  for (const [n, l] of lic) assert.match(String(l), /^(MIT|ISC|Apache-2\.0|BSD-[23]-Clause|0BSD|BlueOak-1\.0\.0|MIT-0|CC0-1\.0|Python-2\.0|\(.*\))$/, n + ' license ' + l);
});
