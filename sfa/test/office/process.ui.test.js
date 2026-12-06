// Drives the process lens panel on the Attention Inbox page in headless Chrome at 1280px and 390px. SYNTHETIC data only.
// What this pins: the panel renders from real case events, a median is withheld (in words) when there are fewer than the
// minimum finished waits, the "could not be computed" block is always present, nothing overflows at 390px, no console errors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

async function boot(width) {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width, height: width < 600 ? 800 : 900 });
  const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '/web/office/attention.html', { waitUntil: 'networkidle0' }); await page.waitForSelector('#process h2');
  return { page, errors, close: async () => { await browser.close(); server.close(); } };
}

test('the lens panel renders its stages, its waits section and the could-not-compute block', { skip }, async () => {
  const { page, errors, close } = await boot(1280);
  try {
    const t = await page.$eval('#process', (e) => e.innerText);
    assert.match(t, /What happened to each case/);
    assert.match(t, /Waiting on the client/);
    assert.match(t, /What came back/);
    assert.match(t, /What could not be computed/);
    // The block always exists. With the demo's open case it names the gap; on a clean workspace it says everything was readable.
    assert.match(t, /Everything recorded here could be read\.|could not be read|no decision recorded yet/);
    assert.equal(await page.$$eval('#process .p-stages li', (xs) => xs.length), 4, 'four stages, no more and no fewer');
    assert.deepEqual(errors, [], 'no console errors');
  } finally { await close(); }
});

test('below the minimum number of finished waits the panel shows words, never a middle figure', { skip }, async () => {
  const { page, errors, close } = await boot(1280);
  try {
    const text = await page.$eval('#process', (e) => e.innerText);
    const shown = /The middle case waited/.test(text);
    if (shown) assert.ok(false, 'the demo data has fewer finished waits than the minimum, so no middle value may be shown');
    assert.match(text, /No case has finished a wait yet|below the 5 needed before a middle value means anything/);
    assert.ok(!/\d+ days/.test(text.split('Waiting on the client')[1]?.split('What came back')[0] ?? ''), 'no day figure in the waits section');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('at 390px the panel does not overflow and stays readable', { skip }, async () => {
  const { page, errors, close } = await boot(390);
  try {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 0, 'no horizontal overflow, got ' + over);
    const fs = await page.$eval('#process .p-stages li', (e) => parseFloat(getComputedStyle(e).fontSize));
    assert.ok(fs >= 13, 'stage labels stay readable at 390px, got ' + fs + 'px');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
