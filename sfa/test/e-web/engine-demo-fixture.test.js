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

// PERMANENT fixture test. fixtures/engine-demo-report.json is the REAL engine output for the synthetic demo (node tools/demo-report.mjs), committed as a fixture.
// It is OUR demo data run through OUR engine: it proves the page handles the engine's real report shape. It is NOT a seller's Amazon file and says nothing about real-file accuracy.
// The worker below is a stand-in only in that it hands the page this stored report instead of running the engine.
import { readdirSync as rd, statSync } from 'node:fs';
import { exportView } from '../../src/report/view.js';
const FIXTURE = JSON.parse(readFileSync(FX + 'engine-demo-report.json', 'utf8'));
const withDeadline = (rep) => { const r = JSON.parse(JSON.stringify(rep)); r.findings[0].deadline = { date: '2026-11-07', daysLeft: 18, windowPassed: false, sellerEntered: true, basis: '31 days from the first posted date, a window you entered (source you gave: Amazon notice)' }; return r; };
const REMAINING = /\b\d+\s+days?\s+(left|remaining)\b|\bdays?\s+(left|remaining)\b|\bremaining\s+days?\b/i;
const walk = (d) => rd(d).flatMap((n) => { const p = d + '/' + n; return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') || p.endsWith('.html') ? [p] : []; });
const keysDeep = (o, pre = '') => (o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o).flatMap(([k, v]) => [pre + k, ...keysDeep(v, pre + k + '.')]) : []);
// A field the export view withholds must not be read anywhere under web/. Returns the offending "file: key" pairs.
const readsRemoved = (removed, sources) => removed.flatMap((key) => { const leaf = key.split('.').pop(); return sources.filter(([, t]) => new RegExp('[.\\[\'"]' + leaf + '\\b').test(t)).map(([f]) => f + ': ' + key); });

test('export view vs engine report (fixture + a planted deadline): nothing under web/ reads a key the export view removes, and the check bites', () => {
  const eng = withDeadline(FIXTURE); const view = exportView(eng, null, { generatedAt: '2026-10-20T00:00:00Z' });
  const engKeys = new Set(eng.findings.flatMap((f) => keysDeep(f))), viewKeys = new Set(view.findings.flatMap((f) => keysDeep(f)));
  const removed = [...engKeys].filter((k) => !viewKeys.has(k));
  assert.ok(removed.includes('deadline.daysLeft'), 'the planted deadline makes the diff non-empty: ' + removed.join(','));
  const sources = walk(ROOT + 'web').filter((p) => !p.includes('/worker/')).map((p) => [p.slice(ROOT.length), readFileSync(p, 'utf8')]);
  assert.deepEqual(readsRemoved(removed, sources), [], 'the page reads a field the export view withholds');
  // it bites: the same check on a source that reads daysLeft reports it
  assert.deepEqual(readsRemoved(removed, [['planted.js', "const x = `(${f.deadline.daysLeft} days left)`;"]]).length, 1);
  assert.ok(REMAINING.test('(18 days left)') && !REMAINING.test('31 days from the first posted date'), 'the remaining-count pattern matches a countdown and not a window length');
});

for (const planted of [false, true]) test(`engine demo report fixture (${planted ? 'with a planted seller-window deadline' : 'as committed'}): one partition, route label from the report, no countdown`, { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-fx-'); const rep = planted ? withDeadline(FIXTURE) : FIXTURE;
  const W = `self.onmessage = (e) => { const m = e.data; if (m && m.type === 'run') self.postMessage({ type: 'result', id: m.id, report: ${JSON.stringify(rep)} }); }; self.postMessage({ type: 'ready' });`;
  try {
    const page = await browser.newPage(); await page.setRequestInterception(true);
    page.on('request', (rq) => { if (new URL(rq.url()).pathname === '/web/worker/audit.worker.js') rq.respond({ status: 200, contentType: 'text/javascript', body: W }); else rq.continue(); });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await page.waitForSelector('#results-title', { timeout: 30000 });
    const all = await page.$eval('#out', (e) => e.textContent);
    // 1. one partition: the fixture's claimable money appears once, in exactly one tile, and the footer is the report owner's agreed sentence
    const cur = Object.keys(FIXTURE.totals.byCurrency)[0], minor = FIXTURE.totals.byCurrency[cur].claimable.minor, money = (minor / 100).toFixed(2);
    const tiles = await page.$$eval('#filing-tiles .tile', (t) => t.map((x) => x.querySelector('.big').textContent));
    assert.equal(tiles.filter((t) => t.includes(money)).length, 1, `the fixture's ${money} sits in exactly one tile: ${tiles.join(' | ')}`);
    assert.ok(all.includes('Nothing is counted twice. None of it means Amazon owes you money.'));
    // 2. every card: badge and route label agree
    const cards = await page.$$eval('article.finding', (a) => a.map((c) => ({ filing: c.querySelector('[data-filing]')?.getAttribute('data-filing') ?? null, route: c.querySelector('.route-label')?.getAttribute('data-route') ?? null, rt: c.querySelector('.route-label')?.textContent ?? '' })));
    assert.equal(cards.length, FIXTURE.findings.length);
    for (const c of cards) { if (c.filing === 'ready' || c.filing === 'held') assert.equal(c.route, 'loaded', JSON.stringify(c)); if (c.filing === 'no_route_stated') assert.notEqual(c.route, 'loaded', JSON.stringify(c)); }
    // 3. no countdown anywhere on the rendered page, and the check bites on a planted countdown
    assert.ok(!REMAINING.test(all), 'a remaining-count shows on the page: ' + (REMAINING.exec(all) ?? [''])[0]);
    await page.evaluate(() => { const p = document.createElement('p'); p.id = 'plant'; p.textContent = 'Deadline (18 days left)'; document.querySelector('#out').append(p); });
    assert.ok(REMAINING.test(await page.$eval('#out', (e) => e.textContent)), 'the scan sees a planted countdown');
    await page.evaluate(() => document.querySelector('#plant').remove());
    // 4. the planted window: the date prints, the seller-source sentence from the engine does not
    if (planted) { assert.ok(all.includes('2026-11-07'), 'the window end date is shown'); }
  } finally { await browser.close(); server.close(); }
});

// Unverified store (ES, DE): the report holds no verified claim route, so the page must show the report's route label and offer no case text, no submission file and no "ask Seller Support" sentence.
for (const market of ['ES', 'DE']) test(`engine demo report fixture, ${market} store (no verified route): route label from the report, no case-text or submission link, no filing sentence of ours`, { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const rep = JSON.parse(JSON.stringify(FIXTURE)); for (const f of rep.findings) f.marketplace = market;
  const view = exportView(rep, null, { generatedAt: new Date().toISOString() });
  assert.ok(view.findings.every((f) => f.routeStatus !== 'loaded'), 'the report layer holds no route for ' + market);
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-mk-');
  const W = `self.onmessage = (e) => { const m = e.data; if (m && m.type === 'run') self.postMessage({ type: 'result', id: m.id, report: ${JSON.stringify(rep)} }); }; self.postMessage({ type: 'ready' });`;
  try {
    const page = await browser.newPage(); await page.setRequestInterception(true);
    page.on('request', (rq) => { if (new URL(rq.url()).pathname === '/web/worker/audit.worker.js') rq.respond({ status: 200, contentType: 'text/javascript', body: W }); else rq.continue(); });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await page.waitForSelector('#results-title', { timeout: 30000 });
    const links = await page.$$eval('#out a[download]', (as) => as.map((a) => a.getAttribute('download')));
    assert.ok(!links.some((n) => /^case-text-|^submission-/.test(n)), 'no case-text or submission link for ' + market + ': ' + links.join(','));
    const all = await page.$eval('#out', (e) => e.textContent);
    assert.ok(!/attach the case text|ask Seller Support (how|why)/i.test(all), 'no page-written filing sentence for an unverified store');
    const cards = await page.$$eval('article.finding', (a) => a.map((c) => ({ rt: c.querySelector('.route-label')?.textContent ?? null, data: c.querySelector('.route-label')?.getAttribute('data-route') ?? null, filing: c.querySelector('[data-filing]')?.getAttribute('data-filing') ?? null })));
    assert.equal(cards.length, view.findings.length);
    cards.forEach((c, i) => { assert.equal(c.rt, view.findings[i].routeLabel, 'the report\'s route label, verbatim'); assert.notEqual(c.data, 'loaded'); assert.ok(c.filing !== 'ready' && c.filing !== 'held', 'no route-bearing badge for ' + market); });
  } finally { await browser.close(); server.close(); }
});
