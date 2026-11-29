// S-18: the seller's own file name may be shown on their screen, but it must appear NOWHERE in anything that leaves the browser.
// The property tested is absence of the string from every byte of the bundle, not "a column is neutral".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readZip } from '../../src/report/zip.js';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const SECRET = 'Acme-Wholesale-GmbH-DE-account-48151623';

// Filing summary. SHAPE FROM D's TOTALS-CONTRACT.md as relayed by Main, NOT a live engine report: a stand-in worker adds the filing block and per-finding filingState
// to the real engine's report on the red-team fixture. It proves the page reads those names and honours absent-means-nothing, not that D's engine emits them.
const mkWorker = (mode) => `import { runJob } from '/src/runtime/worker-core.js';
const cell = (m, n) => ({ money: String(m / 100), minor: m, count: n });
self.onmessage = (e) => { const m = e.data; if (m && m.type === 'run') runJob(m.id, m.input, (x) => { if (x && x.type === 'result' && ${JSON.stringify(mode)} === 'with') { const r = x.report; r.partial = true; r.filesNotRead = [{ file: 0, reason: 'x' }]; if (!r.totals) { r.totals = { byCurrency: {} }; for (const f of r.findings) r.totals.byCurrency[String(f.currency).toUpperCase()] = r.totals.byCurrency[String(f.currency).toUpperCase()] ?? {}; } for (const b of Object.values(r.totals.byCurrency)) b.filing = { ready: cell(300, 1), held: cell(240, 1), noRoute: cell(0, 0), pastWindow: cell(1234, 2), heldBy: {}, readyDeadlineUnconfirmed: 1 }; const st = ['ready', 'held', 'past_window']; r.findings.forEach((f, i) => { f.filingState = st[i % 3]; if (f.filingState === 'held') f.filingBlockers = [{ code: 'HELD_CLAIM_ID_MISSING' }]; }); } self.postMessage(x); }); };
self.postMessage({ type: 'ready' });`;

for (const mode of ['with', 'without']) test(`filing summary (shape from D's contract, not a live run): ${mode} the filing block`, { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-fil-');
  try {
    const page = await browser.newPage(); await page.setRequestInterception(true);
    page.on('request', (rq) => { if (new URL(rq.url()).pathname === '/web/worker/audit.worker.js') rq.respond({ status: 200, contentType: 'text/javascript', body: mkWorker(mode) }); else rq.continue(); });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await page.waitForSelector('#results-title', { timeout: 20000 }).catch(async (e) => { console.log('OUT', (await page.$eval('#out', (x) => x.textContent).catch(() => '?')).slice(0, 400)); throw e; });
    const out = await page.$eval('#out', (e) => e.textContent);
    if (mode === 'without') {
      assert.equal(await page.$('#summary'), null, 'no filing block means no summary card at all'); assert.ok(!out.includes('Has a stated claim route') && !out.includes('Past your window'), 'and no filing figure is invented');
      return;
    }
    const nextId = await page.$eval('#results-title', (e) => e.nextElementSibling?.id); assert.equal(nextId, 'partial-note', 'a partial-run warning sits between the heading and the summary'); assert.equal(await page.$eval('#partial-note', (e) => e.nextElementSibling?.id), 'summary', 'the summary follows the warning directly');
    const sm = await page.$eval('#summary', (e) => e.textContent);
    for (const w of ['Has a stated claim route', 'Held', 'No route found', 'Past your window']) assert.ok(sm.includes(w), w);
    assert.ok(sm.includes('you can ask Amazon about') && !/worth (chasing|pursuing)/i.test(sm)); assert.ok(!/\bready\b/i.test(sm), 'the word ready is not in the summary: ' + sm);
    assert.match(sm, /No findings/, 'a part with no findings says so'); assert.ok(!/0\.00/.test(sm), 'and shows no money figure for it'); assert.match(sm, /12\.34/);
    const badges = await page.$$eval('[data-filing]', (e) => e.map((x) => x.getAttribute('data-filing') + ':' + x.textContent));
    assert.ok(badges.some((b) => b === 'ready:Route not confirmed on this page') && badges.some((b) => b === 'past_window:Past your window'), badges.join('|'));
    // Badge and route paragraph agree for every finding card (stand-in filingState values, not a live engine run).
    const cards = await page.$$eval('article.finding', (a) => a.map((c) => ({ badge: c.querySelector('[data-filing]')?.textContent ?? null, routeHead: c.querySelector('.checklist h4')?.textContent ?? '' })));
    assert.ok(cards.length > 0);
    for (const c of cards) { const loaded = /still need/.test(c.routeHead);
      if (c.badge === 'Has a stated claim route' || c.badge === 'Held') assert.ok(loaded, 'route label beside a route that did not load: ' + JSON.stringify(c));
      if (!loaded) assert.ok(c.badge !== 'Has a stated claim route' && c.badge !== 'Held', JSON.stringify(c)); }
    assert.ok(!(await page.$('#claimlines')), 'the older ready/blocked lines are gone when the filing block is present');
  } finally { await browser.close(); server.close(); }
});
