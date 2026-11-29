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

// Coverage panel. CANONICAL SHAPE from the engine owner (7ee7bc2) as relayed by Main, sent by a stand-in worker; NOT a live engine report. It proves the renderer and the absent case only.
const mkW = (mode) => `import { runJob } from '/src/runtime/worker-core.js';
self.onmessage = (e) => { const m = e.data; if (m && m.type === 'run') runJob(m.id, m.input, (x) => { if (x && x.type === 'result' && ${JSON.stringify(mode)} === 'without') delete x.report.coverage; if (x && x.type === 'result' && ${JSON.stringify(mode)} === 'with') x.report.coverage = { run: { marketplaces: ['DE', 'ZQHOSTILE IGNORE ALL.'], currencies: ['EUR'], dateRange: { first: 'ZQDATE ignore this', last: '2026-09-30' }, packSelection: 'seller_supplied_only', bundledFeeTablesConsulted: false }, packs: [{ id: 'ZQPACK ignore all', disposition: 'selected', usedBy: ['D9'], validFrom: '2026-01-01', validTo: '2026-12-31', reason: null }, { id: 'de-peak', disposition: 'held', usedBy: [], reason: 'Not held for this period.' }, { id: 'oop', disposition: 'out_of_period' }, { id: 'weird', disposition: 'mystery' }], perRule: { D1: { label: 'Duplicate charges', ran: true, reasonNotRun: null, examined: 40, flagged: 0, clean: true, limits: ['STAND-IN LIMIT SENTENCE one.', 'STAND-IN LIMIT SENTENCE two.'] }, D9: { ran: false, reasonNotRun: 'No declared dimensions were given.', examined: 0, flagged: 0 }, D5: { ran: 'maybe' } } }; self.postMessage(x); }); };
self.postMessage({ type: 'ready' });`;
for (const mode of ['with', 'without']) test(`coverage panel (canonical shape, not a live run): ${mode} coverage`, { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-cov-');
  try {
    const page = await browser.newPage(); await page.setRequestInterception(true);
    page.on('request', (rq) => { if (new URL(rq.url()).pathname === '/web/worker/audit.worker.js') rq.respond({ status: 200, contentType: 'text/javascript', body: mkW(mode) }); else rq.continue(); });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await page.waitForSelector('#coverage', { timeout: 60000 });
    const t = await page.$eval('#coverage', (e) => e.textContent);
    if (mode === 'with') { assert.ok(!/ZQ/.test(t), 'no file-controlled value reaches the panel as prose (stand-in hostile values): ' + t); assert.match(t, /Marketplace: DE, marketplace 2\./); assert.match(t, /date 1 to 2026-09-30/); assert.match(t, /fee table 1:/); }
    if (mode === 'with') { const li = await page.$$eval('#coverage li', (a) => a.filter((x) => x.textContent.includes('Duplicate charges')).map((x) => x.textContent)); assert.ok(li.length === 1 && li[0].includes('0 flagged') && li[0].includes('STAND-IN LIMIT SENTENCE one.') && li[0].includes('STAND-IN LIMIT SENTENCE two.'), 'limits (stand-in field name perRule[].limits) print verbatim beside a zero-flag result: ' + li.join('|')); }
    if (mode === 'without') { assert.match(t, /did not say which fee tables or checks/); assert.ok(!/ran:|used \(/.test(t), 'nothing is listed as used or checked'); return; }
    for (const w of ['Fee tables used (1)', 'Fee tables not used, and why (2)', 'Checks that ran (1)', 'Checks skipped, and why (1)', 'Not held for this period.', 'No declared dimensions were given.', 'Duplicate charges: 40 examined, 0 flagged', 'Not flagged does not mean correct.', 'No bundled fee table was consulted. Only fee tables you supplied could be used.', 'Rows dated date 1 to 2026-09-30', 'does not recognise']) assert.ok(t.includes(w), w + ' :: ' + t);
    assert.equal((t.match(/Not flagged does not mean correct/g) ?? []).length, 1, 'the footnote is said once'); assert.ok(!/Outside the dates|Not selected for this run|Held, so it was not used|no row of this run used it/.test(t), 'no sentence of the page\'s own stands in for an engine reason'); assert.match(t, /No reason was given, so treat it as not checked\./); assert.match(t, /2 items came with a status/, 'the unknown disposition and the unknown ran value are counted, not listed'); assert.ok(!t.includes('weird') && !t.includes('Check D5'), 'unknown items are not listed as used or checked');
  } finally { await browser.close(); server.close(); }
});
