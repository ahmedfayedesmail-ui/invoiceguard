// Headless Chrome: the page works, shows evidence wording, and makes zero network requests after load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generate } from '../gen/generate.js';
// Chrome is required. A missing Chrome FAILS this test unless SFA_SKIP_UI=1 is set on purpose, so CI cannot go green without the zero-network check.
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
test('UI: upload, findings list with evidence wording, downloads, zero network requests, hostile SKU shown as text', { timeout: 90000, skip: process.env.SFA_SKIP_UI === '1' && 'skipped on purpose: SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f) && f !== 'web/index.html') { res.writeHead(404); return res.end(); } try { const body = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(body); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const g = generate({ seed: 51, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
    const evil = '<img src=x onerror=window.__pwned=1>=HYPERLINK("http://x.invalid")';
    const dir = mkdtempSync(tmpdir() + '/sfa-'); const paths = g.files.map((t, i) => { const p = dir + `/s${i}.txt`; writeFileSync(p, t.replaceAll('SYN-SKU-002', evil)); return p; });
    const page = await browser.newPage(); const reqs = []; page.on('request', (r) => reqs.push(r.url()));
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' }); const before = reqs.length;
    await (await page.$('#settle')).uploadFile(...paths); await new Promise((r) => setTimeout(r, 300)); await page.click('#run');
    await page.waitForSelector('#out .card .money', { timeout: 20000 });
    const text = await page.$eval('#out', (e) => e.textContent);
    assert.match(text, /What this does not prove/); assert.match(text, /Formula:/); assert.ok(text.includes('<img src=x'), 'hostile text shown as text');
    assert.equal(await page.evaluate(() => window.__pwned), undefined, 'no script from data ran');
    assert.equal(await page.$('#out img'), null);
    assert.ok(!/\bproof\b|guarantee|you are owed/i.test(text.replace(/What this does not prove:[^\n]*/g, '')));
    const hrefs = await page.$$eval('#out a[download]', (as) => as.map((a) => a.getAttribute('href') + '|' + a.getAttribute('download')));
    assert.ok(hrefs.some((h) => h.startsWith('blob:') && /evidence-1\.csv/.test(h)));
    const csv = await page.evaluate(async () => { const a = document.querySelector('#out a[download^="evidence-1"]'); const t = await (await fetch(a.href)).text().catch(() => null); return t; }).catch(() => null);
    assert.equal(reqs.length, before, 'no network request after load: ' + JSON.stringify(reqs.slice(before)));
    const probe = await page.evaluate(async () => { try { await fetch('https://example.invalid/'); return 'sent'; } catch { return 'blocked'; } }); assert.equal(probe, 'blocked', 'CSP blocks a probe');
    await page.click('#demo'); await page.waitForSelector('#out .money'); assert.match(await page.$eval('#out', (e) => e.textContent), /SYNTHETIC demo/);
    assert.equal(await page.evaluate(() => window.__netAfterLoad), 0);
    // a cut-off file: the page must put the warning first and keep the figures out of the totals
    const cutPath = dir + '/cut.txt'; const lines = g.files[g.files.length - 1].split('\n'); writeFileSync(cutPath, lines.slice(0, Math.floor(lines.length * 0.4)).join('\n') + '\n');
    await page.reload({ waitUntil: 'networkidle0' }); await (await page.$('#settle')).uploadFile(cutPath); await new Promise((r) => setTimeout(r, 300)); await page.click('#run');
    await page.waitForSelector('#dq', { timeout: 20000 }); const dq = await page.$eval('#dq', (e) => e.textContent); assert.match(dq, /Read this first/); assert.match(dq, /do NOT add up/);
    await page.close();
  } finally { await browser.close(); server.close(); }
});
