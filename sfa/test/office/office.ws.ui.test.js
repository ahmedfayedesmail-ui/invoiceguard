// B2c in headless Chrome: save/open of the workspace file, tamper refusal, compare screen, keyboard flow. SYNTHETIC data only.
// Needs puppeteer-core and Chrome (CHROME_BIN or /usr/bin/google-chrome).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readZip, zipStore } from '../../src/report/zip.js';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

test('Office page B2c: workspace save/open, tamper refused, compare, keyboard', { timeout: 150000, skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const tmp = '/tmp/sfa-b2c-'; const fs = await import('node:fs');
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1200, height: 900 });
    const errors = [], reqs = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e))); page.on('request', (r) => reqs.push(r.url()));
    let unloadPrompts = 0; page.on('dialog', (d) => { unloadPrompts++; d.accept(); });
    const boot = async () => { await page.goto(base + '/web/office/office.html', { waitUntil: 'networkidle0' }); await page.waitForSelector('#q-table'); await page.evaluate(() => { URL.createObjectURL = ((o) => (b) => { window.__blob = b; return o.call(URL, b); })(URL.createObjectURL); HTMLAnchorElement.prototype.click = function () { window.__dl = this.download; }; }); };
    const footer = () => page.$eval('#saved', (e) => e.textContent), msg = () => page.$eval('#ws-msg', (e) => e.textContent);
    const active = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.dataset?.action || document.activeElement?.tagName);
    await boot(); assert.match(await footer(), /NOT SAVED/);

    // ---- keyboard: tabs ----
    await page.focus('#t-queue'); await page.keyboard.press('ArrowRight'); assert.equal(await page.$eval('#t-signoff', (e) => e.getAttribute('aria-selected')), 'true'); assert.equal(await active(), 't-signoff');
    await page.keyboard.press('ArrowRight'); assert.equal(await active(), 't-compare'); await page.keyboard.press('End'); assert.equal(await active(), 't-log'); await page.keyboard.press('ArrowRight'); assert.equal(await active(), 't-queue'); await page.keyboard.press('ArrowLeft'); assert.equal(await active(), 't-log'); await page.keyboard.press('Home'); assert.equal(await active(), 't-queue');
    assert.deepEqual(await page.$$eval('[aria-label="Office screens"] [role=tab]', (t) => t.map((x) => x.tabIndex)), [0, -1, -1, -1], 'only the active tab is in the Tab order');
    assert.equal(await page.$$eval('[role=tabpanel]', (p) => p.filter((x) => !x.hidden).length), 1);

    // ---- a decision, then Save ----
    const key0 = await page.$eval('#q-table tbody tr', (t) => t.dataset.key); await page.evaluate((k) => document.querySelector(`tr[data-key="${k}"]`).click(), key0);
    await page.waitForSelector('[data-action="dismiss"]'); await page.click('[data-action="dismiss"]'); await page.waitForSelector('#q-reason'); await page.type('#q-by', 'J. Perez'); await page.type('#q-reason', 'checked the rows'); await page.click('#q-save');
    await page.waitForFunction(() => /1 change exists/.test(document.getElementById('saved').textContent)); assert.match(await footer(), /NOT SAVED/);
    await page.click('#ws-save'); await page.waitForFunction(() => window.__blob && /^Saved: \d{1,2} \w{3} 20\d{2}, \d{2}:\d{2} local/.test(document.getElementById('saved').textContent) /* CHANGED 2026-12-03 (wave-3): plain local time on screen, ISO stays in the file */);
    assert.ok(!/NOT SAVED/.test(await footer())); assert.match(await page.evaluate(() => window.__dl), /\.sfaws$/); assert.match(await msg(), /handed to your browser's downloads/);
    const b64 = await page.evaluate(async () => { const u = new Uint8Array(await window.__blob.arrayBuffer()); let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); });
    const good = Buffer.from(b64, 'base64'); fs.writeFileSync(tmp + 'good.sfaws', good);
    const names = readZip(good).map((e) => e.name); assert.ok(names.includes('log.jsonl') && names.some((n) => /decisions\.jsonl$/.test(n)));
    // a later change flips the footer back to NOT SAVED, and names the last saved file
    await page.evaluate((k) => document.querySelector(`tr[data-key="${k}"]`)?.click(), (await page.$$eval('#q-table tbody tr', (t) => t.map((x) => x.dataset.key)))[0]);
    await page.click('[data-action="defer"]'); await page.waitForSelector('#q-reason'); await page.type('#q-by', 'J. Perez'); await page.type('#q-reason', 'second change'); await page.click('#q-save');
    await page.waitForFunction(() => /NOT SAVED/.test(document.getElementById('saved').textContent)); assert.match(await footer(), /last saved file is from \d{1,2} \w{3} 20\d{2}, \d{2}:\d{2} local/); // CHANGED 2026-12-03 (wave-3): plain local time on screen, ISO stays in the file

    // ---- open: reload (page keeps nothing), the saved file restores the log ----
    await boot(); await page.click('#t-log'); assert.match(await page.$eval('#l-empty', (e) => e.textContent), /Nothing has been logged/);
    const input = await page.$('#ws-open'); await input.uploadFile(tmp + 'good.sfaws'); await page.waitForFunction(() => /^Opened\./.test(document.getElementById('ws-msg').textContent));
    await page.waitForSelector('#l-table'); assert.match(await page.$eval('#l-chain', (e) => e.textContent), /Chain intact: 1 entry/); assert.match(await page.$eval('#l-table tbody tr', (t) => t.textContent), /Decision/); assert.match(await footer(), /\(opened from file\)/);

    // ---- tamper 1: one decision line edited, manifest untouched ----
    const es = readZip(good).map((e) => ({ name: e.name, bytes: Buffer.from(e.bytes) }));
    const mk = (fn) => { const out = es.map((e) => (fn(e) ?? e)).filter(Boolean); return Buffer.from(zipStore(out, { date: new Date(Date.UTC(2026, 11, 2)) })); };
    const dec = names.find((n) => /decisions\.jsonl$/.test(n));
    fs.writeFileSync(tmp + 'bad1.sfaws', mk((e) => (e.name === dec ? { name: e.name, bytes: Buffer.from(e.bytes.toString().replace('checked the rows', 'checked the rowz')) } : null)));
    await boot(); await page.$('#ws-open').then((i) => i.uploadFile(tmp + 'bad1.sfaws')); await page.waitForFunction(() => /^Refused/.test(document.getElementById('ws-msg').textContent));
    assert.match(await msg(), /decisions\.jsonl/); assert.match(await msg(), /Nothing was loaded/); await page.click('#t-log'); assert.ok(await page.$('#l-empty'), 'nothing loaded around the damaged part'); assert.match(await footer(), /NOT SAVED/);
    // ---- tamper 2: a part dropped from the file ----
    fs.writeFileSync(tmp + 'bad2.sfaws', mk((e) => (e.name === 'log.jsonl' ? false : null)));
    await page.$('#ws-open').then((i) => i.uploadFile(tmp + 'bad2.sfaws')); await page.waitForFunction(() => /log\.jsonl/.test(document.getElementById('ws-msg').textContent)); assert.match(await msg(), /^Refused/);
    // not a workspace at all
    fs.writeFileSync(tmp + 'junk.sfaws', 'not a zip'); await page.$('#ws-open').then((i) => i.uploadFile(tmp + 'junk.sfaws')); await page.waitForFunction(() => /^Refused/.test(document.getElementById('ws-msg').textContent) && /not a workspace/i.test(document.getElementById('ws-msg').textContent));

    // ---- compare: keyboard only ----
    await page.focus('#t-queue'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.waitForSelector('#c-over');
    const over = await page.$$eval('#c-over tbody tr', (trs) => trs.map((t) => t.textContent)); assert.equal(over.length, 6); assert.match(over[5], /needs two periods/); assert.ok(!/null|undefined|NaN/.test(over.join()));
    await page.focus('[data-focus^="open-"]'); await page.keyboard.press('Enter'); assert.equal(await active(), 'c-detail-h');
    await page.waitForSelector('[data-group="notFound"]');
    const groups = await page.$$eval('[data-group]', (g) => g.map((x) => x.dataset.group)); assert.ok(['new', 'notFound', 'changedMoney', 'changedState'].every((x) => groups.includes(x)), groups.join());
    const ctext = await page.$eval('#compare', (e) => e.textContent); assert.ok(!/\b(removed|resolved|gone|fixed|recovered)\b/i.test(ctext)); assert.match(await page.$eval('[data-group="notFound"] li', (e) => e.textContent), /Not in the later period\. This does not show why/); assert.equal(await page.$eval('[data-group="notFound"] li', (e) => e.dataset.status), 'unknown');
    assert.match(await page.$eval('#c-totals', (e) => e.textContent), /EUR \d/); assert.ok(!/null|undefined|NaN/.test(ctext));
    // selects by keyboard keep focus; same period twice is said
    await page.focus('#c-b'); await page.keyboard.press('ArrowUp'); await page.waitForSelector('#c-same'); assert.equal(await active(), 'c-b'); await page.keyboard.press('ArrowDown'); await page.waitForSelector('#c-title'); assert.equal(await active(), 'c-b');
    // client with a rules difference says so; client with one period says so
    await page.focus('#c-client'); await page.select('#c-client', (await page.$$eval('#c-client option', (o) => o.map((x) => x.value)))[3]); await page.waitForSelector('[data-note]'); assert.match(await page.$eval('[data-note]', (e) => e.textContent), /Rules or packs differ/); assert.equal(await active(), 'c-client');
    await page.select('#c-client', (await page.$$eval('#c-client option', (o) => o.map((x) => x.value)))[5]); await page.waitForSelector('#c-none');
    await page.screenshot({ path: '/tmp/office-compare-shot.png' });

    // ---- keyboard: sign-off and log keep focus ----
    await page.click('#t-signoff'); await page.waitForSelector('[data-action="request_review"]'); await page.focus('[data-action="request_review"]'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.getElementById('s-err').textContent.length > 0);
    assert.equal(await active(), 'request_review', 'focus stays on the button after a refused action'); assert.match(await page.$eval('#s-err', (e) => e.getAttribute('role')), /alert/);
    await page.$('#ws-open').then((i) => i.uploadFile(tmp + 'good.sfaws')); await page.waitForFunction(() => /^Opened\./.test(document.getElementById('ws-msg').textContent));
    await page.click('#t-log'); await page.focus('#l-event'); await page.keyboard.press('ArrowDown'); await page.waitForFunction(() => document.getElementById('l-event').value !== ''); assert.equal(await active(), 'l-event', 'focus stays in the Event filter');
    const stores = await page.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: (await indexedDB.databases()).length, caches: (await caches.keys()).length })); assert.deepEqual(stores, { ls: 0, ss: 0, ck: '', idb: 0, caches: 0 });
    assert.ok(reqs.every((u) => u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:')), reqs.join(' ')); assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  } finally { await browser.close(); server.close(); }
});
