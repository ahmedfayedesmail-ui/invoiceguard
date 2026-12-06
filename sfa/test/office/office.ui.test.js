// Drives the Office demo page (Queue, Sign-off, Log) in headless Chrome. SYNTHETIC data only. Needs puppeteer-core and Chrome (CHROME_BIN or /usr/bin/google-chrome).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

test('static: new office screens use no innerHTML, eval, storage or network API, and no forbidden claim string', () => {
  const forbidden = JSON.parse(readFileSync(ROOT + '../docs/product/forbidden-claims.json', 'utf8')).rules.filter((r) => r.match === 'substring').flatMap((r) => r.strings.map((s) => s.toLowerCase()));
  const bad = [];
  for (const n of readdirSync(ROOT + 'web/office')) { const t = readFileSync(ROOT + 'web/office/' + n, 'utf8'); t.split('\n').forEach((l, i) => { if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|serviceWorker/.test(l)) bad.push(`${n}:${i + 1}`); }); for (const f of forbidden) if (t.toLowerCase().includes(f)) bad.push(`${n}: forbidden "${f}"`); }
  assert.ok(forbidden.length > 5); assert.deepEqual(bad, []);
});
test('Office page: claim-by clock, .ics download, close-as-reimbursed proposal, Sign-off and Log screens', { timeout: 150000, skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1200, height: 900 });
    const errors = [], reqs = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e))); page.on('request', (r) => reqs.push(r.url()));
    await page.goto(base + '/web/office/office.html', { waitUntil: 'networkidle0' }); await page.waitForSelector('#q-table');
    const rows = () => page.$$eval('#q-table tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
    const keys = await page.$$eval('#q-table tbody tr', (trs) => trs.map((t) => t.dataset.key));
    // walk the list: collect clock texts and find a row with a proposal
    const clocks = new Set(); let propKey = null, verifiedKey = null;
    for (const k of keys) {
      await page.evaluate((key) => document.querySelector(`tr[data-key="${key}"]`).click(), k); if (!(await page.$('#q-clock'))) continue;
      const c = await page.$eval('#q-clock', (e) => ({ status: e.dataset.status, text: e.textContent })); clocks.add(c.status);
      if (c.status === 'not_verified') { assert.match(c.text, /window not verified/); assert.ok(!/\d{4}-\d{2}-\d{2}/.test(c.text), 'no date when not verified'); assert.equal(await page.$('#q-ics'), null, 'no reminder button without a verified date'); }
      if ((c.status === 'open' || c.status === 'past') && !verifiedKey) { verifiedKey = k; assert.match(c.text, /Claim-by date \d{4}-\d{2}-\d{2}/); assert.ok(await page.$('#q-ics')); }
      if (!propKey && await page.$('#q-proposal')) propKey = k;
    }
    assert.ok(clocks.has('not_verified') && (clocks.has('open') || clocks.has('past')), [...clocks].join()); assert.ok(propKey, 'a proposal is shown for a matching reimbursement row'); assert.ok(verifiedKey);
    // .ics download built in the page
    await page.evaluate((key) => document.querySelector(`tr[data-key="${key}"]`).click(), verifiedKey); await page.waitForSelector('#q-ics');
    await page.evaluate(() => { const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blob = b; return o.call(URL, b); }; HTMLAnchorElement.prototype.click = function () { window.__dl = this.download; }; });
    await page.click('#q-ics'); await page.waitForFunction(() => window.__blob);
    const ics = await page.evaluate(async () => (await window.__blob.text())); assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n')); assert.match(ics, /UID:[0-9a-f]{32}@sfa\.invalid/); assert.match(await page.evaluate(() => window.__dl), /\.ics$/);
    // proposal: nothing changed before confirm; then confirm closes without changing amount or state
    await page.evaluate((key) => document.querySelector(`tr[data-key="${key}"]`).click(), propKey); await page.waitForSelector('#q-proposal');
    assert.match(await page.$eval('#q-proposal', (e) => e.textContent), /Nothing is closed until the office confirms/); assert.ok((await page.$$('#q-prop-rows tbody tr')).length >= 1);
    const before = (await rows()).find((r) => true); const openCount = (await rows()).length;
    const sel = await page.$eval('tr.on', (t) => [...t.children].map((c) => c.textContent)); assert.equal((await rows()).length, openCount, 'viewing a proposal changes nothing');
    await page.click('#q-close'); await page.waitForSelector('#q-form'); await page.type('#q-by', 'J. Perez'); await page.click('#q-save'); await page.waitForFunction(() => document.getElementById('q-form-err').textContent.length > 0); assert.match(await page.$eval('#q-form-err', (e) => e.textContent), /reason/i);
    await page.type('#q-reason', 'read the rows, Amazon paid under that case'); await page.click('#q-save');
    await page.waitForFunction((n) => document.querySelectorAll('#q-table tbody tr').length === n - 1, {}, openCount); assert.match(await page.$eval('#q-status', (e) => e.textContent), /unchanged/);
    await page.select('#q-disp', 'closed_reimbursed'); await page.waitForFunction(() => document.querySelectorAll('#q-table tbody tr').length === 1);
    const closed = (await rows())[0]; assert.equal(closed[0], sel[0], 'amount unchanged'); assert.equal(closed[1], sel[1], 'state unchanged'); assert.match(closed[8], /Closed by office as reimbursed/);
    // sign-off: blockers stand, request is refused with a message, nothing recorded
    await page.click('#t-signoff'); await page.waitForSelector('#s-state'); assert.equal(await page.$eval('#s-state', (e) => e.dataset.state), 'draft'); assert.ok(!/null|undefined/.test(await page.$eval('#signoff', (e) => e.textContent)), 'no stray null or undefined text');
    const checks = await page.$$eval('#s-check li', (l) => l.map((x) => [x.dataset.id, x.dataset.ok])); assert.ok(checks.some(([id, ok]) => id === 'no_open_items' && ok === 'no')); assert.ok(checks.some(([id]) => id === 'claim_window_open'));
    await page.click('[data-action="request_review"]'); await page.waitForFunction(() => document.getElementById('s-err').textContent.length > 0); assert.match(await page.$eval('#s-err', (e) => e.textContent), /blocker/); assert.equal(await page.$('#s-hist li'), null);
    assert.match(await page.$eval('#s-h', (e) => e.parentElement.textContent), /not a login and not a legal signature/);
    // log: chain intact, the decision is listed with the rows it named
    await page.click('#t-log'); await page.waitForSelector('#l-table'); assert.match(await page.$eval('#l-chain', (e) => e.textContent), /Chain intact: 1 entry/);
    const lrow = await page.$eval('#l-table tbody tr', (t) => t.textContent); assert.match(lrow, /Decision/); assert.match(lrow, /1 reimbursement row named/); assert.match(await page.$eval('#l-note', (e) => e.textContent), /does not stop someone who rewrites the whole chain/);
    await page.screenshot({ path: '/tmp/office-log-shot.png' });
    const stores = await page.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: (await indexedDB.databases()).length, caches: (await caches.keys()).length }));
    assert.deepEqual(stores, { ls: 0, ss: 0, ck: '', idb: 0, caches: 0 }); assert.ok(reqs.every((u) => u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:')), reqs.join(' ')); assert.deepEqual(errors, []);
    assert.match(await page.$eval('#saved', (e) => e.textContent), /NOT SAVED/);
  } finally { await browser.close(); server.close(); }
});
