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

// The page prints the export's next step and timing sentence, never its own. LIVE engine run, real bundle: every finding card is compared with the same finding in the
// downloaded report.md. A seller-entered window (31 days, as-of date) is set so the deadline path runs.
const norm = (t) => String(t).replace(/\\([\\`*_{}\[\]()#+.!|<>-])/g, '$1').replace(/\s+/g, ' ').trim();
const agree = (pageText, mdText) => norm(pageText) === norm(mdText);
test('next step and timing: the page agrees with report.md for every finding (live run, real bundle); a planted mismatch fails', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-ns-'); const dl = mkdtempSync(tmpdir() + '/sfa-nsdl-');
  try {
    const page = await browser.newPage(); await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.evaluate(() => { const set = (id, v) => { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('#w-days', '31'); set('#w-asof', '2026-10-20'); set('#w-src', 'Amazon notice'); });
    await page.click('#run'); await page.waitForSelector('#results-title', { timeout: 60000 });
    assert.ok(await page.$('#zipbtn'), 'the bundle must build for this test to mean anything');
    await page.click('#zipbtn'); await new Promise((r) => setTimeout(r, 1200));
    const entries = readZip(new Uint8Array(readFileSync(dl + '/sfa-evidence.zip')));
    const md = Buffer.from(entries.find((e) => e.name === 'report.md').bytes).toString('utf8');
    // Only the Findings section: the Fees-by-type section also has '### EUR' sub-headings, which are not findings (A3 added them; this test split on every '### ').
    const fi = md.indexOf('\n## Findings'); const findingsMd = md.slice(fi, md.indexOf('\n## ', fi + 5));
    assert.ok(fi >= 0, 'report.md has a Findings section');
    const sections = findingsMd.split(/^### /m).slice(1);
    const cards = await page.$$eval('article.finding', (a) => a.map((c) => ({ next: c.querySelector('.next')?.textContent.replace(/^Next step:\s*/, '') ?? null, timing: c.querySelector('.timing')?.textContent.replace(/^Timing:\s*/, '') ?? null })));
    assert.equal(cards.length, sections.length, 'one card per report.md finding');
    const line = (sec, k) => (new RegExp('^- ' + k + ': (.*)$', 'm').exec(sec) ?? [])[1] ?? null;
    cards.forEach((c, i) => { const mdNext = line(sections[i], 'Next step'), mdTiming = line(sections[i], 'Timing');
      assert.ok(mdNext && mdTiming, 'report.md has both lines for finding ' + (i + 1));
      assert.ok(agree(c.next, mdNext), `next step differs on finding ${i + 1}:\n page: ${c.next}\n md:   ${mdNext}`);
      assert.ok(agree(c.timing, mdTiming), `timing differs on finding ${i + 1}:\n page: ${c.timing}\n md:   ${mdTiming}`); });
    // the comparison bites: a changed sentence is not accepted
    assert.ok(!agree(cards[0].next, line(sections[0], 'Next step') + ' Ask Seller Support how this fee was calculated.'), 'a planted mismatch must fail');
    assert.ok(!agree(cards[0].timing, line(sections[0], 'Timing').replace(/\d{4}-\d{2}-\d{2}/, '2030-01-01') + ' (18 days left)'), 'a planted mismatch must fail');
  } finally { await browser.close(); server.close(); }
});
