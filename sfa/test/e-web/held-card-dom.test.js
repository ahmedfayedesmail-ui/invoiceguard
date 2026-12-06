// The real page shows a held finding as 'Not counted', with no ask, no route, no case-text or
// submission link and no raw held code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generate } from '../../gen/generate.js';
import { FAULTS } from '../d-report/d-helpers.js';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));

test('the page shows a held finding as not counted, with no ask, route, claim download or raw code', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-blind-');
  try {
    const page = await browser.newPage();
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, generate({ seed: 41, periodDays: 56, faults: FAULTS, marketplace: 'Amazon.com (SYNTHETIC)' }).files[0]);
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await page.waitForSelector('article.finding', { timeout: 60000 });
    const cards = await page.$$eval('article.finding', (a) => a.map((e) => ({ text: e.textContent, links: [...e.querySelectorAll('a[download]')].map((x) => x.getAttribute('download')) })));
    const held = cards.filter((c) => /Not counted: /.test(c.text));
    assert.ok(held.length >= 1, 'vacuous: no held card on this run: ' + cards.map((c) => c.text.slice(0, 80)).join(' | '));
    for (const c of held) {
      assert.ok(!/HELD_[A-Z_]+/.test(c.text), 'raw held code on the card');
      assert.ok(!/Where to open this claim|What to ask for|Seller Support|Before sending|What Amazon asks for/.test(c.text), 'a claim ask or route on a held card: ' + c.text.slice(0, 300));
      assert.ok(!c.links.some((n) => /^(case-text|submission)-/.test(n)), 'a claim download on a held card: ' + c.links.join(','));
      assert.match(c.text, /Not ready to file/);
    }
  } finally { await browser.close(); server.close(); }
});
