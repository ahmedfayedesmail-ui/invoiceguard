// Pick A real-Chrome test of web/verify/verify.html. SYNTHETIC files only. Validation level: Synthetic Technical (UI). Needs Chrome and puppeteer-core; SFA_SKIP_UI=1 skips on purpose.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { VERDICT_WORDS, validPacket, validDossier, tamper, rebuild, enc, selfConsistentHostile, claimDeflate } from './fixtures.js';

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

test('PU1 the empty page already states what the check does not prove, offers a file chooser and has no verdict words', { skip }, async () => {
  const { page, errors } = await open(); const t = await text(page);
  assert.match(t, /What this check does not prove/); assert.match(t, /Who made it/); assert.match(t, /Whoever can edit both can make the hashes agree/);
  assert.equal(await page.$('#result .status'), null); assert.ok(await page.$('label[for=file]'));
  assert.ok(!VERDICT_WORDS.test(t), t.match(VERDICT_WORDS)?.[0]); assert.deepEqual(errors, []); await shot(page, 'p-empty'); await page.close();
});
test('PU2 a valid review packet: hashes match, figures table and cover are shown read only, the not-proven list stays on screen', { skip }, async () => {
  const { page, errors } = await open(); await drop(page, put('packet.zip', await validPacket()));
  assert.equal(await state(page), 'match'); const t = await text(page);
  assert.match(t, /Hashes match the manifest/); assert.match(t, /Review packet/); assert.match(t, /What this check does not prove/);
  const rows = await page.$$eval('#fig-h ~ div table tbody tr', (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent)));
  assert.ok(rows.some((r) => r[0] === 'EUR' && r[1] === 'Calculated on the cited rows' && r[3] === '100.50'), JSON.stringify(rows)); assert.ok(rows.some((r) => r[0] === 'GBP'));
  assert.match(await page.$eval('#cov-h ~ pre', (n) => n.textContent), /not a claim file and it is not ready to send/);
  assert.equal(await page.$eval('#st-h', (n) => n === document.activeElement), true, 'focus moves to the result heading');
  assert.ok(!VERDICT_WORDS.test(t), t.match(VERDICT_WORDS)?.[0]); assert.ok(await noOverflow(page)); assert.deepEqual(errors, []);
  await shot(page, 'p-packet-match'); await page.close();
});
test('PU3 a valid fee dossier: hashes match and the dossier text is shown', { skip }, async () => {
  const { page, errors } = await open(); await drop(page, put('dossier.zip', await validDossier()));
  assert.equal(await state(page), 'match'); const t = await text(page); assert.match(t, /Fee dossier/); assert.match(await page.$eval('#cov-h ~ pre', (n) => n.textContent), /## Limitations/); assert.equal(await page.$('#fig-h'), null, 'a dossier has no counted figures table');
  assert.ok(!VERDICT_WORDS.test(t), t.match(VERDICT_WORDS)?.[0]); assert.deepEqual(errors, []); await shot(page, 'p-dossier-match'); await page.close();
});
test('PU4 one tampered byte: "do not match" with the file named, and nothing from the file is shown', { skip }, async () => {
  const z = await validPacket(); const { page, errors } = await open();
  await drop(page, put('t1.zip', tamper(z, '01-findings.csv'))); assert.equal(await state(page), 'mismatch');
  let t = await text(page); assert.match(t, /Hashes do not match the manifest/); assert.match(t, /01-findings\.csv/); assert.equal(await page.$('#cov-h'), null); assert.equal(await page.$('#fig-h'), null);
  await shot(page, 'p-tampered');
  await page.click('#again'); assert.equal(await page.$('#result .status'), null);
  await drop(page, put('t2.zip', tamper(z, '01-findings.csv', { fixCrc: true }))); assert.equal(await state(page), 'mismatch'); t = await text(page); assert.match(t, /differs from the manifest/);
  assert.ok(!VERDICT_WORDS.test(t), t.match(VERDICT_WORDS)?.[0]); assert.deepEqual(errors, []); await page.close();
});
test('PU5 hostile and non-ZIP files are refused on the page without an error: traversal name, compressed claim, text file, empty file, 27 MB file', { skip }, async () => {
  const z = await validPacket(); const { page, errors } = await open();
  const cases = [['trav.zip', rebuild(z, (es) => [...es, { name: '../evil.txt', bytes: enc('x') }]), /name/], ['comp.zip', claimDeflate(z), /compressed/], ['note.txt', enc('not a zip at all'), /zip/i], ['empty.zip', new Uint8Array(0), /empty/], ['big.zip', new Uint8Array(27e6), /larger than/]];
  for (const [name, bytes, re] of cases) {
    await drop(page, put(name, bytes)); assert.equal(await state(page), 'refused', name); const t = await text(page); assert.match(t, /File not read/); assert.match(t, re, name); assert.equal(await page.$('#cov-h'), null);
    assert.ok(!VERDICT_WORDS.test(t), name + ' ' + t.match(VERDICT_WORDS)?.[0]); if (name === 'trav.zip') await shot(page, 'p-refused');
    await page.click('#again');
  }
  assert.deepEqual(errors, []); await page.close();
});
test('PU6 hostile text inside a self-consistent packet is shown as text: no element is created from it and no script runs', { skip }, async () => {
  const bad = '<img src=x onerror="window.__pwn=1"><script>window.__pwn=1</script><a href="http://evil.test/x">click</a> javascript:alert(1)';
  const { page, errors } = await open(); await drop(page, put('hostile.zip', selfConsistentHostile(await validPacket(), bad)));
  assert.equal(await state(page), 'match', 'the check cannot tell it was edited together with its manifest; the page says so in the not-proven list');
  assert.equal(await page.evaluate(() => window.__pwn), undefined); assert.equal(await page.$('#result img, #result script, #result a:not(#cr-download), #result iframe'), null);
  assert.ok((await page.$eval('#cov-h ~ pre', (n) => n.textContent)).includes('<script>window.__pwn=1</script>')); assert.deepEqual(errors, []); await page.close();
});
test('PU7 drag and drop works like the chooser, and a file dropped outside the zone does not navigate away', { skip }, async () => {
  const { page, errors } = await open(); const b = [...await validPacket()];
  await page.evaluate((arr) => { const f = new File([new Uint8Array(arr)], 'p.zip'); const dt = new DataTransfer(); dt.items.add(f); document.getElementById('drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, b);
  await page.waitForSelector('#result .status'); assert.equal(await state(page), 'match');
  const nav = await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'x.zip')); const e = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; });
  assert.equal(nav, true); assert.deepEqual(errors, []); await page.close();
});
test('PU8 mobile width: no horizontal page scroll with a long file list and figures; keyboard reaches the chooser', { skip }, async () => {
  const { page, errors } = await open(390, 800); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.id), 'file');
  await drop(page, put('m.zip', await validPacket())); assert.ok(await noOverflow(page)); assert.deepEqual(errors, []); await shot(page, 'p-mobile-match'); await page.close();
});
test('PU9 no network: every request the page made went to the page origin (html, own scripts, src modules), none to another origin, and the CSP blocks connections', { skip }, async () => {
  const { page } = await open(); await drop(page, put('n.zip', await validPacket()));
  assert.deepEqual(foreign, []); assert.ok(hits.every((h) => /^\/(web\/verify\/|src\/)/.test(h) || h === '/favicon.ico'), hits.join());
  const before = hits.length; const r = await page.evaluate(async () => { try { await fetch('http://127.0.0.1:1/x'); return 'sent'; } catch { return 'blocked'; } }); assert.equal(r, 'blocked');
  const csp = await page.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content); assert.match(csp, /connect-src 'none'/); assert.match(csp, /default-src 'none'/);
  assert.equal(hits.length, before); await page.close();
});
