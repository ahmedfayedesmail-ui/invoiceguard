// Client-Ready Report, real Chrome. SYNTHETIC files only. Validation level: Synthetic Technical (UI). Needs Chrome and puppeteer-core; SFA_SKIP_UI=1 skips on purpose.
// Pain records answered (owner's brief names): R1#4, R2#4, R2#8, R3#5, R4#4. Each UI claim here is measured at 390px and 1280px.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { validPacket, VERDICT_WORDS } from '../p-verify/fixtures.js';
import { inspectEvidenceFile } from '../../web/verify/verify-core.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
const SHOT = process.env.CR_SHOT_DIR; if (SHOT) mkdirSync(SHOT, { recursive: true });
const MIME = { html: 'text/html', js: 'text/javascript' };
const dir = mkdtempSync(tmpdir() + '/sfa-cr-');
let server, browser, port, zipPath, reportPath; const foreign = [];
before(async () => {
  if (skip) return;
  const zip = await validPacket(); zipPath = `${dir}/packet.zip`; writeFileSync(zipPath, zip);
  const r = await inspectEvidenceFile(zip); reportPath = `${dir}/client-report.html`; writeFileSync(reportPath, r.clientReport.bytes);
  const puppeteer = (await import('puppeteer-core')).default;
  server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p.slice(1); if (!/^(web|src)\//.test(f) || f.includes('..')) { res.writeHead(404); res.end(); return; } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r2) => server.listen(0, r2)); port = server.address().port;
  browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.close(); });
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function openFile(url, width) {
  const page = await browser.newPage(); await page.setViewport({ width, height: 900 }); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (rq) => { const u = rq.url(); if (!u.startsWith(`http://127.0.0.1:${port}/`) && !u.startsWith('data:') && !u.startsWith('file:') && !u.startsWith('blob:')) foreign.push(u); });
  await page.goto(url, { waitUntil: 'networkidle0' }); return { page, errors };
}
for (const w of [390, 1280]) {
  test(`CU1 @${w}: choosing the ZIP shows the client report summary on screen, with one more click to download it`, { skip }, async () => {
    const { page, errors } = await openFile(`http://127.0.0.1:${port}/web/verify/verify.html`, w);
    await (await page.$('#file')).uploadFile(zipPath); await page.waitForSelector('#result .status.match'); // action 1: choose the file
    const t = await page.$eval('#cr-text', (n) => n.textContent); assert.match(t, /What happened/); assert.match(t, /100\.50 EUR/);
    assert.ok(await page.$eval('#cr-download', (a) => a.href.startsWith('blob:') && a.download === 'client-report.html'));
    const top = await page.$eval('#cr-h', (n) => n.getBoundingClientRect().top); assert.ok(top < 900 * 1.8, 'the report card is near the top, not buried: ' + top);
    const own = await page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('pre').forEach((n) => n.remove()); document.body.append(c); c.style.cssText = 'position:absolute;left:-9999px'; const x = c.innerText; c.remove(); return x; });
    assert.ok(!VERDICT_WORDS.test(own), own.match(VERDICT_WORDS)?.[0]); assert.ok(await noOverflow(page)); assert.deepEqual(errors, []);
    if (SHOT) await page.screenshot({ path: `${SHOT}/after-verify-${w}.png`, fullPage: true }); await page.close();
  });
  test(`CU2 @${w}: the report page itself renders with no horizontal overflow, no script, no request, and states estimates in its header`, { skip }, async () => {
    const { page, errors } = await openFile('file://' + reportPath, w);
    assert.ok(await noOverflow(page), 'no horizontal overflow'); assert.equal(await page.$$eval('script', (n) => n.length), 0);
    assert.match(await page.$eval('header', (n) => n.innerText), /Estimates are listed separately/);
    const rows = await page.$$eval('tr[data-lane]', (rs) => rs.map((r) => r.dataset.lane)); assert.deepEqual(rows.sort(), ['EUR|claimable', 'EUR|estimate_only', 'EUR|needs_review', 'GBP|claimable']);
    const aw = await page.$eval('td[data-h=Amount]', (n) => n.getBoundingClientRect().width); assert.ok(aw > (w < 560 ? 250 : 80), 'the amount cell is readable at ' + w + 'px: ' + aw);
    assert.deepEqual(errors, []); if (SHOT) await page.screenshot({ path: `${SHOT}/report-${w}.png`, fullPage: true }); await page.close();
  });
}
for (const w of [390, 1280]) {
  // UX1 D1 + D3 (pixel review). Pain records as above.
  test(`UX1 @${w}: figures table uses the report's plain labels, and the embedded summary reflows like the report (no pipe table, no sideways scroll)`, { skip }, async () => {
    const { page, errors } = await openFile(`http://127.0.0.1:${port}/web/verify/verify.html`, w);
    await (await page.$('#file')).uploadFile(zipPath); await page.waitForSelector('#result .status.match');
    const fig = await page.$eval('#fig-h', (n) => n.parentElement.innerText);
    assert.match(fig, /Calculated on the cited rows/); assert.match(fig, /Estimate \(not counted\)/); assert.match(fig, /Needs a person to decide/);
    assert.doesNotMatch(fig, /claimable|estimate_only|needs_review/i, 'no raw state tokens shown to the reader');
    const sm = await page.$eval('#cr-text', (n) => ({ tag: n.tagName, text: n.innerText, over: n.scrollWidth - n.clientWidth }));
    assert.notEqual(sm.tag, 'PRE'); assert.doesNotMatch(sm.text, / \| /); assert.ok(sm.over <= 1, 'summary does not scroll sideways: ' + sm.over);
    assert.match(sm.text, /100\.50 EUR/); assert.match(sm.text, /Calculated on the cited rows/);
    if (w < 560) { const cw = await page.$eval('#cr-text [data-h=Amount]', (n) => n.getBoundingClientRect().width); assert.ok(cw > 250, 'amount cell readable: ' + cw); }
    assert.ok(await noOverflow(page)); assert.deepEqual(errors, []); if (SHOT) await page.screenshot({ path: `${SHOT}/ux1-verify-${w}.png`, fullPage: true }); await page.close();
  });
}
test('CU3: no request left the machine from any page here', { skip }, () => { assert.deepEqual(foreign, []); });
