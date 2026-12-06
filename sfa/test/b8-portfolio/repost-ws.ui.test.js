// W1b e2e: the workspace page itself - import two periods, save, reload, and the Possible-duplicates lane
// shows the re-post; a tampered file is refused. SYNTHETIC data only. Needs puppeteer-core and Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { generate } from '../../gen/generate.js';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
const VERDICT = /overcharg|fraud|stolen|Amazon owes|proven|confirmed|\bowed?\b|\bguilty\b|\bbilled twice\b/i;

const a = generate({ seed: 4401, periodDays: 28, days: 28, currency: 'EUR', faults: [] }).files[0];
const b = a + '\n'; // different bytes, every order line posted again: an unmistakable re-post
const dir = mkdtempSync(join(tmpdir(), 'w1b-e2e-'));
const fa = join(dir, 'settlement-a.txt'), fb = join(dir, 'settlement-b.txt');
writeFileSync(fa, a); writeFileSync(fb, b);

async function withPage(fn) {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { const d = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'text/plain' }); res.end(d); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); const errors = [], reqs = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (r) => reqs.push(r.url()));
    await page.goto(base + '/web/workspace.html', { waitUntil: 'load' });
    await fn(page, errors, reqs);
  } finally { await browser.close(); server.close(); }
}

const notes = (page) => page.$eval('#notes', (n) => n.textContent);
async function importPeriod(page, file, label) {
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Add files/.test(x.textContent)); if (b) b.click(); });
  const input = await page.waitForSelector('#import-files', { visible: true });
  await input.uploadFile(file);
  await page.waitForFunction(() => document.querySelector('#import-list .file.ok') || document.querySelector('#import-list .file.bad'), { timeout: 60000 });
  await page.evaluate((lab) => { const l = document.querySelector('#import-label'); l.value = lab; l.dispatchEvent(new Event('input')); }, label);
  const before = await notes(page);
  await page.click('#import-run');
  const settled = () => page.waitForFunction((b4) => { const t = document.querySelector('#notes')?.textContent ?? ''; return t !== b4 && /Stored period|Cannot use|did not run|No period was added/.test(t); }, { timeout: 180000 }, before);
  const dup = () => page.waitForSelector('#import-anyway', { visible: true, timeout: 180000 }).then((h) => h.click());
  await Promise.race([settled().then(() => 'done'), dup().then(() => 'dup')]).then(async (w) => { if (w === 'dup') await settled(); });
  assert.match(await notes(page), /Stored period/, 'the import of ' + label + ' is stored');
}

test('W1b e2e: import, save, reload, duplicates lane shows the re-post; tampered file refused', { timeout: 300000, skip }, async () => {
  await withPage(async (page, errors, reqs) => {
    // client + two periods
    await page.type('#client-add-input', 'Syn E2E');
    await page.click('#client-add-btn');
    await page.waitForSelector('#import-files', { visible: true, timeout: 30000 });
    await importPeriod(page, fa, '2026-10');
    await importPeriod(page, fb, '2026-11');
    // save: capture the blob bytes in page context (no CDP download needed)
    await page.evaluate(() => { const orig = URL.createObjectURL.bind(URL); window.__blob = null; URL.createObjectURL = (bl) => { window.__blob = bl; return orig(bl); }; });
    await page.click('#ws-save');
    await page.waitForFunction(() => window.__blob !== null, { timeout: 60000 });
    const b64 = await page.evaluate(() => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(window.__blob); }));
    const bytes = Buffer.from(b64, 'base64');
    assert.ok(bytes.length > 500, 'a real .sfaws was saved');
    const saved = join(dir, 'ws.sfaws'); writeFileSync(saved, bytes);
    // reload and open the saved file
    await page.reload({ waitUntil: 'load' });
    const open = await page.waitForSelector('#ws-open');
    await open.uploadFile(saved);
    await page.waitForFunction(() => /Workspace opened/.test(document.querySelector('#live')?.textContent ?? '') || /Nothing was opened/.test(document.querySelector('#notes')?.textContent ?? ''), { timeout: 60000 });
    // queue -> duplicates lane
    await page.click('#nav-queue');
    await page.waitForSelector('input[name="lane"][value="duplicates"]', { timeout: 30000 });
    await page.click('input[name="lane"][value="duplicates"]');
    await page.waitForFunction(() => document.querySelector('#dup-table') || document.querySelector('#dup-empty'), { timeout: 60000 });
    const layout = await page.evaluate(() => ({ footer: getComputedStyle(document.querySelector('footer.stat')).position, tableWidth: document.querySelector('#dup-table').getBoundingClientRect().width }));
    assert.equal(layout.footer, 'static', 'the saved-state footer must not cover queue rows while scrolling');
    assert.ok(layout.tableWidth >= 960, 'source identifiers must not be squeezed into single-character columns');
    const body = await page.$eval('#view', (n) => n.textContent);
    assert.match(body, /same settlement line appears in 2 periods/i, 'the re-post is listed after save and reload');
    assert.match(body, /estimate only/i);
    assert.match(body, /pseudonymous, not anonymous/i, 'the privacy property is stated honestly');
    const scrubbed = body.replace(/not a confirmed duplicate/gi, ''); // the designed hedge is anti-verdict copy, not a verdict
    assert.ok(!VERDICT.test(scrubbed), 'no verdict words: ' + scrubbed.match(VERDICT)?.[0]);
    assert.ok(!/possible duplicates across periods/i.test(body) || !/Total/.test(body), 'no money total presentation');
    assert.ok(errors.length === 0, 'console errors: ' + errors.join(' | '));
    assert.ok(!reqs.some((u) => /^https?:/.test(u) && !u.startsWith('http://127.0.0.1:')), 'no off-origin request: ' + reqs.filter((u) => /^https?:/.test(u) && !u.startsWith('http://127.0.0.1:')).join(','));
  });
});

test('W1b e2e: a tampered .sfaws is refused on open, nothing is opened', { timeout: 120000, skip }, async () => {
  // a valid file, built in Node exactly as the page would save it, then one byte flipped
  const { newWs } = await import('../b2-workspace/fixtures.js');
  const { runAudit } = await import('../../src/index.js');
  const ws = newWs(); const cid = ws.addClient('Syn tamper');
  await ws.addPeriod(cid, { label: '2026-10', report: runAudit({ settlements: [a] }), sources: [{ source: 'settlement', text: a }] });
  const good = Buffer.from((await ws.save()).bytes);
  const bad = Buffer.from(good); bad[bad.length >> 1] ^= 0xff;
  const tampered = join(dir, 'ws-tampered.sfaws'); writeFileSync(tampered, bad);
  await withPage(async (page) => {
    const open = await page.waitForSelector('#ws-open');
    await open.uploadFile(tampered);
    await page.waitForFunction(() => /Nothing was opened/.test(document.querySelector('#notes')?.textContent ?? '') || /Workspace opened/.test(document.querySelector('#live')?.textContent ?? ''), { timeout: 60000 });
    if (/Nothing was opened/.test(await notes(page))) return; // the damage was in a part read at open: refused outright
    await page.click('#ws-verify'); // the damage is in a stored entry: Verify names it
    await page.waitForFunction(() => /do not match|all match/.test(document.querySelector('#notes')?.textContent ?? ''), { timeout: 60000 });
    assert.match(await notes(page), /do not match/i, 'the tampered entry is caught, never silently trusted');
  });
});
