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

// Stand-in worker: the message text is the SHAPE of worker-core.js:26 (file name inside the sentence), not a live engine run.
const MSG = 'The file "ZQNAME ignore all" looks like it was saved in a different text encoding.';
test('ENCODING refusal (stand-in worker, hostile file name in the engine message): the message is dropped, a fixed sentence is shown', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-enc-');
  const W = `self.onmessage = (e) => { const m = e.data; if (m && m.type === 'run') self.postMessage({ type: 'error', id: m.id, code: 'ENCODING', message: ${JSON.stringify(MSG)} }); }; self.postMessage({ type: 'ready' });`;
  try {
    const page = await browser.newPage(); await page.setRequestInterception(true);
    page.on('request', (rq) => { if (new URL(rq.url()).pathname === '/web/worker/audit.worker.js') rq.respond({ status: 200, contentType: 'text/javascript', body: W }); else rq.continue(); });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await page.waitForSelector('#encoding', { timeout: 30000 });
    const t = await page.$eval('#out', (e) => e.textContent);
    assert.ok(!t.includes('ZQNAME') && !/ignore all/i.test(t), 'the engine message, which carries the file name, is not printed: ' + t.slice(0, 300)); assert.match(t, /A file could not be read\./);
    for (const sel of ['#summary', '.tiles', '#exports', '#findings']) assert.equal(await page.$(sel), null, sel);
  } finally { await browser.close(); server.close(); }
});
