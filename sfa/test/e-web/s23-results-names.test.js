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

// S-23. A SYNTHETIC report object (not a live engine report): the real engine's ingestSummary and filesNotRead are merged into the real run's report
// by a stand-in worker, so the page's own renderer is what is under test. The name is carried by the seller's file only, never by the report.
const WORKER = `import { runJob } from '/src/runtime/worker-core.js';
self.onmessage = (e) => { const m = e.data; if (m && m.type === 'run') runJob(m.id, m.input, (x) => { if (x && x.type === 'result') { x.report.ingestSummary = [{ file: 0, items: [{ code: 'LINES_NOT_READ_SHIFTED', count: 2, text: 'Two lines were not read because the columns shifted.', severity: 'warn' }] }]; x.report.partial = true; x.report.filesNotRead = [{ file: 0, reason: 'Some lines were not read.' }]; x.report.encodings = [{ file: 0, encoding: 'windows-1252', guessed: true }]; } self.postMessage(x); }); };
self.postMessage({ type: 'ready' });`;

test('S-23 (synthetic report, real renderer): the seller\'s own file name is in the chooser and absent from the results area', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-s23-');
  try {
    const page = await browser.newPage(); await page.setRequestInterception(true);
    page.on('request', (rq) => { if (new URL(rq.url()).pathname === '/web/worker/audit.worker.js') rq.respond({ status: 200, contentType: 'text/javascript', body: WORKER }); else rq.continue(); });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/${SECRET}.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    assert.ok((await page.$eval('#list-settle', (e) => e.textContent)).includes(SECRET), 'the chooser shows the seller their own file name');
    await page.click('#run'); await page.waitForSelector('#out', { timeout: 60000 }); await page.waitForSelector('#ingest', { timeout: 60000 });
    const outText = await page.$eval('#out', (e) => e.textContent);
    assert.ok(outText.includes('columns shifted'), 'the synthetic ingestSummary is rendered, so the absence below means something');
    assert.ok(outText.includes('settlement-1.txt'), 'the results label files with the neutral name');
    for (const n of [SECRET, SECRET.toLowerCase(), 'Acme', 'Wholesale', '48151623']) assert.ok(!outText.includes(n), `"${n}" found in the results area`);
  } finally { await browser.close(); server.close(); }
});
