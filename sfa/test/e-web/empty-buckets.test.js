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
    const tiles = await page.$$eval('#filing-tiles .tile', (t) => t.map((x) => ({ label: x.getAttribute('aria-label'), text: x.querySelector('p').textContent })));
    assert.equal(tiles.length, 4);
    const empty = tiles.filter((t) => /^No findings/.test(t.text));
    assert.ok(empty.length >= 1, 'this fixture must leave at least one bucket empty: ' + JSON.stringify(tiles));
    for (const t of empty) assert.equal(t.text, 'No findings in this group.', 'an empty bucket carries no status claim: ' + JSON.stringify(t));
    for (const t of tiles) if (t.label === 'Past your window' && !/^\d+ finding/.test(t.text)) assert.ok(!/window you entered|has passed|An amount in your file/.test(t.text), 'empty Past your window asserts nothing: ' + t.text);
  } finally { await browser.close(); server.close(); }
});
