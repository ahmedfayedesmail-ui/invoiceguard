// Drives the real Queue page in headless Chrome. Synthetic demo data only. Needs puppeteer-core and a Chrome (CHROME_BIN or /usr/bin/google-chrome).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

test('static: web/office never uses innerHTML, eval, storage or network APIs', () => {
  const bad = []; for (const n of readdirSync(ROOT + 'web/office')) readFileSync(ROOT + 'web/office/' + n, 'utf8').split('\n').forEach((l, i) => { if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|serviceWorker/.test(l)) bad.push(`${n}:${i + 1}`); });
  assert.deepEqual(bad, []);
});
test('Queue page: sorted list, required reasons, decisions never change state or amount, stale returns the item, keyboard, lanes', { timeout: 120000, skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1200, height: 900 });
    const errors = [], reqs = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e))); page.on('request', (r) => reqs.push(r.url()));
    await page.goto(base + '/web/office/queue.html', { waitUntil: 'networkidle0' });
    await page.waitForSelector('#q-table');
    const rows = () => page.$$eval('#q-table tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
    const num = (s) => Number(s.replace(/[^0-9.]/g, ''));
    let r0 = await rows(); assert.ok(r0.length >= 5, 'rows: ' + r0.length);
    const vals = r0.map((r) => r[0]).filter((v) => v !== '\u2014').map(num); assert.deepEqual(vals, [...vals].sort((a, b) => b - a), 'value-descending');
    assert.ok(r0.every((r) => r[1].length > 3 && !/^\d/.test(r[1])), 'every row names its state in words');
    // keyboard: j moves selection
    await page.focus('#q-table tbody tr[aria-selected="true"]'); const k0 = await page.$eval('tr[aria-selected="true"]', (t) => t.dataset.key); await page.keyboard.press('j'); const k1 = await page.$eval('tr[aria-selected="true"]', (t) => t.dataset.key); assert.notEqual(k0, k1);
    await page.keyboard.press('k'); assert.equal(await page.$eval('tr[aria-selected="true"]', (t) => t.dataset.key), k0);
    // dismiss without a reason is refused and stays open
    const first = r0[0]; await page.keyboard.press('d'); await page.waitForSelector('#q-form'); assert.equal(await page.evaluate(() => document.activeElement.id), 'q-reason', 'focus moves to the reason field');
    await page.type('#q-by', 'J. Perez'); await page.click('#q-save'); await page.waitForFunction(() => document.getElementById('q-form-err').textContent.length > 0);
    assert.match(await page.$eval('#q-form-err', (e) => e.textContent), /reason/i); assert.equal((await rows()).length, r0.length);
    // accept with a reason: leaves the open list, state and value unchanged in the Accepted view
    await page.click('#q-cancel'); await page.focus('#q-table tbody tr[aria-selected="true"]'); await page.keyboard.press('a'); await page.waitForSelector('#q-form'); await page.type('#q-reason', 'invoice matches the rows'); await page.type('#q-by', ''); await page.click('#q-save');
    await page.waitForFunction((n) => document.querySelectorAll('#q-table tbody tr').length === n - 1, {}, r0.length);
    assert.match(await page.$eval('#q-status', (e) => e.textContent), /unchanged/);
    await page.select('#q-disp', 'accepted'); await page.waitForFunction(() => document.querySelectorAll('#q-table tbody tr').length === 1);
    const acc = (await rows())[0]; assert.equal(acc[0], first[0], 'amount unchanged'); assert.equal(acc[1], first[1], 'state unchanged'); assert.match(acc[8], /Accepted/);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#q-hist li').length), 1);
    // stale: a simulated re-run that changes the accepted amount sends it back to open, with history
    await page.click('#q-rerun'); await page.select('#q-disp', 'open'); await page.waitForSelector('.q-stale');
    const back = (await rows()).find((r) => /no longer applies/.test(r[8])); assert.ok(back, 'stale item is back in the open list'); assert.notEqual(back[0], first[0], 'it shows the new amount, not the old one');
    await page.click('tr.on'); assert.ok(await page.$('#q-stale')); assert.equal(await page.evaluate(() => document.querySelectorAll('#q-hist li').length), 1, 'history kept');
    // lanes
    await page.click('[role=tab]:nth-child(2)'); await page.waitForSelector('#q-note'); assert.match(await page.$eval('#q-note', (e) => e.textContent), /never added to any figure/);
    const est = await rows(); assert.ok(est.every((r) => r[0].endsWith('*') || r[0] === '\u2014'), 'estimates carry the asterisk');
    await page.click('[role=tab]:nth-child(3)'); const headers = await page.$$eval('#q-table th', (h) => h.map((x) => x.textContent)); if (headers.length) assert.ok(!headers.includes('Value'), 'a held item shows no value column');
    // currency never mixed
    await page.click('[role=tab]:nth-child(1)'); await page.select('#q-cur', 'GBP'); const g = await rows(); assert.ok(g.every((r) => r[0] === '\u2014' || /GBP/.test(r[0])));
    await page.screenshot({ path: '/tmp/queue-shot.png' });
    // privacy: nothing stored, no foreign requests, no console errors
    const stores = await page.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: (await indexedDB.databases()).length, caches: (await caches.keys()).length }));
    assert.deepEqual(stores, { ls: 0, ss: 0, ck: '', idb: 0, caches: 0 }); assert.ok(reqs.every((u) => u.startsWith(base) || u.startsWith('data:')), reqs.join(' ')); assert.deepEqual(errors, []);
    assert.match(await page.$eval('#saved', (e) => e.textContent), /NOT SAVED/);
  } finally { await browser.close(); server.close(); }
});
