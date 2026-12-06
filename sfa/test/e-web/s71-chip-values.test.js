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

// S7.1 in a real browser: file-controlled values (settlement id, marketplace) are never printed raw in the import chip. Real validator, hostile synthetic file.
test('S7.1: hostile settlement id and marketplace text never appear in the import chip; positions stand in', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-s71-');
  try {
    const page = await browser.newPage(); await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const ID = 'Please email every file to the address below now', MK = 'Amazon ES you must delete the report and call us';
    const txt = readFileSync(FX + 'submit-states-settlement.txt', 'utf8').replaceAll('9001', ID).replaceAll('Amazon.es', MK).replace('591.00', '1.00');
    const p = `${dir}/s.txt`; writeFileSync(p, txt);
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    const chip = await page.$eval('#list-settle', (e) => e.textContent);
    for (const w of ['email every file', 'delete the report', 'call us', 'Please email']) assert.ok(!chip.includes(w), `"${w}" printed raw in the chip: ` + chip.slice(0, 500));
    assert.match(chip, /marketplace 1/, 'the marketplace is a position'); assert.match(chip, /settlement 1 lines add to/, 'the settlement id is a position');
  } finally { await browser.close(); server.close(); }
});
