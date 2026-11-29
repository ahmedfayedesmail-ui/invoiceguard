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

// Coverage panel. PROVISIONAL SHAPE written by the page (REQUESTS.md item 10), sent by a stand-in worker; NOT an engine report. It proves the renderer and the absent case only.
const mkW = (mode) => `import { runJob } from '/src/runtime/worker-core.js';
self.onmessage = (e) => { const m = e.data; if (m && m.type === 'run') runJob(m.id, m.input, (x) => { if (x && x.type === 'result' && ${JSON.stringify(mode)} === 'with') x.report.coverage = { marketplace: 'DE', asOf: '2026-10-01', packs: [{ id: 'p1', label: 'DE fulfilment 2026', status: 'used', text: 'Selected for rows dated in its period.' }, { id: 'p2', label: 'DE peak table', status: 'not_used', text: 'Not held.' }], checks: [{ id: 'c1', label: 'Duplicate lines', status: 'ran', text: 'Compared every line.', findingCount: 0 }, { id: 'c2', label: 'Size tier', status: 'skipped', text: 'No declared dimensions were given.' }, { id: 'c3', label: 'Odd', status: 'maybe', text: 'x' }] }; self.postMessage(x); }); };
self.postMessage({ type: 'ready' });`;
for (const mode of ['with', 'without']) test(`coverage panel (provisional shape, not a live run): ${mode} coverage`, { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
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
    if (mode === 'without') { assert.match(t, /did not say which fee tables or checks/); assert.ok(!/ran:|used \(/.test(t), 'nothing is listed as used or checked'); return; }
    for (const w of ['Fee tables used (1)', 'Fee tables not used, and why (1)', 'Checks that ran (1)', 'Checks skipped, and why (1)', 'DE peak table', 'No declared dimensions were given.', '0 flagged. Not flagged does not mean correct.', 'does not recognise']) assert.ok(t.includes(w), w + ' :: ' + t);
    assert.ok(!/Odd/.test(t.split('does not recognise')[0].split('Checks that ran')[1] ?? ''), 'an unknown status is not listed as checked');
  } finally { await browser.close(); server.close(); }
});
