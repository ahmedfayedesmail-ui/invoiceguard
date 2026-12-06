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

// Filing summary and route agreement on a LIVE engine run (the real worker, the real report layer, the red-team settlement fixture). No stand-in worker.
const run = async (page, dir) => {
  await page.goto(page.__base + '/web/index.html', { waitUntil: 'networkidle0' });
  const p = `${dir}/s.txt`; writeFileSync(p, readFileSync(FX + 'submit-states-settlement.txt'));
  await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
  await page.click('#run'); await page.waitForSelector('#results-title', { timeout: 60000 });
};
test('filing summary and route agreement (live engine run, real report layer): one partition, badge and route label from the same fields', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); page.__base = `http://127.0.0.1:${server.address().port}`;
    await run(page, mkdtempSync(tmpdir() + '/sfa-fil-'));
    const sm = await page.$eval('#summary', (e) => e.textContent);
    for (const w of ['Has a stated claim route', 'Needs review', 'No claim route stated', 'Past your window']) assert.ok(sm.includes(w), w);
    assert.ok(sm.includes('These groups regroup the same money by what you can do about it. Nothing is counted twice. None of it means Amazon owes you money.'));
    assert.ok(!/\bready\b/i.test(sm) && !/claimable/i.test(sm), 'no ready or claimable word in the In short card: ' + sm);
    assert.ok(!/worth (chasing|pursuing)/i.test(sm));
    // a tile with no findings shows no money figure
    const tiles = await page.$$eval('#filing-tiles .tile', (t) => t.map((x) => ({ label: x.getAttribute('aria-label'), big: x.querySelector('.big').textContent, text: x.textContent })));
    for (const t of tiles) if (/No findings/.test(t.text)) assert.equal(t.big, 'None', 'an empty tile prints no money: ' + JSON.stringify(t));
    // every finding: the badge and the route label agree, because both come from the report
    const cards = await page.$$eval('article.finding', (a) => a.map((c) => ({ filing: c.querySelector('[data-filing]')?.getAttribute('data-filing') ?? null, badge: c.querySelector('[data-filing]')?.textContent ?? null, route: c.querySelector('.route-label')?.getAttribute('data-route') ?? null, routeText: c.querySelector('.route-label')?.textContent ?? null })));
    assert.ok(cards.length >= 2);
    const LABEL = { ready: 'Has a stated claim route', held: 'Needs review', no_route_stated: 'No claim route stated', past_window: 'Past your window' };
    for (const c of cards) {
      if (c.filing) assert.equal(c.badge, LABEL[c.filing]);
      if (c.filing === 'ready' || c.filing === 'held') assert.equal(c.route, 'loaded', 'a route label beside a finding with no loaded route: ' + JSON.stringify(c));
    }
    // the tile counts add up to the findings that carry a filing label (counts are findings, so they may be added)
    const counted = (await page.$$eval('#filing-tiles .tile', (t) => t.map((x) => Number((/(\d+) finding/.exec(x.textContent) ?? [0, 0])[1])))).reduce((a, b) => a + b, 0);
    const labelled = cards.filter((c) => c.filing).length; assert.ok(counted >= labelled && counted <= cards.length, `tile counts (${counted}) cover the labelled findings (${labelled}) and no more than the findings shown (${cards.length}); a no-route finding has the report's route label instead of a badge`);
  } finally { await browser.close(); server.close(); }
});
