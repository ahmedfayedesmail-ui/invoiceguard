// Round 2, item 6: on a phone the first useful number comes before the group tiles, and each tile says its meaning
// in one short line (the full sentence stays in the page for screen readers). Live, at 360px.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withPage, skip } from './page-helper.js';
test('first number first (live, 360px): the number is above the group tiles, each tile is one short line, and the full meaning is still in the page', { timeout: 120000, skip }, async () => {
  await withPage({ width: 360, height: 800 }, async (page) => {
    await page.click('#demo'); await page.waitForSelector('#results-title', { timeout: 90000 });
    const order = await page.$eval('#readout', (e) => [...e.querySelectorAll(':scope > *')].map((x) => x.id));
    assert.ok(order.includes('first-number'), 'there is a first-number line: ' + order.join(','));
    assert.ok(order.indexOf('first-number') < order.indexOf('group-tiles'), 'the number comes before the tiles: ' + order.join(','));
    const first = await page.$eval('#first-number', (e) => e.textContent.trim());
    assert.match(first, /\d/, 'the first line carries a number: ' + first);
    assert.doesNotMatch(first, /\b(clean|correct|fine|all good|no errors)\b/i, 'no verdict words: ' + first);
    const tiles = await page.$$eval('#group-tiles .tile', (ts) => ts.map((t) => ({ vis: t.querySelector('p:not(.vh)')?.textContent.trim() ?? '', all: t.textContent })));
    assert.ok(tiles.length >= 1, 'the demo has tiles');
    for (const t of tiles) assert.ok(t.vis.length > 0 && t.vis.length <= 60, 'a tile line is short: ' + t.vis);
    assert.ok(tiles.some((t) => /not proof|not a refund|decide|estimate|worth a look|problem/i.test(t.all)), 'the full meaning is still in the tile for a screen reader');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'no sideways scroll at 360px');
    await (await page.$('#readout')).screenshot({ path: '/downloads/first-number-360.png' });
  });
});
test('a file with no findings has no first-number line', { timeout: 120000, skip }, async () => {
  await withPage({ width: 360, height: 800 }, async (page, { add, run }) => {
    await add('clean.txt', (await import('node:fs')).readFileSync(new URL('./page-helper.js', import.meta.url)) && (await import('./page-helper.js')).CLEAN); await run();
    assert.equal(await page.$('#first-number'), null);
  });
});
test('two currencies at 360px: both amounts are in the line, it wraps, and nothing scrolls sideways', { timeout: 120000, skip }, async () => {
  await withPage({ width: 360, height: 800 }, async (page) => {
    await page.click('#demo'); await page.waitForSelector('#results-title', { timeout: 90000 });
    const text = await page.evaluate(async () => {
      const { firstNumberEl } = await import('./ui/claim.js');
      const cell = (minor) => ({ minor, count: 1, money: minor / 100 });
      const report = { partial: false, findings: [{ currency: 'GBP', claimState: 'claimable', filingState: 'held' }, { currency: 'EUR', claimState: 'claimable', filingState: 'ready' }] };
      const f = (o) => Object.fromEntries(Object.entries(o).map(([k, n]) => [k, { minor: n, count: n ? 1 : 0 }]));
      const totals = { byCurrency: { GBP: { claimable: cell(900), filing: f({ ready: 0, held: 900, noRoute: 0, pastWindow: 0 }) }, EUR: { claimable: cell(450), filing: f({ ready: 0, held: 0, noRoute: 450, pastWindow: 0 }) } } };
      const e = firstNumberEl(report, totals, 2); document.querySelector('#first-number').replaceWith(e); return e.textContent;
    });
    assert.match(text, /EUR 4\.50|4\.50 EUR|€4\.50/); assert.match(text, /GBP 9\.00|9\.00 GBP|£9\.00/); assert.match(text, /no claim route stated here; some in needs review, see below/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'no sideways scroll at 360px');
    await (await page.$('#first-number')).screenshot({ path: '/downloads/first-number-multicurrency-360.png' });
  });
});
