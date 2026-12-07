// A collapsed card must show a cue that it opens. display:flex on a summary removes the browser's own triangle,
// which left "Limits for one check" and "Add a surcharge rate or a claim window" looking like empty boxes.
// Real Chrome, real page, phone and desktop widths, closed and open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
for (const [name, w] of [['phone', 390], ['desktop', 1280]]) test(`every collapsible card on the landing page has a visible open cue, ${name} width`, { timeout: 60000, skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'text/plain' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width: w, height: 900 }); await page.goto(`http://127.0.0.1:${server.address().port}/web/index.html`, { waitUntil: 'networkidle0' });
    const info = await page.$$eval('details', (ds) => ds.map((d) => { const s = d.querySelector(':scope > summary'); const cs = s && getComputedStyle(s, '::before'); const r = s && s.getBoundingClientRect(); return { id: d.id || s?.textContent.slice(0, 30), open: d.open, hasSummary: !!s, cue: cs ? cs.content : null, h: r ? r.height : 0 }; }));
    assert.ok(info.length >= 3, 'the landing page has collapsible cards: ' + JSON.stringify(info));
    for (const d of info) { assert.ok(d.hasSummary, 'a details with no summary: ' + JSON.stringify(d)); assert.ok(d.cue && d.cue !== 'none' && d.cue !== 'normal', 'no open cue on ' + JSON.stringify(d)); assert.ok(d.h >= 36, 'summary too short to tap: ' + JSON.stringify(d)); }
    assert.ok(info.some((d) => d.id === 'limits' && !d.open) && info.some((d) => d.id === 'adv' && !d.open), 'limits and advanced start closed, which is why they need the cue');
    const closed = await page.$eval('#limits > summary', (s) => getComputedStyle(s, '::before').content);
    await page.click('#limits > summary'); const opened = await page.$eval('#limits > summary', (s) => getComputedStyle(s, '::before').content);
    assert.notEqual(closed, opened, 'the cue changes when the card opens');
  } finally { await browser.close(); server.close(); }
});
