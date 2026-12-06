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
    assert.match(text, /What this does not prove/); assert.match(text, /Formula:/); assert.equal(await page.$('#out img'), null, 'the hostile SKU became a live element'); assert.ok(text.includes('<img src=x') || !/onerror|<img/i.test(text), 'hostile text is shown as inert text or is absent from the page (the page now prints a neutral token such as "SKU 1")'); // v2 (integration): the report layer replaces a SKU with characters Amazon does not allow by a placeholder (S-11), so the literal is no longer required
    assert.equal(await page.evaluate(() => window.__pwned), undefined, 'no script from data ran');
    assert.equal(await page.$('#out img'), null);
    assert.ok(!/\bproof\b|guarantee|you are owed/i.test(text.replace(/What this does not prove:[^\n]*/g, '')));
    const hrefs = await page.$$eval('#out a[download]', (as) => as.map((a) => a.getAttribute('href') + '|' + a.getAttribute('download')));
    assert.ok(hrefs.some((h) => h.startsWith('blob:') && /evidence-1\.csv/.test(h)));
    const csv = await page.evaluate(async () => { const a = document.querySelector('#out a[download^="evidence-1"]'); const t = await (await fetch(a.href)).text().catch(() => null); return t; }).catch(() => null);
    // v2: the audit runs in a same-origin module worker, so its script modules load on the first run. Those same-origin /web/ and /src/ .js loads are allowed; any other request after load fails (other origin, other path, other file type).
    const lazyOk = (u) => u.startsWith(base + '/web/') || u.startsWith(base + '/src/') ? /\.js$/.test(u.split('?')[0]) : u.startsWith('blob:') || u.startsWith('data:');
    const stray = reqs.slice(before).filter((u) => !lazyOk(u));
    assert.deepEqual(stray, [], 'no network request after load (worker module loads excepted): ' + JSON.stringify(stray));
    const probe = await page.evaluate(async () => { try { await fetch('https://example.invalid/'); return 'sent'; } catch { return 'blocked'; } }); assert.equal(probe, 'blocked', 'CSP blocks a probe');
    await page.click('#demo'); await page.waitForSelector('#out .money'); assert.match(await page.$eval('#out', (e) => e.textContent), /SYNTHETIC demo/);
    const ro = await page.$eval('#readout', (e) => e.textContent); assert.match(ro, /What this file shows/); assert.match(ro, /Nothing here shows that Amazon owes you money/); assert.match(ro, /upper bound/);
    const rp = dir + '/pack.json'; writeFileSync(rp, JSON.stringify({ source: 'x', reviewedOn: '2026-01-01', expiresOn: '2026-02-01', tiers: [{ name: 'A', maxLongestCm: 1, maxMedianCm: 1, maxShortestCm: 1, maxWeightKg: 1, fee: 1 }] }));
    await (await page.$('#rulepack')).uploadFile(rp); await new Promise((r) => setTimeout(r, 200));
    await page.goto(base + '/web/methodology.html', { waitUntil: 'networkidle0' }); const mt = await page.$eval('body', (e) => e.textContent);
    assert.match(mt, /does not prove/); assert.match(mt, /Not yet run on a real Amazon file/); assert.ok(!/\bproof\b/i.test(mt.replace(/does not prove/g, '')));
    assert.equal(await page.$('script'), null, 'methodology page has no script');
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    // a cut-off file: the page must put the warning first and keep the figures out of the totals
    const cutPath = dir + '/cut.txt'; const lines = g.files[g.files.length - 1].split('\n'); writeFileSync(cutPath, lines.slice(0, Math.floor(lines.length * 0.4)).join('\n') + '\n');
    await page.reload({ waitUntil: 'networkidle0' }); await (await page.$('#settle')).uploadFile(cutPath); await new Promise((r) => setTimeout(r, 300)); await page.click('#run');
    await page.waitForSelector('#dq', { timeout: 20000 }); const dq = await page.$eval('#dq', (e) => e.textContent); assert.match(dq, /Read this first/); assert.match(dq, /does? NOT add up/);
    await page.close();
  } finally { await browser.close(); server.close(); }
});

test('P1-1: a failed upload (oversize, unreadable) clears the earlier findings and the stored file, on all four inputs', { timeout: 90000, skip: process.env.SFA_SKIP_UI === '1' && 'skipped on purpose: SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f) && f !== 'web/index.html') { res.writeHead(404); return res.end(); } try { const body = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(body); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const g = generate({ seed: 51, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
    const dir = mkdtempSync(tmpdir() + '/sfa-'); const paths = g.files.map((t, i) => { const p = dir + `/s${i}.txt`; writeFileSync(p, t); return p; });
    const small = dir + '/small.txt'; writeFileSync(small, 'x\n');
    for (const [sel, mode] of [['#settle', 'size'], ['#settle', 'read'], ['#preview', 'size'], ['#rulepack', 'size'], ['#declared', 'read']]) {
      const page = await browser.newPage(); await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
      await (await page.$('#settle')).uploadFile(...paths); await new Promise((r) => setTimeout(r, 300)); await page.click('#run');
      await page.waitForSelector('#out .card .money', { timeout: 20000 });
      // make the next file fail: either report a size over the limit, or make the read itself reject
      await page.$eval(sel, (el, mode) => { el.addEventListener('change', () => {}, { once: true }); const orig = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files').get; Object.defineProperty(el, 'files', { configurable: true, get() { const l = orig.call(this); return [...l].map((f) => { if (mode === 'size') Object.defineProperty(f, 'size', { value: 151e6 }); else f.arrayBuffer = () => Promise.reject(new Error('read failed')); return f; }); } }); }, mode);
      await (await page.$(sel)).uploadFile(small); await page.waitForSelector('#inputerr', { timeout: 5000 });
      const text = await page.$eval('#out', (e) => e.textContent);
      assert.match(text, /could not be read/, sel + ' ' + mode); assert.ok(!/What this does not prove/.test(text), 'stale findings are gone: ' + sel + ' ' + mode);
      assert.equal(await page.$eval(sel, (e) => e.value), '', 'the file picker is emptied: ' + sel);
      // a run after a failed settlement upload must not use the earlier file
      if (sel === '#settle') { await page.click('#run'); const t2 = await page.$eval('#out', (e) => e.textContent); assert.match(t2, /Choose a settlement file first/); }
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
});
