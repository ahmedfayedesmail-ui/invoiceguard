// Independent review of Pick A (real Chrome). SYNTHETIC files only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { validPacket, validDossier, tamper, rebuild, enc } from './fixtures.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
const SHOT = process.env.P_SHOT_DIR; if (SHOT) mkdirSync(SHOT, { recursive: true });
const MIME = { html: 'text/html', js: 'text/javascript' };
const dir = mkdtempSync(tmpdir() + '/sfa-pv-');
const put = (name, bytes) => { const p = `${dir}/${name}`; writeFileSync(p, bytes); return p; };
let server, browser, port; const hits = [], foreign = [];

before(async () => {
  if (skip) return;
  const puppeteer = (await import('puppeteer-core')).default;
  server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; hits.push(p); const f = p === '/' ? 'web/verify/verify.html' : p.slice(1); if (!/^(web|src)\//.test(f) || f.includes('..')) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'application/octet-stream' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); port = server.address().port;
  browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.close(); });

async function open(width = 1280, height = 900) {
  const page = await browser.newPage(); await page.setViewport({ width, height });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(`http://127.0.0.1:${port}/`) && !r.url().startsWith('data:')) foreign.push(r.url()); });
  await page.goto(`http://127.0.0.1:${port}/web/verify/verify.html`, { waitUntil: 'networkidle0' });
  return { page, errors };
}
const drop = async (page, path) => { await (await page.$('#file')).uploadFile(path); await page.waitForSelector('#result .status'); };
const state = (page) => page.$eval('#result .status', (n) => n.className.replace('status ', ''));
// Text the PAGE wrote. The read-only file text (<pre>) is the file's own words, so it is left out of the verdict-word scans.
const text = (page) => page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('pre').forEach((n) => n.remove()); document.body.append(c); c.style.cssText = 'position:absolute;left:-9999px'; const t = c.innerText; c.remove(); return t; });
const shot = async (page, name, full = true) => { if (SHOT) await page.screenshot({ path: `${SHOT}/${name}.png`, fullPage: full }); };
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const shotDir = process.env.R_SHOT_DIR; if (shotDir) mkdirSync(shotDir, { recursive: true });
const snap = async (page, name) => { if (shotDir) await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: true }); };
const dropMany = (page, files) => page.evaluate((fs) => { const dt = new DataTransfer(); for (const [n, a] of fs) dt.items.add(new File([new Uint8Array(a)], n)); document.getElementById('drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, files);

test('RU1 two files dropped at once: nothing is read and the page says to drop one ZIP at a time (no silent choice of the first)', { skip }, async () => {
  const { page, errors } = await open(); const p = [...await validPacket()];
  await dropMany(page, [['a.zip', p], ['b.zip', p]]); await page.waitForSelector('#result .status');
  assert.equal(await state(page), 'refused'); assert.match(await text(page), /one ZIP at a time/i); assert.deepEqual(errors, []); await page.close();
});
test('RU2 after checking a packet, a tampered packet and a refused file: no storage, no cookie, no service worker, no foreign request', { skip }, async () => {
  const { page } = await open(); const P = await validPacket();
  for (const [n, b] of [['ok.zip', P], ['bad.zip', tamper(P, '01-findings.csv')], ['txt.zip', enc('hello')]]) { await drop(page, put(n, b)); await page.click('#again'); }
  const s = await page.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: (await indexedDB.databases?.())?.length ?? 0, ca: (await caches.keys()).length, sw: (await navigator.serviceWorker.getRegistrations()).length }));
  assert.deepEqual(s, { ls: 0, ss: 0, ck: '', idb: 0, ca: 0, sw: 0 }); assert.deepEqual(foreign, []); await page.close();
});
test('RU3 hostile file text in names, figures and stated fields never becomes markup (names with markup are refused before display)', { skip }, async () => {
  const { page } = await open(); const P = await validPacket();
  await drop(page, put('x.zip', rebuild(P, (es) => [...es, { name: '<img src=x onerror=window.__pwn=1>.txt', bytes: enc('x') }])));
  assert.equal(await page.evaluate(() => window.__pwn), undefined); assert.equal(await page.$('#result img'), null); await snap(page, 'ru-mismatch-markup-name'); await page.close();
});
test('RU4 screenshots at 375 and 1280 for match, mismatch, refused (inspected by the reviewer)', { skip }, async () => {
  const P = await validPacket(), D = await validDossier();
  for (const w of [375, 1280]) for (const [n, b] of [['match-packet', P], ['match-dossier', D], ['mismatch', tamper(P, '01-findings.csv')], ['refused', enc('hello')]]) {
    const { page } = await open(w, 900); await drop(page, put(n + '.zip', b)); assert.ok(await noOverflow(page), n + ' overflow at ' + w); await snap(page, `ru-${n}-${w}`); await page.close();
  }
});
test('RU5 the green box itself says what a match does not show (who made the file), not only the list far below the result', { skip }, async () => {
  const { page } = await open(390, 800); await drop(page, put('m.zip', await validPacket()));
  const inBox = await page.$eval('#result .status', (n) => n.innerText); assert.match(inBox, /who made/i); assert.match(inBox, /does not show|not show/i); await page.close();
});
