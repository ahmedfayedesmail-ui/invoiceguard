// RN2b recheck on N2 tip da8f0e8. SYNTHETIC data only. Test-only. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { newWs } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport } from '../office/helpers.js';
import { buildReviewPacketFromWorkspace, verifyReviewPacket, PacketRefusal } from '../../src/office/review-packet.js';
import { readZip } from '../../src/report/zip.js';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
const AT = '2026-12-02T10:00:00.000Z';
const dec = (b) => new TextDecoder().decode(b);
const fnd = (id, over = {}) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 2, ...over });
async function world(report, label = 'Acme') { const ws = newWs(); const a = ws.addClient(label); const o = await ws.addPeriod(a, { label: '2026-10', report, sources: [{ source: 'settlement', text: 'h,a,b\nr1,x,1\nr2,x,2\nr3,x,3\nr4,x,4' }] }); return { ws, a, p: o.periodId }; }
const B = (w, select) => buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select, generatedAt: AT });
const txt = (zip, n) => dec(readZip(zip).find((e) => e.name === n).bytes);
function parseCsv(t) { const rows = []; let r = [], c = '', q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ',') { r.push(c); c = ''; } else if (ch === '\n') { r.push(c); rows.push(r); r = []; c = ''; } else if (ch !== '\r') c += ch; } if (c || r.length) { r.push(c); rows.push(r); } const h = rows[0]; return rows.slice(1).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); }
const MIX = () => [
  fnd('POS', { money: 7 }), fnd('NEG', { money: -3 }), fnd('UNREL', { claimState: 'unreliable_file', money: null }), fnd('NOCUR', { money: 4, currency: null }),
  fnd('EST', { claimState: 'estimate_only', money: null, extraMoney: 88 }), fnd('NRX', { claimState: 'needs_review', money: null, extraMoney: 55 }), fnd('NR', { claimState: 'needs_review', money: 6 }),
  fnd('BIG', { money: 90071992547409.93 }), fnd('LIST', { claimState: 'listing_only', money: null }), fnd('ADV', { claimState: 'advisory', money: null }),
];
test('R1 state matrix: one effective state: counts on the cover, no_figure_because, counted_in_figure, 02 figures all agree, and every no-figure item has a reason', async () => {
  const ids = MIX().map((f) => f.id); const w = await world(mkReport(MIX())); let r; try { r = await B(w, ids); } catch (e) { assert.ok(e instanceof PacketRefusal, String(e)); return; }
  const f1 = parseCsv(txt(r.zip, '01-findings.csv')); const f2 = parseCsv(txt(r.zip, '02-figures-by-currency.csv')); const cover = txt(r.zip, '00-COVER-SHEET.md');
  assert.equal(f1.length, ids.length);
  const noFig = f1.filter((x) => x.amount_minor === ''); for (const x of noFig) { assert.ok(x.no_figure_because, 'no reason for ' + x.finding_id); assert.equal(x.counted_in_figure, 'no', x.finding_id); }
  for (const x of f1.filter((y) => y.amount_minor !== '')) assert.ok(x.counted_in_figure === 'yes' || /estimate/.test(x.state + x.packet_state), x.finding_id);
  const m = cover.match(/(\d+) selected items? (?:has|have) no figure/); assert.equal(m ? Number(m[1]) : 0, noFig.length, 'cover no-figure count');
  // figures per currency/state equal BigInt sum of rows counted
  const sums = {}; for (const x of f1) if (x.counted_in_figure === 'yes') { const k = x.currency + '|' + x.state; sums[k] = (sums[k] ?? 0n) + BigInt(x.amount_minor); }
  for (const x of f2) { const k = x.currency + '|' + x.state; if (/estimate/.test(x.state)) continue; assert.equal(String(sums[k] ?? 0n), x.amount_minor, k); }
  // held reasons are visible on the cover for every no-figure item
  for (const x of noFig) assert.ok(cover.includes(x.finding_id) && cover.split('\n').some((l) => l.includes(x.finding_id) && /no figure|held|not counted|negative|not exactly/i.test(l)), 'cover has no reason line for ' + x.finding_id);
  assert.ok(!/\b88\.00 EUR, (claimable|needs)/.test(cover)); assert.ok(!f1.find((x) => x.finding_id === 'NRX').counted_in_figure.startsWith('y'));
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});
test('R2 every all-held selection variant refuses or builds consistently: negative-only, unsafe-only, no-currency-only, unreliable-only, listing-only; and repeated identical lines do not double a figure', async () => {
  for (const id of ['NEG', 'UNREL', 'NOCUR']) { const w = await world(mkReport(MIX())); try { const r = await B(w, [id]); const f2 = parseCsv(txt(r.zip, '02-figures-by-currency.csv')); const f1 = parseCsv(txt(r.zip, '01-findings.csv')); assert.ok(f2.length > 0 || f1.every((x) => x.amount_minor === '') && false, 'built with an empty figures file for ' + id); } catch (e) { assert.ok(e instanceof PacketRefusal, id + ': ' + e); } }
  const w = await world(mkReport([fnd('D1', { money: 5 }), fnd('D1', { money: 5 })])); try { const r = await B(w, ['D1']); const f2 = parseCsv(txt(r.zip, '02-figures-by-currency.csv')); assert.ok(!f2.some((x) => x.amount_minor === '1000'), 'ambiguous id double counted'); } catch (e) { assert.ok(e instanceof PacketRefusal); }
});
const F_RED = {};
// design decision F (architect ruling relayed by main, 1:04 PM): evidence-only selections build, with an explicit reason; ALL_HELD only for entirely invalid/unreliable/negative/unsafe selections.
test('R2b design decision F (side 1): a selection of only needs_review-with-extraMoney, listing_only or advisory items builds an evidence-only packet with the text "No arithmetic figures in this packet", a state/count breakdown, and a machine-readable no_figures reason', F_RED, async () => {
  for (const id of ['NRX', 'LIST', 'ADV']) {
    const w = await world(mkReport(MIX())); const r = await B(w, [id]); const cover = txt(r.zip, '00-COVER-SHEET.md'); const all = readZip(r.zip).map((e) => dec(e.bytes)).join('\n');
    assert.match(cover, /No arithmetic figures in this packet/, id); assert.match(all, /no_figures/, id + ': no machine-readable no_figures reason'); assert.match(cover, /\b1\b/, id);
    assert.equal(parseCsv(txt(r.zip, '02-figures-by-currency.csv')).filter((x) => x.amount_minor !== '' && !/estimate/.test(x.state)).length, 0, id + ': a counted figure appeared'); assert.equal((await verifyReviewPacket(r.zip)).ok, true);
  }
});
test('R2c design decision F (side 2): a fully invalid selection (negative, unreliable, no-currency, unsafe-only) still refuses with ALL_HELD, and a mix of one valid finding builds with figures and no "No arithmetic figures" text', async () => {
  for (const id of ['NEG', 'UNREL', 'NOCUR']) { const w = await world(mkReport(MIX())); await assert.rejects(B(w, [id]), (e) => e instanceof PacketRefusal && e.code === 'ALL_HELD', id); }
  const w = await world(mkReport(MIX())); const r = await B(w, ['POS', 'NEG', 'LIST']); assert.ok(!/No arithmetic figures in this packet/.test(txt(r.zip, '00-COVER-SHEET.md'))); assert.equal(parseCsv(txt(r.zip, '02-figures-by-currency.csv')).some((x) => x.amount_minor === '700'), true);
});
test('R-UI-3 design decision F in Chrome: an evidence-only selection downloads a packet and the page says "No arithmetic figures in this packet"', { ...F_RED, skip }, async () => {
  const f = await saveWs(mkReport([fnd('LST', { claimState: 'listing_only', money: null }), fnd('OK', { money: 3 })]), 'F Client');
  await withWorkspacePage(async ({ page, saved }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#packet-card');
    await page.click('.pk-sel[data-fid="LST"]'); await page.click('#packet-build'); await page.waitForSelector('#packet-ok,#packet-error');
    assert.match(await page.$eval('#packet-result', (x) => x.textContent), /No arithmetic figures in this packet/); for (let i = 0; i < 50 && !saved().some((n) => n.endsWith('.zip')); i++) await new Promise((r) => setTimeout(r, 100)); assert.ok(saved().some((n) => n.endsWith('.zip')));
  });
});
test('R3 ID_UNSUPPORTED is a named refusal, nothing built, no id altered, for newline/CR/bidi/leading = + - @ tab', async () => {
  for (const id of ['A\nB', 'A\rB', 'A\u202eB', '=1+1', '+x', '-1', '@x', '\tx']) { const w = await world(mkReport([fnd(id, { money: 5 })])); try { const r = await B(w, [id]); const f1 = parseCsv(txt(r.zip, '01-findings.csv')); assert.equal(f1[0].finding_id.replace(/^'/, ''), id, 'id altered'); } catch (e) { assert.ok(e instanceof PacketRefusal && e.code === 'ID_UNSUPPORTED', JSON.stringify(id) + ' -> ' + e.constructor.name + ' ' + (e.code ?? e.message)); } }
});
async function saveWs(report, label) { const w = await world(report, label); const f = mkdtempSync(tmpdir() + '/rn2b-') + '/w.sfaws'; writeFileSync(f, (await w.ws.save()).bytes); return f; }
test('R-UI-1 Chrome: ID_UNSUPPORTED and negative-only both show a named refusal text (data-code), nothing downloads', { skip }, async () => {
  const f = await saveWs(mkReport([fnd('=BAD', { money: 5 }), fnd('NEG', { money: -5 }), fnd('OK', { money: 3 })]), 'Ui Client');
  await withWorkspacePage(async ({ page, saved, errors }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#packet-card');
    for (const [id, codes] of [['=BAD', ['ID_UNSUPPORTED']], ['NEG', ['ALL_HELD']]]) {
      await page.click('#packet-none'); await page.waitForSelector('#packet-card'); await page.click(`.pk-sel[data-fid="${id}"]`); await page.click('#packet-build'); await page.waitForSelector('#packet-error,#packet-ok');
      const code = await page.$eval('#packet-error', (x) => x.dataset.code).catch(() => 'none'); assert.ok(codes.includes(code), id + ' -> ' + code + ' ' + await page.$eval('#packet-result', (x) => x.textContent));
      assert.ok(!/Reload the page/.test(await page.$eval('#packet-error', (x) => x.textContent)));
    }
    await new Promise((r) => setTimeout(r, 400)); assert.equal(saved().length, 0); assert.deepEqual(errors, []);
  });
});
test('R-UI-2 layout shots: Clients, Queue, Periods, packet card at 1016 and 390; Open visible without scrolling; no mid-word header break', { skip }, async () => {
  const ws = newWs(); let n = 0;
  for (const [l, m] of [['Alpha Co', 5], ['Beta', 9], ['Huge', 45035996273704.97]]) { const a = ws.addClient(l); for (const per of ['2026-09', '2026-10']) await ws.addPeriod(a, { label: per, report: mkReport([0, 1, 2].map((i) => mkFinding({ id: l + i, sku: l + i, money: m, refs: [{ file: 0, line: 2 }], refsTotal: 1 }))), sources: [{ source: 'settlement', text: 'h,a,b\nu' + (n++) + ',x,1\nr2,x,2\nr3,x,3' }] }); }
  const f = mkdtempSync(tmpdir() + '/rn2b-') + '/w.sfaws'; writeFileSync(f, (await ws.save()).bytes); const dir = process.env.RN2B_SHOT_DIR;
  for (const w of [1016, 390]) await withWorkspacePage(async ({ page }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]');
    const vis = async (sel) => page.$$eval(sel, (bs) => bs.filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); const sc = b.closest('.tscroll,[class*=scroll],div'); const pr = (b.closest('table')?.parentElement ?? document.body).getBoundingClientRect(); return r.right <= Math.min(innerWidth, pr.right + 1) && r.left >= 0; }));
    const tab = async (name) => page.evaluate((nm) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(nm))?.click(), name);
    const rep = async (tag) => { const v = await vis('table button'); const words = await page.$$eval('th', (e) => e.filter((x) => x.offsetParent).map((x) => x.textContent.trim()).filter((t) => /^(Ope|Aler)\w{0,2}$/.test(t))); console.log('LAYOUT', w, tag, 'openVisibleWithoutScroll', JSON.stringify(v), 'sw', await page.evaluate(() => document.documentElement.scrollWidth), 'brokenHeaders', words.join()); if (dir) await page.screenshot({ path: `${dir}/r-${tag}-${w}.png`, fullPage: true }); return v; };
    const v1 = await rep('clients'); assert.ok(v1.length && v1.every(Boolean), `Open not visible without scrolling at ${w} (clients): ` + v1);
    await page.click('tr[data-client] button'); await page.waitForSelector('#packet-card'); await page.click('#packet-all'); await rep('packetcard');
    await tab('Periods'); await new Promise((r) => setTimeout(r, 300)); await rep('periods');
    await tab('Queue'); await new Promise((r) => setTimeout(r, 300)); const v3 = await rep('queue'); assert.ok(v3.length && v3.every(Boolean), `Open not visible without scrolling at ${w} (queue): ` + v3);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
  }, { width: w, height: 900 });
});
test('R-UI-4 design decision F, Chrome: an advisory-only selection builds and the page says "No arithmetic figures in this packet" with a state breakdown (written after the app.js change; not red-first)', { skip }, async () => {
  const f = await saveWs(mkReport(MIX()), 'Ui F Client');
  await withWorkspacePage(async ({ page, errors }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#packet-card');
    await page.click('#packet-none'); await page.waitForSelector('#packet-card'); await page.click('.pk-sel[data-fid="ADV"]'); await page.click('#packet-build'); await page.waitForSelector('#packet-error,#packet-ok');
    const t = await page.$eval('#packet-result', (x) => x.textContent);
    assert.ok(await page.$('#packet-ok'), t); assert.match(t, /No arithmetic figures in this packet/); assert.match(t, /Selected items by state: .*: 1/);
    assert.deepEqual(errors, []);
  });
});
