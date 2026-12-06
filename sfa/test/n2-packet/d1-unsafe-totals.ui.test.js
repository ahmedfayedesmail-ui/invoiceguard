// N2 / RN2 D1 (architect ruling: fail closed). Workspace period figures above the exact Number range are withheld, never rounded. SYNTHETIC data only.
// Representation of an unsafe bucket: { minor: null, count, unsafe: true }. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace } from '../b2-workspace/fixtures.js';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import { mkFinding, mkReport } from '../office/helpers.js';
import { normaliseBuckets } from '../../src/workspace/workspace.js';

const SRC = (t) => [{ source: 'settlement', text: `header,a,b\n${t}-r1,x,1\n${t}-r2,x,2\n${t}-r3,x,3` }];
let n = 0;
const f = (id, money, currency) => mkFinding({ id, sku: id, money, currency, refs: [{ file: 0, line: 2 }], refsTotal: 1 });
async function build() {
  const ws = newWs(); const ids = {};
  ids.big = ws.addClient('BigEur'); await ws.addPeriod(ids.big, { label: '2026-10', report: mkReport([0, 1, 2].map((i) => f('B' + i, 45035996273704.97, 'EUR'))), sources: SRC('u' + (n += 1)) });
  ids.max = ws.addClient('JpyMaxSafe'); await ws.addPeriod(ids.max, { label: '2026-10', report: mkReport([f('J', 9007199254740991, 'JPY')]), sources: SRC('u' + (n += 1)) });
  ids.over = ws.addClient('JpyTwoPow53'); await ws.addPeriod(ids.over, { label: '2026-10', report: mkReport([f('K', 9007199254740991, 'JPY'), f('K2', 1, 'JPY')]), sources: SRC('u' + (n += 1)) });
  ids.small = ws.addClient('JpySmall'); await ws.addPeriod(ids.small, { label: '2026-10', report: mkReport([f('S', 1234, 'JPY'), f('S2', 66, 'JPY')]), sources: SRC('u' + (n += 1)) });
  return { ws, ids };
}
test('D1 module: 2^53-1 is held exactly; a sum of exactly 2^53 and the 3 x 4503599627370497 sum are unavailable ({minor:null,count,unsafe:true}), never a rounded number', async () => {
  const { ws, ids } = await build(); const re = await openWorkspace((await ws.save()).bytes); const by = (id, cur) => re.list().find((r) => r.id === id).byCurrency[cur].claimable;
  assert.deepEqual(by(ids.max, 'JPY'), { minor: 9007199254740991, count: 1 }); assert.deepEqual(by(ids.over, 'JPY'), { minor: null, count: 2, unsafe: true });
  assert.deepEqual(by(ids.big, 'EUR'), { minor: null, count: 3, unsafe: true }); assert.deepEqual(by(ids.small, 'JPY'), { minor: 1300, count: 1 + 1 });
  assert.deepEqual((await re.periods(ids.big))[0].byCurrency.EUR.claimable, { minor: null, count: 3, unsafe: true });
});
test('D1 legacy read: a bucket saved earlier as a rounded Number above 2^53 is withheld on read; safe and already-unsafe buckets are unchanged', () => {
  const n = normaliseBuckets({ EUR: { claimable: { minor: 2 ** 53, count: 2 }, needsReview: { minor: 5, count: 1 }, estimate: { minor: null, count: 1, unsafe: true } } });
  assert.deepEqual(n.EUR, { claimable: { minor: null, count: 2, unsafe: true }, needsReview: { minor: 5, count: 1 }, estimate: { minor: null, count: 1, unsafe: true } });
  assert.equal(normaliseBuckets({ EUR: { claimable: { minor: Number.MAX_SAFE_INTEGER, count: 1 } } }).EUR.claimable.minor, Number.MAX_SAFE_INTEGER);
});
test('D1 read path (parent 11:20 PM): a stored null reads back unavailable whether or not the flag is beside it, never as a zero; a bucket with no amount key is still a real zero', () => {
  // The flag is written with every null, but an older or foreign file may carry the null without it. Both read back the same way, so the
  // product can never show a stored null as 0.00. The bite proof is a revert of the read path: the second assertion fails against `?? 0`.
  assert.deepEqual(normaliseBuckets({ EUR: { claimable: { minor: null, count: 2, unsafe: true } } }).EUR.claimable, { minor: null, count: 2, unsafe: true });
  assert.deepEqual(normaliseBuckets({ EUR: { claimable: { minor: null, count: 2 } } }).EUR.claimable, { minor: null, count: 2, unsafe: true });
  assert.deepEqual(normaliseBuckets({ EUR: { claimable: {} } }).EUR.claimable, { minor: 0, count: 0 });
  assert.deepEqual(normaliseBuckets({ EUR: { claimable: { minor: 0, count: 0 } } }).EUR.claimable, { minor: 0, count: 0 });
});
test('D1 real Chrome: the client table shows the unavailable wording for the unsafe cells, a normal figure for safe ones, sorts unsafe last and never shows a rounded number or 0', { skip }, async () => {
  const { ws } = await build(); const bytes = Buffer.from((await ws.save()).bytes);
  await withWorkspacePage(async ({ page, write, errors }) => {
    await (await page.$('#ws-open')).uploadFile(write('d1.sfaws', bytes)); await page.waitForSelector('tr[data-client]');
    const rows = async (cur) => { await page.select('#cur', cur); return page.$$eval('tr[data-client]', (trs) => trs.map((t) => [...t.querySelectorAll('td')].map((c) => c.textContent))); };
    const jpy = await rows('JPY'); const byName = (rs, n) => rs.find((r) => r[0] === n);
    assert.match(byName(jpy, 'JpyMaxSafe')[3], /9[,.]?007[,.]?199[,.]?254[,.]?740[,.]?991/); assert.equal(byName(jpy, 'JpyTwoPow53')[3], 'Total unavailable: exceeds exact numeric range');
    assert.match(byName(jpy, 'JpySmall')[3], /1[,.]?300/); const names = jpy.map((r) => r[0]); assert.ok(names.indexOf('JpyTwoPow53') > names.indexOf('JpySmall'), 'unavailable sorts after a real figure: ' + names);
    if (process.env.N2_SHOT_DIR) { await page.select('#cur', 'JPY'); await page.screenshot({ path: process.env.N2_SHOT_DIR + '/n2-d1-unavailable-jpy.png', fullPage: true }); }
    // layout: no header or button label is broken mid-word, at 1016 px and at 390 px (the table scrolls inside its own box)
    for (const w of [1016, 390]) {
      await page.setViewport({ width: w, height: 900 });
      const bad = await page.$$eval('.tbl', (boxes) => boxes.flatMap((b) => [...b.querySelectorAll('th, td button, td:first-child b')].filter((c) => c.scrollWidth > c.clientWidth + 1 || c.getClientRects().length && c.getBoundingClientRect().height > 2.6 * parseFloat(getComputedStyle(c).lineHeight || '20')).map((c) => c.textContent)));
      assert.deepEqual(bad, [], 'crushed cells at ' + w + 'px');
      const openBtn = await page.$$eval('tr[data-client] button', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.right), Math.round(r.left), innerWidth, Math.round(b.scrollWidth - b.clientWidth)]; }));
      for (const [right, left, iw, clip] of openBtn) { assert.ok(right <= iw && left >= 0 && clip <= 1, `Open button (the primary action) not fully visible without scrolling at ${w}px: right ${right} of ${iw}`); }
      const pageScroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(pageScroll <= 1, 'the page itself scrolls sideways at ' + w);
      if (process.env.N2_SHOT_DIR) await page.screenshot({ path: process.env.N2_SHOT_DIR + `/n2-d1-table-${w}.png`, fullPage: true });
    }
    if (process.env.N2_SHOT_DIR) {
      const clickText = async (sel, t) => { const hs = await page.$$(sel); for (const h of hs) if ((await h.evaluate((e) => e.textContent.trim())) === t) { await h.click(); return true; } return false; };
      await page.select('#cur', 'JPY'); await page.click('tr[data-client] button'); await page.waitForSelector('#client-body, .card');
      for (const w of [1016, 390]) { await page.setViewport({ width: w, height: 900 });
        await clickText('button', 'Periods'); await page.screenshot({ path: process.env.N2_SHOT_DIR + `/n2-periods-${w}.png`, fullPage: true });
        await clickText('button', 'Queue'); await page.waitForSelector('#queue-table tbody button');
        const qb = await page.$$eval('#queue-table tbody button', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), innerWidth]; })); assert.ok(qb.length > 0 && qb.every(([l, r, iw]) => l >= 0 && r <= iw), `queue Open button not fully visible without scrolling at ${w}px: ${JSON.stringify(qb[0])}`);
        await page.screenshot({ path: process.env.N2_SHOT_DIR + `/n2-queue-${w}.png`, fullPage: true }); await clickText('button', 'Clients'); await page.waitForSelector('tr[data-client]'); if (w === 1016) await page.click('tr[data-client] button'); }
    }
    await page.setViewport({ width: 1016, height: 900 });
    const eur = await rows('EUR'); assert.equal(byName(eur, 'BigEur')[3], 'Total unavailable: exceeds exact numeric range');
    const all = JSON.stringify([...jpy, ...eur]); assert.ok(!/9007199254740992|9[,.]007[,.]199[,.]254[,.]740[,.]992|135107988821114/.test(all), 'a rounded figure is visible');
    assert.deepEqual(errors, []);
  });
});
