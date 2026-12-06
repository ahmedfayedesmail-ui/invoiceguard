// Drives the Portfolio demo page (B8) in headless Chrome. SYNTHETIC data only. Needs puppeteer-core and Chrome (CHROME_BIN or /usr/bin/google-chrome).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

test('static: the portfolio files contain no forbidden claim string and no storage or network primitive', () => {
  const forbidden = JSON.parse(readFileSync(ROOT + '../docs/product/forbidden-claims.json', 'utf8')).rules.filter((r) => r.match === 'substring').flatMap((r) => r.strings.map((s) => s.toLowerCase()));
  assert.ok(forbidden.length > 5);
  for (const n of ['portfolio.html', 'portfolio-view.js', 'portfolio-screen.js', 'portfolio-page.js', 'portfolio-demo.js']) {
    const t = readFileSync(ROOT + 'web/office/' + n, 'utf8'); const bad = [];
    t.split('\n').forEach((l, i) => { if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|serviceWorker/.test(l)) bad.push(`${n}:${i + 1}`); });
    for (const f of forbidden) if (t.toLowerCase().includes(f)) bad.push(`${n}: forbidden "${f}"`);
    assert.deepEqual(bad, [], n);
  }
});

test('Portfolio page: ranked order, separate estimates and held lists, verified-clock rule, decision flow', { timeout: 150000, skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const minor = (t) => Math.round(parseFloat(String(t).replace(/[^\d.]/g, '')) * 100);
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
    const errors = [], reqs = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e))); page.on('request', (r) => reqs.push(r.url()));
    await page.goto(base + '/web/office/portfolio.html', { waitUntil: 'networkidle0' }); await page.waitForSelector('#p-ranked tbody tr');

    const rows = () => page.$$eval('#p-ranked tbody tr', (trs) => trs.map((t) => ({ key: t.dataset.key, cells: [...t.children].map((c) => c.textContent), clockStatus: t.querySelector('.p-clock')?.dataset.status ?? '' })));
    const first = await rows();
    assert.ok(first.length >= 6, 'the demo workspace fills the queue');

    // 1. ranking: the claimable group comes first; within it, amounts are non-increasing
    const LABEL_CLAIMABLE = 'Arithmetic on your rows';
    let i = 0; let prev = Infinity;
    while (i < first.length && first[i].cells[2] === LABEL_CLAIMABLE) { const v = minor(first[i].cells[1]); assert.ok(v <= prev, `claimable amounts descend (row ${i})`); prev = v; i++; }
    assert.ok(i >= 2, 'at least two claimable rows in the demo');
    assert.ok(first.slice(i).every((r) => r.cells[2] !== LABEL_CLAIMABLE), 'no claimable row after another state');

    // 2. every row names client, period, rule, rows, state
    for (const r of first) {
      assert.match(r.cells[3], /^C-\d{3} /, 'client named'); assert.match(r.cells[4], /^2026-\d{2}$/, 'period named');
      assert.match(r.cells[5], /^D\d$/, 'rule named'); assert.match(r.cells[6], /^\d+ rows?$/, 'rows named'); assert.ok(r.cells[2].length > 3, 'state named');
    }

    // 3. the sort key is stated in plain words on the page
    const sortKey = await page.$eval('#p-sortkey', (e) => e.textContent);
    assert.match(sortKey, /largest amount first/); assert.match(sortKey, /One currency at a time/);

    // 4. totals: three separate figures; the claimable figure equals the sum of the visible claimable rows
    const totals = await page.$$eval('#p-totals dd', (dds) => Object.fromEntries(dds.map((d) => [d.dataset.kind, d.textContent])));
    assert.ok(totals.claimable && totals.needsReview && totals.estimate, 'three separate figures');
    const sumClaimable = first.filter((r) => r.cells[2] === LABEL_CLAIMABLE).reduce((s, r) => s + minor(r.cells[1]), 0);
    assert.equal(minor(totals.claimable), sumClaimable, 'the claimable figure is exactly the sum of the claimable rows');

    // 5. estimates: own list, below the ranked list, every value marked with *
    const order = await page.evaluate(() => { const a = document.getElementById('p-ranked'), b = document.getElementById('p-estimates'); return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING; });
    assert.ok(order, 'the estimates list sits below the ranked list, never above a claimable item');
    const est = await page.$$eval('#p-estimates tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
    assert.ok(est.length >= 1 && est.every((r) => r[0].endsWith('*')), 'estimate values are marked and separate');

    // 6. held: reasons shown, no amounts; a pruned period is listed
    const held = await page.$$eval('#p-held tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
    assert.ok(held.some((r) => /pruned/i.test(r[4])), 'a pruned period is listed with its reason');
    assert.ok(held.some((r) => /does not add up|not recognised/i.test(r[4])), 'a held file names its reason');

    // 7. claim-by: a date only where the window is verified; no day-count wording anywhere
    const clocks = first.map((r) => ({ status: r.clockStatus, text: r.cells[8] }));
    assert.ok(clocks.some((c) => c.status === 'not_verified'), 'some rows have no verified window');
    assert.ok(clocks.some((c) => c.status === 'open' || c.status === 'past'), 'some rows have a verified window');
    for (const c of clocks) {
      if (c.status === 'not_verified') { assert.match(c.text, /window not verified/i); assert.ok(!/\d{4}-\d{2}-\d{2}/.test(c.text), 'no date without a verified window'); }
      if (c.status === 'open' || c.status === 'past') assert.match(c.text, /\d{4}-\d{2}-\d{2}/, 'verified window shows its date');
    }
    const bodyText = await page.evaluate(() => document.body.textContent);
    assert.ok(!/days left/i.test(bodyText), 'no forbidden day-count wording on the page');

    // 8. decision flow: dismissing the first row takes it out of the queue, into the decided line, and into the log
    const before = first.length; const logBefore = await page.evaluate(() => window.__sfaPortfolio.logLength());
    const decidedBefore = await page.$eval('#p-decided', (e) => e.textContent);
    assert.match(decidedBefore, /No decisions yet/);
    await page.evaluate((key) => document.querySelector(`#p-ranked tr[data-key="${key}"]`).click(), first[0].key);
    await page.waitForSelector('#p-detail [data-action="dismiss"]');
    await page.click('#p-detail [data-action="dismiss"]'); await page.waitForSelector('#p-reason');
    await page.type('#p-reason', 'synthetic browser test dismissal'); await page.type('#p-by', 'Browser Test');
    await page.click('#p-save'); await page.waitForFunction((n) => document.querySelectorAll('#p-ranked tbody tr').length === n - 1, {}, before);
    const decidedAfter = await page.$eval('#p-decided', (e) => e.textContent);
    assert.match(decidedAfter, /1 item has a decision and left the queue \(dismissed 1\)/);
    assert.match(decidedAfter, /stays in the office log/);
    const logAfter = await page.evaluate(() => window.__sfaPortfolio.logLength());
    assert.equal(logAfter, logBefore + 1, 'the decision is in the office log');
    const keysAfter = (await rows()).map((r) => r.key);
    assert.ok(!keysAfter.includes(first[0].key), 'the dismissed item left the queue');
    assert.match(await page.$eval('#saved', (e) => e.textContent), /NOT SAVED/);

    // 9. no console errors, and every request stayed on this origin
    assert.deepEqual(errors, []);
    assert.ok(reqs.every((u) => u.startsWith(base) || u.startsWith('data:')), 'no request left the page origin: ' + reqs.filter((u) => !u.startsWith(base)).join(','));
  } finally {
    await browser.close(); server.close();
  }
});
