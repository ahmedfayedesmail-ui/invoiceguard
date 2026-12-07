// QA: on a run WITH findings the "What this audit did not check" card showed no count and "This engine version does not list its
// gaps". This drives the real page (real worker, a settlement file that yields findings) and reads the card the seller sees.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));

test('a page with findings shows the gap list with its count and the single-line statement', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-blind-');
  try {
    const page = await browser.newPage();
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await page.waitForSelector('#blind', { timeout: 60000 });
    const findings = await page.$$eval('article.finding', (a) => a.length);
    assert.ok(findings >= 1, 'vacuous: the page shows no finding');
    const t = await page.$eval('#blind', (e) => e.textContent);
    assert.ok(!/does not list its gaps/.test(t), 'the fallback sentence is shown on a run with findings: ' + t.slice(0, 200));
    assert.match(t, /What this audit did not check \(([1-9]\d*)\)/, 'the heading carries the count');
    const n = Number(/\((\d+)\)/.exec(t)[1]);
    assert.equal(await page.$$eval('#blind ul.blind > li', (a) => a.length), n, 'the count is the list the reader sees');
    assert.match(t, /A single fee line is never a step on its own/, 'the single-line statement is on the page');
  } finally { await browser.close(); server.close(); }
});
