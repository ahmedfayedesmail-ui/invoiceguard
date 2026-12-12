// An empty bucket must not assert a status it does not have. Live engine run, real report layer, rendered page,
// once with no claim window entered and once with a long window entered (so "Past your window" stays empty).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

for (const withWindow of [false, true]) test(`empty filing buckets say only that the group has no findings (live run, ${withWindow ? 'a long claim window entered' : 'no claim window entered'})`, { timeout: 120000, skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${server.address().port}/web/index.html`, { waitUntil: 'networkidle0' });
    const p = mkdtempSync(tmpdir() + '/sfa-eb-') + '/s.txt'; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    if (withWindow) await page.evaluate(() => { const set = (id, v) => { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('#w-days', '3650'); set('#w-asof', '2026-10-20'); set('#w-src', 'Amazon notice'); });
    await page.click('#run'); await page.waitForSelector('#results-title', { timeout: 60000 });
    // Empty groups are collapsed into one neutral line and never drawn as tiles; a drawn tile always has findings.
    const tiles = await page.$$eval('#filing-tiles .tile', (t) => t.map((x) => ({ label: x.getAttribute('aria-label'), text: x.querySelector('p').textContent })));
    for (const t of tiles) assert.match(t.text, /^\d+ finding/, 'a drawn tile has findings: ' + JSON.stringify(t));
    const line = await page.$eval('#filing-empty', (e) => e.textContent).catch(() => null);
    assert.ok(tiles.length + (line ? line.split(',').length : 0) >= 1 && (tiles.length < 4), 'this fixture must leave at least one group empty: ' + JSON.stringify({ tiles, line }));
    assert.match(line, /^No findings in: [^.]+\.$/, 'the empty groups are named, nothing more: ' + line);
    assert.ok(!/window you entered|has passed|An amount in your file/.test(line), 'an empty Past your window asserts nothing: ' + line);
    assert.equal(tiles.length + line.slice('No findings in: '.length).split(', ').length, 4, 'every group is a tile or is named in the line');
  } finally { await browser.close(); server.close(); }
});
