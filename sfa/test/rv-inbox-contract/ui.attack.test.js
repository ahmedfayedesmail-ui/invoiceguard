// RV1 browser attacks on the Attention Inbox demo page (real Chrome through the CDP driver; puppeteer-core API subset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { FORBIDDEN_TEAM, FORBIDDEN_URGENCY } from './adapter.js';
const ROOT = fileURLToPath(new URL('../../', import.meta.url)); const SHOTS = process.env.SFA_SHOTS || '';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
async function boot(width) {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width, height: width < 600 ? 800 : 900 });
  await page.goto(`http://127.0.0.1:${server.address().port}/web/office/attention.html`); await page.waitForSelector('#a-needs li');
  return { page, close: async () => { await browser.close(); server.close(); } };
}
for (const width of [390, 1280]) {
  test(`U1 ${width}px: no team/assignee wording anywhere on the page (header, footer, notes, forms)`, async () => {
    const b = await boot(width); try {
      const txt = await b.page.evaluate(() => document.documentElement.innerText + ' ' + [...document.querySelectorAll('[aria-label],[title],[placeholder]')].map((e) => [e.getAttribute('aria-label'), e.title, e.placeholder].join(' ')).join(' '));
      assert.ok(!FORBIDDEN_TEAM.test(txt), 'team wording: ' + txt.match(FORBIDDEN_TEAM));
    } finally { await b.close(); }
  });
  test(`U2 ${width}px: no urgency words/colours in the rendered page; first item reachable, its main action in <=2 clicks`, async () => {
    const b = await boot(width); try {
      const txt = await b.page.evaluate(() => document.documentElement.innerText); assert.ok(!FORBIDDEN_URGENCY.test(txt), String(txt.match(FORBIDDEN_URGENCY)));
      await b.page.click('#a-needs li.on [data-action="ask_client"]'); // click 1
      await b.page.type('#a-reason', 'asked'); await b.page.type('#a-by', 'Ana'); await b.page.click('#a-save'); // click 2
      await b.page.waitForSelector('#a-form', { hidden: true });
      assert.match(await b.page.$eval('#a-status', (e) => e.textContent), /Recorded/);
    } finally { await b.close(); }
  });
  test(`U3 ${width}px: every control is at least 24x24 CSS px (WCAG 2.2 target size)`, async () => {
    const b = await boot(width); try {
      const small = await b.page.$$eval('button, input:not(.a-hide), select, label.a-btn', (els) => els.filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { t: e.tagName + (e.type ? ':' + e.type : '') + ' ' + (e.id || e.getAttribute('aria-label') || ''), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.w < 24 || x.h < 24));
      assert.deepEqual(small, []);
    } finally { await b.close(); }
  });
  test(`U4 ${width}px: hostile long title, unbroken 300-char client name, and 500 items do not overflow or hang`, async () => {
    const b = await boot(width); try {
      const t0 = Date.now();
      await b.page.evaluate(() => { const items = []; for (let i = 0; i < 500; i++) items.push({ itemId: 'i' + i, source: 'finding', clientId: 'C' + (i % 20), clientLabel: i === 0 ? 'X'.repeat(300) : null, periodId: '2026-10', periodLabel: '2026-10', runId: 'r', title: i === 0 ? '<img src=x onerror=window.__pwn=1>' + 'Y'.repeat(400) : 'item ' + i, evidence: 'confirmed', confidence: 'unknown', amount: { minor: 1000 + i, currency: i % 2 ? 'EUR' : 'GBP' }, rowsTotal: 1, fingerprint: 'f' + i, checkedOn: null }); window.__sfaInbox.reset({ items, coverage: [] }); });
      assert.ok(Date.now() - t0 < 5000, 'render time');
      assert.equal(await b.page.evaluate(() => window.__pwn), undefined, 'markup executed');
      assert.equal(await b.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'horizontal scroll');
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await b.page.screenshot({ path: SHOTS + `/rv-long-${width}.png` }); }
    } finally { await b.close(); }
  });
}
test('U5 headline does not blend confirmed and needs-review into one number', async () => {
  const b = await boot(1280); try {
    const h = await b.page.$eval('#a-head', (e) => e.textContent);
    assert.ok(!/^\d+ items? need/.test(h), 'headline: ' + h);
  } finally { await b.close(); }
});
