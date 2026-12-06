// QA: a finding with a loaded checklist read "... 1 to do, undefined already covered." The checklist sentence printed a count the
// report layer never builds. No page with findings may show "undefined", "NaN" or "[object" anywhere, on any run state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const BAD = /undefined|\bNaN\b|\[object/;

test('no page with findings prints undefined, NaN or [object, across held, ready and demo runs', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-undef-');
  try {
    const page = await browser.newPage();
    const states = new Set(); let checklists = 0;
    const read = async (label) => {
      await page.waitForSelector('#results-title', { timeout: 60000 });
      const n = await page.$$eval('article.finding', (a) => a.length); assert.ok(n >= 1, label + ': vacuous, no finding on the page');
      for (const d of await page.$$('#out details:not([open])')) await d.evaluate((e) => e.setAttribute('open', ''));
      const text = await page.$eval('#out', (e) => e.innerText);
      const hit = BAD.exec(text); assert.ok(!hit, `${label}: the page prints "${hit?.[0]}" near: ${text.slice(Math.max(0, hit?.index - 80), (hit?.index ?? 0) + 80)}`);
      for (const s of await page.$$eval('article.finding [data-filing]', (a) => a.map((x) => x.getAttribute('data-filing')))) states.add(s);
      checklists += await page.$$eval('.checklist h4', (a) => a.filter((h) => /still need/.test(h.textContent)).length);
    };
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
    await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.click('#run'); await read('submit-states file');
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    await page.click('#demo'); await read('demo data');
    // The checklist is built only for a finding whose store has a researched route. Drive the real renderer in the page with findings of each
    // run state (ready, held, needs review) for a US and an FR store, and read the text the seller would see.
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const texts = await page.evaluate(async () => {
      const { checklistEl } = await import('/web/ui/claim.js'); const { SourceBook } = await import('/src/report/index.js');
      const base = { id: 't1', title: 'Fulfilment fee step on SYN-SKU-002', formula: 'x', doesNotProve: 'This does not prove Amazon owes you money.', money: 11, currency: 'EUR', claimable: true, confidence: 'high', refs: [], refsTotal: 0, assumptions: ['a'] };
      const mk = (over) => ({ ...base, ...over });
      const cases = [['US D3 ready', mk({ marketplace: 'Amazon.com', rule: 'D3' })], ['US D1 held', mk({ marketplace: 'Amazon.com', rule: 'D1', reasons: [{ code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] })],
        ['US D1 needs review', mk({ marketplace: 'Amazon.com', rule: 'D1', claimable: false, claimState: 'needs_review' })], ['FR D1', mk({ marketplace: 'FR', rule: 'D1' })], ['US D4', mk({ marketplace: 'Amazon.com', rule: 'D4' })]];
      return cases.map(([label, f]) => { let node = null, err = null; try { node = checklistEl(f, 1, new SourceBook([])); } catch (e) { err = String(e); } return { label, err, text: node ? node.textContent : null }; });
    });
    for (const t of texts) { assert.equal(t.err, null, t.label + ': ' + t.err); if (t.text) { checklists += /still need/.test(t.text) ? 1 : 0; const hit = BAD.exec(t.text); assert.ok(!hit, `${t.label}: the checklist prints "${hit?.[0]}": ${t.text.slice(0, 300)}`); } }
    for (const t of texts) { const m = /what you still need(.)/i.exec(t.text ?? ''); if (m) assert.match(m[1], /[\p{L}\p{N}]/u, `${t.label}: the checklist summary line starts with "${m[1]}", not a word: ${t.text.slice(0, 160)}`); }
    assert.ok(checklists >= 2, 'vacuous: fewer than two loaded checklists were rendered: ' + JSON.stringify(texts.map((t) => [t.label, (t.text ?? '').slice(0, 40)])));
  } finally { await browser.close(); server.close(); }
});
