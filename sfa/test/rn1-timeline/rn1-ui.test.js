// RN1 real-Chrome review of the Fee timeline tab (puppeteer-core, /usr/bin/google-chrome). SYNTHETIC only. Defect tests are node `todo` unless RN1_STRICT=1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readdirSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import * as H from './helpers.js';
const { newWs, addP, feeRows, file, STRICT, readZipIndep } = H;
const SHOT = process.env.RN1_SHOT || '/tmp/rn1';
const HOSTILE = '<img src=x onerror="window.__pwn=1"> <script>window.__pwn=2</script> [a](https://evil.example/x) ' + 'L'.repeat(300);
async function fixture() {
  const ws = newWs(); const c = ws.addClient('Hostile <b>Client</b> ' + 'N'.repeat(200));
  const P = (a, b) => ({ periodStart: a, periodEnd: b });
  const rows = (from, fee, seed) => [...feeRows({ sku: HOSTILE, from, fee, seed }), ...feeRows({ sku: 'NO-MKT', from, fee: fee + 1, seed: seed + 50, marketplace: '' }), ...feeRows({ sku: 'SYN-OK', from, fee, seed: seed + 9, desc: 'FBAWeightHandlingFee' })];
  await addP(ws, c, '2026-09', file(rows('2026-09-01', 3, 1), { id: 'A' }), P('2026-09-01', '2026-09-30'));
  await addP(ws, c, '2026-10', file(rows('2026-10-01', 5, 2), { id: 'B' }), P('2026-10-01', '2026-10-31'));
  await addP(ws, c, '2026-12', file(rows('2026-12-01', 7, 3), { id: 'C' }), P('2026-12-01', '2026-12-31')); // November missing
  const d = mkdtempSync(tmpdir() + '/rn1-'); const p = d + '/h.sfaws'; writeFileSync(p, (await ws.save()).bytes); return p;
}
async function openTimeline(page, p) {
  await (await page.$('#ws-open')).uploadFile(p); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#tab-timeline'); await page.click('#tab-timeline'); await page.waitForSelector('#tl-card');
}
for (const w of [768, 1280]) {
  test(`UI-RN1-${w} hostile names stay inert text, no extra network, no page error, no horizontal page overflow at ${w}px (screenshot ${SHOT}-${w}.png)`, { skip }, async () => {
    const p = await fixture();
    await withWorkspacePage(async ({ page, errors, hits }) => {
      await openTimeline(page, p); await page.waitForSelector('#tl-changes .tl-change');
      const r = await page.evaluate(() => ({ pwn: window.__pwn ?? null, injected: document.querySelectorAll('#tl-card img, #tl-card script, #tl-card a[href^="http"], #tl-card iframe').length, sw: document.documentElement.scrollWidth, iw: window.innerWidth, cardsOver: [...document.querySelectorAll('.tl-change, #tl-card')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.id), text: document.querySelector('#tl-card').innerText }));
      assert.equal(r.pwn, null); assert.equal(r.injected, 0); assert.deepEqual(errors, []);
      assert.ok(hits.every((h) => /^\/(web|src|gen)\/|^\/$|favicon/.test(h)), 'only local requests: ' + hits.filter((h) => !/^\/(web|src|gen)\//.test(h)));
      assert.ok(r.sw <= r.iw + 1, `page scrolls horizontally at ${w}px: scrollWidth ${r.sw} > ${r.iw}`); assert.deepEqual(r.cardsOver, [], 'card content wider than its box');
      assert.match(r.text, /November|2026-11|not follow each other/i, 'the missing month is named as a gap');
      await page.screenshot({ path: `${SHOT}-${w}.png`, fullPage: true });
    }, { width: w, height: 900 });
  });
}
const d = (name, fn) => test(name, { skip, todo: false }, fn);
test('UI-C13 (fixed in slice 1b) the tab says the saved workspace file holds SKU names, fee-line names, levels and file hashes with line numbers, and that they are not anonymous', { skip }, async () => {
  const p = await fixture();
  await withWorkspacePage(async ({ page }) => { await openTimeline(page, p); const t = await page.$eval('#tl-card', (e) => e.innerText);
    assert.match(t, /saved workspace file holds SKU names/i); assert.match(t, /file hashes with line numbers/i); assert.match(t, /not anonymous/i); assert.doesNotMatch(t, /\bno SKU|without SKU|anonymi[sz]ed\b/i); });
});
d('UI-D7 (low) the filter "(none)" marketplace option selects only series with no marketplace', async () => {
  const p = await fixture();
  await withWorkspacePage(async ({ page }) => { await openTimeline(page, p); await page.waitForSelector('#tl-series');
    const all = await page.$$eval('#tl-series tbody tr', (r) => r.length); const vals = await page.$$eval('#tl-f-marketplace option', (o) => o.map((x) => [x.value, x.textContent]));
    const none = vals.find((v) => /none/.test(v[1])); assert.ok(none, 'a (none) option exists');
    await page.select('#tl-f-marketplace', none[0]); await page.waitForFunction(() => true); await new Promise((r) => setTimeout(r, 300));
    const after = await page.$$eval('#tl-series tbody tr', (r) => r.length); assert.ok(after < all, `(none) shows ${after} of ${all} series`); });
});
d('UI-D12 (low) at 360px a 60-character SKU makes the SKU filter select wider than the screen, so the whole page scrolls sideways', async () => {
  const ws = newWs(); const c = ws.addClient('A'); const sku = 'LONG-SKU-' + 'L'.repeat(51);
  for (const [l, a, b, f, sd] of [['2026-09', '2026-09-01', '2026-09-30', 3, 1], ['2026-10', '2026-10-01', '2026-10-31', 5, 2]]) await addP(ws, c, l, file(feeRows({ sku, from: a, fee: f, seed: sd }), { id: l }), { periodStart: a, periodEnd: b });
  const p = mkdtempSync(tmpdir() + '/rn1-') + '/l.sfaws'; writeFileSync(p, (await ws.save()).bytes);
  await withWorkspacePage(async ({ page }) => { await openTimeline(page, p); await page.waitForSelector('#tl-changes .tl-change'); await page.screenshot({ path: SHOT + '-360.png', fullPage: true });
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth })); assert.ok(r.sw <= r.iw + 1, `scrollWidth ${r.sw} > ${r.iw}`); }, { width: 360, height: 800 });
});
d('UI-D13 (low, visible in the 1280px screenshot) with no filter chosen the Marketplace select shows "(none)" instead of "All" when a series has no marketplace (both options have value "")', async () => {
  const p = await fixture();
  await withWorkspacePage(async ({ page }) => { await openTimeline(page, p); const shown = await page.$eval('#tl-f-marketplace', (s) => s.selectedOptions[0].textContent); assert.equal(shown, 'All'); });
});
