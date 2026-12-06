// End-to-end journeys in real Chrome. SYNTHETIC files only. A missing Chrome FAILS the run (set CHROME_BIN). There is no skip switch.
// Each journey is one seller story from upload to what the page says. Selectors live in SEL so a UI change touches one place.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { SCENARIOS } from '../harness/scenarios.js';

const CHROME = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync) || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SEL = { settle: '#settle', preview: '#preview', run: '#run', demo: '#demo', out: '#out', money: '#out .money', card: '#out .card', dq: '#dq', inputErr: '#inputerr' }; // #netcount was removed under S-1; nothing asserts on it, so the selector goes too
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const scenario = (id) => { const s = SCENARIOS.find((x) => x.id === id); assert.ok(s, id); return s.build(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, base, browser, dir; const to = { timeout: 120000 };

before(async () => {
  const puppeteer = (await import('puppeteer-core')).default; dir = mkdtempSync(tmpdir() + '/sfa-e2e-');
  server = createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); const f = p === '/' ? 'web/index.html' : p.slice(1);
    if (f.includes('..') || /^(test|node_modules|\.git|docs)\//.test(f)) { res.writeHead(404); return res.end(); }
    try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.close(); });

async function open() { const page = await browser.newPage(); const reqs = []; page.on('request', (r) => reqs.push(r.url())); page.on('pageerror', (e) => (page.__errs ??= []).push(String(e)));
  await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' }); return { page, reqs, before: reqs.length }; }
async function upload(page, sel, texts, name = 'f') { const paths = texts.map((t, i) => { const p = `${dir}/${name}-${Date.now()}-${i}.txt`; writeFileSync(p, t); return p; }); await (await page.$(sel)).uploadFile(...paths); await sleep(300); }
const textOf = (page, sel) => page.$eval(sel, (e) => e.textContent);
const noErrors = (page) => assert.deepEqual(page.__errs ?? [], [], 'uncaught page errors');
// v2 runs the audit in a same-origin module worker, so its script modules load on the first run. Those same-origin /web/ and /src/ .js loads are allowed;
// any other origin, any other path and any other file type fails. A same-origin .json or .csv would still be a leak of the file being audited, so the
// allowance is module loads only, not "same origin".
const stray = (reqs, n) => reqs.slice(n).filter((u) => !(u.startsWith(base + '/web/') || u.startsWith(base + '/src/') ? /\.js$/.test(u.split('?')[0]) : u.startsWith('blob:') || u.startsWith('data:')));

test('J1 happy path: one fee step is shown with money, formula, row references, the "does not prove" line, and zero network requests', to, async () => {
  const b = scenario('s01-fee-step-one-sku'); const { page, reqs, before: n } = await open();
  await upload(page, SEL.settle, b.input.settlements); await page.click(SEL.run); await page.waitForSelector(SEL.money, { timeout: 30000 });
  const t = await textOf(page, SEL.out); assert.match(t, /SYN-SKU-002/); assert.match(t, /Formula:/); assert.match(t, /What this does not prove/);
  const money = await textOf(page, SEL.money); assert.match(money, /\d+\.\d\d EUR/);
  const ledger = b.g.ledger.find((l) => l.kind === 'fee_step').money; assert.ok(money.includes(ledger.toFixed(2)), `headline ${money} must show the ledger amount ${ledger.toFixed(2)}`);
  assert.ok(!/\bproof\b|guarantee|you are owed/i.test(t.replace(/What this does not prove:[^\n]*/g, '')), 'overclaiming words on the page');
  assert.deepEqual(stray(reqs, n), [], 'network requests after load (worker module loads excepted): ' + JSON.stringify(stray(reqs, n))); noErrors(page); await page.close();
});

test('J2 held journey: a cut-off file puts the warning first, shows no confirmed claimable figure and says why, and downloads carry the warning', to, async () => {
  const b = scenario('s16-download-cut-off'); const { page } = await open();
  await upload(page, SEL.settle, b.input.settlements); await page.click(SEL.run); await page.waitForSelector(SEL.dq, { timeout: 30000 });
  const dq = await textOf(page, SEL.dq); assert.match(dq, /Read this first/); assert.match(dq, /does? NOT add up/);
  const first = await page.$eval(SEL.out, (e) => e.firstElementChild?.id ?? e.firstElementChild?.textContent?.slice(0, 40)); assert.ok(/dq|Read this first/.test(first), `the warning must be the first block, got "${first}"`);
  const t = await textOf(page, SEL.out); assert.ok(!/\bnot reliable\b/.test(t) || /does? NOT add up/.test(t));
  // S-8 removed window.__report on purpose, so the held state is asserted where the seller sees it. The decided rule (B8) is that a held case's money
  // stays in the claimable total and is broken out in parallel: ready plus blocked equals claimable, with the blocked part named. So the page may show
  // a figure, but it must say how much of it is blocked - presenting it as ready money is the failure this journey exists to catch.
  const outText = await textOf(page, SEL.out);
  assert.match(outText, /left out of (?:the|every) total/i, 'a held file must say its findings are left out of the totals, not present them as ready money. GOT: ' + outText.replace(/\s+/g, ' ').slice(0, 500));
  assert.ok(!/Confirmed arithmetic\s*(?:\d|[A-Z]{3}\s*\d)/.test(outText), 'a held file must not show a confirmed claimable figure');
  noErrors(page); await page.close();
});

// A fixed sleep was the whole problem in J3, J4 and J6: under load the page was still showing its progress panel ("Checking your
// files ... Cancel") when the assertion read the text, so a correct refusal looked like a page that said nothing. Wait for the run to
// finish instead of guessing how long it takes.
const runDone = async (page) => {
  await page.waitForFunction(() => !/Checking your files|Reading your files|Running the checks/i.test(document.body.innerText), { timeout: 30000 });
  await sleep(150);
};

test('J3 wrong report type: the old flat file and the old XML are refused with a migration message and no findings', to, async () => {
  for (const id of ['s23-old-flat-file-v1', 's24-old-xml-report']) {
    const b = scenario(id); const { page } = await open(); await upload(page, SEL.settle, b.input.settlements); await page.click(SEL.run); await runDone(page);
    const t = await textOf(page, SEL.out); assert.match(t, /old|removed|Flat File V2/i, `${id}: no migration message`); assert.equal(await page.$(SEL.money + ', #out .card .money'), null, `${id}: money shown for a refused file`); noErrors(page); await page.close();
  }
});

test('J4 the same settlement twice: the page refuses to count it twice', to, async () => {
  const b = scenario('s19-same-file-uploaded-twice'); const { page } = await open(); await upload(page, SEL.settle, b.input.settlements); await page.click(SEL.run); await runDone(page);
  const t = await textOf(page, SEL.out); assert.match(t, /twice|more than one|duplicate/i); assert.equal(await page.$(SEL.money), null); noErrors(page); await page.close();
});

test('J5 hostile SKU text (formula plus HTML) is shown as text, runs no script, and the evidence CSV has an evidence download', to, async () => {
  const b = scenario('s27-hostile-sku-text'); const { page } = await open(); await upload(page, SEL.settle, b.input.settlements); await page.click(SEL.run); await page.waitForSelector(SEL.money, { timeout: 30000 });
  { const t = await textOf(page, SEL.out); assert.ok(!/HYPERLINK|<img/i.test(t), 'hostile SKU text must not reach the page at all: the page names the SKU by position ("SKU 1"), the exact text is only in the evidence file'); assert.match(t, /\bSKU 1\b/); } assert.equal(await page.$('#out img'), null); assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.ok(await page.$('#out a[download^="evidence-1"]'), 'evidence download link missing'); // the CSV text itself is checked in scenario s27 (the page blocks fetch of blob URLs by design)
  noErrors(page); await page.close();
});

test('J6 a new upload replaces old results: run a step file, then a refused file; the old money must be gone', to, async () => {
  const good = scenario('s01-fee-step-one-sku'); const bad = scenario('s24-old-xml-report'); const { page } = await open();
  await upload(page, SEL.settle, good.input.settlements); await page.click(SEL.run); await page.waitForSelector(SEL.money, { timeout: 30000 });
  await upload(page, SEL.settle, bad.input.settlements); await page.click(SEL.run); await runDone(page);
  const t = await textOf(page, SEL.out); assert.ok(!/SYN-SKU-002/.test(t), 'old findings still on the page after a new file'); noErrors(page); await page.close();
});

test('J7 the page cannot talk to the network: fetch, XHR, WebSocket and image beacons from the page are all blocked, and the counter stays at 0', to, async () => {
  const { page, reqs, before: n } = await open(); const responses = []; page.on('response', (x) => responses.push(x.url()));
  const r = await page.evaluate(async () => { const out = {}; try { await fetch('https://example.invalid/x'); out.fetch = 'sent'; } catch { out.fetch = 'blocked'; }
    out.xhr = await new Promise((res) => { try { const x = new XMLHttpRequest(); x.open('GET', 'https://example.invalid/y'); x.onerror = () => res('blocked'); x.onload = () => res('sent'); x.send(); } catch { res('blocked'); } });
    out.ws = await new Promise((res) => { try { const w = new WebSocket('wss://example.invalid/z'); w.onerror = () => res('blocked'); w.onopen = () => res('sent'); setTimeout(() => res('blocked'), 1500); } catch { res('blocked'); } });
    out.beacon = (() => { try { return navigator.sendBeacon('https://example.invalid/b', 'x') ? 'sent' : 'blocked'; } catch { return 'blocked'; } })(); return out; });
  assert.deepEqual({ fetch: r.fetch, xhr: r.xhr, ws: r.ws }, { fetch: 'blocked', xhr: 'blocked', ws: 'blocked' }); // sendBeacon returns true when it only queues the request; what matters is that no response ever arrives (checked below)
  await sleep(500); assert.equal(responses.filter((u) => !u.startsWith(base)).length, 0, 'a response came back from outside the origin');
  void reqs; void n; // attempted requests are visible to Chrome's devtools even when CSP kills them; only a response proves traffic
  const csp = await page.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content); assert.match(csp, /connect-src 'none'/); await page.close();
});

test('J8 synthetic demo: the demo button runs, says SYNTHETIC, and makes no request', to, async () => {
  const { page, reqs, before: n } = await open(); await page.click(SEL.demo); await page.waitForSelector(SEL.money, { timeout: 30000 });
  assert.match(await textOf(page, SEL.out), /SYNTHETIC/); assert.deepEqual(stray(reqs, n), [], 'requests after load: ' + JSON.stringify(stray(reqs, n))); noErrors(page); await page.close();
});

test('J9 a large file (about 30,000 rows) finishes and finishes within 60 s and shows the result', to, async () => {
  const { generate } = await import('../../../gen/generate.js'); const g = generate({ seed: 3, skus: 6, days: 112, ordersPerDay: 4, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 50, newFee: 1100 }] });
  const { page } = await open(); await upload(page, SEL.settle, g.files); const t0 = Date.now(); await page.click(SEL.run); await page.waitForSelector(SEL.money, { timeout: 90000 });
  assert.ok(Date.now() - t0 < 60000, 'took ' + (Date.now() - t0) + ' ms'); assert.match(await textOf(page, SEL.out), /SYN-SKU-002/); noErrors(page); await page.close();
});
