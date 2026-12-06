// W1: drives the Portfolio demo page in headless Chrome and checks the Possible-duplicates lane. SYNTHETIC only.
// Needs puppeteer-core and Chrome (CHROME_BIN or /usr/bin/google-chrome).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

test('Portfolio page: the possible-duplicates lane is estimate-only and its money is in no total', { timeout: 150000, skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
    const errors = [], reqs = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e))); page.on('request', (r) => reqs.push(r.url()));
    await page.goto(base + '/web/office/portfolio.html', { waitUntil: 'networkidle0' }); await page.waitForSelector('#p-ranked tbody tr');

    // the demo workspace carries one synthetic re-post in C-101 (2026-08 and 2026-10)
    await page.waitForSelector('#p-reposts tbody tr');
    const rows = await page.$$eval('#p-reposts tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
    assert.equal(rows.length, 1, 'exactly the one seeded demo re-post is listed');
    const [value, what, client, market, periods, rowCount, why] = rows[0];
    assert.match(value, /4\.20 EUR\*$/, 'estimate figure, marked with *');
    assert.match(what, /possible duplicate/i);
    assert.match(client, /^C-101 /);
    assert.match(periods, /2026-08/); assert.match(periods, /2026-10/);
    assert.match(rowCount, /2 lines/);
    assert.match(why, /not a confirmed duplicate/i, 'the row says a person must check');

    // the lane sits below the estimates list and carries the estimate-only note
    const order = await page.evaluate(() => { const a = document.getElementById('p-estimates'), b = document.getElementById('p-reposts'); return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING; });
    assert.ok(order, 'the repost lane sits below the estimates list');
    assert.match(await page.$eval('#p-repost-note', (e) => e.textContent), /estimate only/i);
    assert.match(await page.$eval('#p-repost-total', (e) => e.textContent), /4\.20 EUR\* in 1 group/);

    // the three money figures equal the sums of their own visible rows: the re-post figure is in none of them
    const totals = await page.$$eval('#p-totals dd', (dds) => Object.fromEntries(dds.map((d) => [d.dataset.kind, d.textContent])));
    assert.ok(totals.claimable && totals.needsReview && totals.estimate, 'three separate figures still shown');
    const minor = (t) => Math.round(parseFloat(String(t).replace(/[^\d.]/g, '')) * 100);
    const LABEL_CLAIMABLE = 'Arithmetic on your rows';
    const ranked = await page.$$eval('#p-ranked tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
    const sumClaimable = ranked.filter((r) => r[2] === LABEL_CLAIMABLE).reduce((s, r) => s + minor(r[1]), 0);
    assert.equal(minor(totals.claimable), sumClaimable, 'the claimable figure is exactly the sum of the claimable rows');
    const est = await page.$$eval('#p-estimates tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
    const sumEst = est.reduce((s, r) => s + minor(r[0]), 0);
    assert.equal(minor(totals.estimate), sumEst, 'the estimate figure is exactly the sum of the estimate rows');
    const outsideReposts = await page.evaluate(() => {
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('#p-reposts, #p-repost-total').forEach((e) => e.remove());
      return clone.textContent;
    });
    assert.ok(!outsideReposts.includes('4.20 EUR*'), 'the re-post figure appears only in the repost lane and its own total line');

    // no verdict words, no console errors, no off-origin request
    const bodyText = await page.evaluate(() => document.body.textContent);
    assert.ok(!/days left/i.test(bodyText), 'no forbidden day-count wording on the page');
    assert.deepEqual(errors, []);
    assert.ok(reqs.every((u) => u.startsWith(base) || u.startsWith('data:')), 'no request left the page origin: ' + reqs.filter((u) => !u.startsWith(base)).join(','));
  } finally {
    await browser.close(); server.close();
  }
});
