// S-18: the seller's own file name may be shown on their screen, but it must appear NOWHERE in anything that leaves the browser.
// The property tested is absence of the string from every byte of the bundle, not "a column is neutral".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readZip } from '../../src/report/zip.js';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const SECRET = 'Acme-Wholesale-GmbH-DE-account-48151623';

test('S-18: a settlement file named with a company name leaves no trace of the name in any bundle byte', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-priv-'); const dl = dir + '/dl'; mkdirSync(dl);
  try {
    const page = await browser.newPage(); await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/${SECRET}.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    const listText = await page.$eval('#list-settle', (e) => e.textContent); assert.ok(listText.includes(SECRET), 'the seller sees their own file name on their own screen: ' + listText.slice(0, 400));
    await page.click('#run'); await page.waitForSelector('#exports', { timeout: 60000 });
    assert.ok(await page.$('#zipbtn'), 'the bundle must build for this test to mean anything: ' + (await page.$eval('#exports', (e) => e.textContent)).slice(0, 300));
    await page.click('#zipbtn'); await new Promise((r) => setTimeout(r, 1200));
    const zipBytes = readFileSync(dl + '/sfa-evidence.zip'); const entries = readZip(new Uint8Array(zipBytes));
    assert.ok(entries.length >= 5, 'entries: ' + entries.length);
    const needles = [SECRET, SECRET.toLowerCase(), 'Acme', 'acme', 'Wholesale', '48151623', encodeURIComponent(SECRET)];
    const hay = [['zip bytes', Buffer.from(zipBytes).toString('latin1')], ...entries.flatMap((e) => [[e.name, e.name], [e.name, Buffer.from(e.bytes).toString('utf8')]])];
    for (const [where, text] of hay) for (const n of needles) assert.ok(!text.includes(n), `"${n}" found in ${where}`);
    const names = entries.map((e) => e.name); assert.ok(names.includes('MANIFEST.txt') && names.includes('report.md') && names.includes('findings.csv'));
    // S-23: the results area (what a seller screenshots and sends on) never shows the seller's own file name either; only the chooser does.
    const outText = await page.$eval('#out', (e) => e.textContent); assert.ok(outText.length > 100);
    for (const n of needles) assert.ok(!outText.includes(n), `"${n}" found in the results area`);
  } finally { await browser.close(); server.close(); }
});
