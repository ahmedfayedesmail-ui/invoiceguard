// RN1 round 2, real Chrome: excerpt opt-in, blank-marketplace label, layout at 360/390/1016/1280. SYNTHETIC only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readdirSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import * as H from './helpers.js';
const { newWs, feeRows, file, readZipIndep } = H;
const SHOT = process.env.RN1_SHOT || '/tmp/rn1c';
async function fixture() {
  const ws = newWs(); const c = ws.addClient('Acme Gestoria'); const LONG = 'LONG-SKU-' + 'L'.repeat(51); const ids = [];
  const mk = async (l, a, b, f, s) => { const rows = [...feeRows({ sku: LONG, from: a, fee: f, seed: s }), ...feeRows({ sku: 'NO-MKT', from: a, fee: f + 1, seed: s + 50, marketplace: '' }), ...feeRows({ sku: 'RN1-A', from: a, fee: f, seed: s + 9, desc: 'FBAWeightHandlingFee' })]; ids.push(...rows.map((r) => r.orderId));
    const rep = { ok: true, reliable: true, findings: [{ rule: 'r', refs: [3, 4, 5].map((line) => ({ source: 'settlement', file: 0, line })), currency: 'EUR', sku: LONG, feeLine: 'F', money: 1 }] };
    await ws.addPeriod(c, { label: l, report: rep, sources: [{ source: 'settlement', text: file(rows, { id: l }) }], periodStart: a, periodEnd: b }); };
  await mk('2026-09', '2026-09-01', '2026-09-30', 3, 1); await mk('2026-10', '2026-10-01', '2026-10-31', 5, 2); await mk('2026-11', '2026-11-01', '2026-11-30', 7, 3);
  const p = mkdtempSync(tmpdir() + '/rn1c-') + '/h.sfaws'; writeFileSync(p, (await ws.save()).bytes); return { p, ids };
}
async function openTimeline(page, p) { await (await page.$('#ws-open')).uploadFile(p); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#tab-timeline'); await page.click('#tab-timeline'); await page.waitForSelector('#tl-changes .tl-change'); }
const zipOf = async (dl, n) => { let f; for (let i = 0; i < 100 && !f; i++) { f = readdirSync(dl).filter((x) => x.endsWith('.zip') && !x.includes('crdownload')).sort()[n]; if (!f) await new Promise((r) => setTimeout(r, 100)); } assert.ok(f, 'zip ' + n); return readZipIndep(new Uint8Array(readFileSync(`${dl}/${f}`))); };
test('UI-R2-1 excerpt toggle is OFF by default; UI shows no row text and the ZIP has no order id; switching it ON shows labelled line text and the ZIP carries it labelled', { skip }, async () => {
  const { p, ids } = await fixture();
  await withWorkspacePage(async ({ page, errors, dl }) => {
    await openTimeline(page, p); assert.equal(await page.$eval('#tl-excerpts', (e) => e.checked), false);
    await page.$eval('.tl-change details', (d) => { d.open = true; }); let t = await page.$eval('#tl-changes', (e) => e.innerText); assert.ok(!ids.some((i) => t.includes(i)), 'order id visible while OFF'); assert.doesNotMatch(t, /\bOI\d|\bSH\d/);
    const lab = await page.$eval('label[for="tl-excerpts"], #tl-card label:has(#tl-excerpts)', (e) => e.innerText).catch(() => ''); assert.match(lab, /order|client data|source/i, 'toggle is labelled: ' + lab);
    await page.click('#tl-download'); const off = await zipOf(dl, 0); for (const e of off) assert.ok(!ids.some((i) => e.text.includes(i) || e.text.includes(i.replace(/-/g, '\\-'))), 'order id in OFF zip ' + e.name);
    await page.click('#tl-excerpts'); await page.waitForSelector('#tl-excerpts'); await page.$$eval('.tl-change details', (ds) => ds.forEach((d) => { d.open = true; })); t = await page.$eval('#tl-changes', (e) => e.innerText);
    assert.match(t, /verbatim source excerpt/i); assert.ok(ids.some((i) => t.includes(i)), 'excerpt shown when ON');
    await page.click('#tl-download'); await new Promise((r) => setTimeout(r, 600)); const on = await zipOf(dl, 1); assert.match(on.find((e) => e.name === 'fee-timeline.md').text, /verbatim source excerpt/); assert.equal(JSON.parse(on.find((e) => e.name === 'fee-timeline.json').text).excerptsIncluded, true);
    assert.deepEqual(errors, []);
  });
});
test('UI-R2-2 blank marketplace is labelled in the filter, All is selected by default, and choosing it isolates that series', { skip }, async () => {
  const { p } = await fixture();
  await withWorkspacePage(async ({ page }) => {
    await openTimeline(page, p); assert.equal(await page.$eval('#tl-f-marketplace', (s) => s.selectedOptions[0].textContent), 'All');
    const opts = await page.$$eval('#tl-f-marketplace option', (o) => o.map((x) => [x.value, x.textContent])); const blank = opts.find((o) => /blank/i.test(o[1])); assert.ok(blank, 'a labelled blank option: ' + JSON.stringify(opts));
    await page.select('#tl-f-marketplace', blank[0]); await new Promise((r) => setTimeout(r, 400)); const rows = await page.$$eval('#tl-series tbody tr', (r) => r.map((x) => x.innerText)); assert.ok(rows.length === 1 && /NO-MKT/.test(rows[0]), JSON.stringify(rows));
    assert.equal(await page.$eval('#tl-f-marketplace', (s) => s.selectedOptions[0].textContent), blank[1]);
  });
});
for (const w of [360, 390, 1016, 1280]) {
  test(`UI-R2-W${w} layout at ${w}px: page does not scroll sideways, filters and cards fit, periods table readable (screenshot ${SHOT}-${w}.png)`, { skip }, async () => {
    const { p } = await fixture();
    await withWorkspacePage(async ({ page, errors }) => {
      await openTimeline(page, p); const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, over: [...document.querySelectorAll('#tl-card select, #tl-card .tl-change, #tl-card h3, #tl-card p, #tl-card details')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.tagName + '#' + e.id), thMin: Math.min(...[...document.querySelectorAll('#tl-periods th')].map((e) => e.getBoundingClientRect().width)), wrap: [...document.querySelectorAll('#tl-periods td')].some((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.textContent) && e.getBoundingClientRect().height > 2.6 * parseFloat(getComputedStyle(e).lineHeight || 20)) }));
      await page.screenshot({ path: `${SHOT}-${w}.png`, fullPage: true });
      assert.ok(r.sw <= r.iw + 1, `page scrolls sideways: ${r.sw} > ${r.iw}`); assert.deepEqual(r.over, []); assert.ok(!r.wrap, 'a date in the periods table wraps over 3 lines'); assert.deepEqual(errors, []);
    }, { width: w, height: 900 });
  });
}
