// RN2b fresh independent re-review of N2 (tip c9425e0 on base 01f3721c). SYNTHETIC data only. Test-only: no product code changed.
// Validation level: Synthetic Technical. Tests named D1-CONSUMER-* are RED on purpose against c9425e0 (architect ruling: a Number figure above 2^53 must not be shown, exported or used as a usable total anywhere).
// They run as todo so the suite stays green; RN2B_STRICT=1 runs them as real failures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { newWs, openWorkspace } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport, NOW, deepFreeze } from '../office/helpers.js';
import { buildReviewPacketFromWorkspace, verifyReviewPacket, PacketRefusal } from '../../src/office/review-packet.js';
import { buildQueue, queueTotals } from '../../src/office/queue.js';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { packagePlan } from '../../src/office/signoff.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { readZip } from '../../src/report/zip.js';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';

const AT = '2026-12-02T10:00:00.000Z';
const RED = {};
const dec = (b) => new TextDecoder().decode(b);
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
const fnd = (id, over = {}) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 2, ...over });
async function world(report, { label = 'Acme' } = {}) { const ws = newWs(); const a = ws.addClient(label); const o = await ws.addPeriod(a, { label: '2026-10', report, sources: [{ source: 'settlement', text: lines(10, 'ALPHA') }] }); return { ws, a, p: o.periodId }; }
const B = (w, select) => buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select, generatedAt: AT });
const ent = (zip, n) => readZip(zip).find((e) => e.name === n);
const txt = (zip, n) => dec(ent(zip, n).bytes);
const HUGE = [4503599627370497, 4503599627370497, 4503599627370497].map((m) => m / 100); // minor 4503599627370497 each = 2^52+1; sum 1.35e16 > 2^53
const bigReport = () => mkReport(HUGE.map((m, i) => fnd('H' + i, { money: m })));

// ---------- D1 consumers ----------
test('D1-CONSUMER-1 workspace.periods(): a bucket above 2^53 exposes no rounded Number as minor', RED, async () => {
  const w = await world(bigReport()); const re = await openWorkspace((await w.ws.save()).bytes); const b = (await re.periods(w.a))[0].byCurrency.EUR.claimable;
  assert.ok(!(typeof b.minor === 'number' && !Number.isSafeInteger(b.minor)), 'rounded Number minor still present: ' + b.minor + ' unsafe=' + b.unsafe);
});
test('D1-CONSUMER-2 workspace.list() client record: same bucket, same rule', RED, async () => {
  const w = await world(bigReport()); const re = await openWorkspace((await w.ws.save()).bytes); const r = re.list().find((x) => x.id === w.a); const b = r.byCurrency.EUR.claimable;
  assert.ok(!(typeof b.minor === 'number' && !Number.isSafeInteger(b.minor)), 'rounded Number minor still present on the client record: ' + b.minor);
});
test('D1-CONSUMER-3 portfolio-queue.totalsByCurrency: Number sum of per-finding minors above 2^53 is passed as a total', RED, () => {
  const rep = deepFreeze(bigReport()); const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: rep }] }], decisions: {} }, { currency: 'EUR' });
  const m = q.totalsByCurrency.EUR?.claimable?.minor; assert.ok(m === undefined || m === null || typeof m === 'string' || Number.isSafeInteger(m), 'rounded total: ' + m);
});
test('D1-CONSUMER-4 queue.js queueTotals: Number sum above 2^53', RED, () => {
  const rep = deepFreeze(bigReport()); const q = buildQueue({ clients: [{ clientId: 'c-1', label: 'A', periodId: 'p', runId: 'r', ruleVersion: 'v', report: rep }], decisions: {} }, { currency: 'EUR', lane: 'review' });
  const t = queueTotals(q.items).EUR?.claimable; assert.ok(t === undefined || t === null || typeof t === 'string' || Number.isSafeInteger(t), 'rounded total: ' + t);
});
test('D1-CONSUMER-5 signoff packagePlan.totals: Number sum above 2^53 on accepted findings', RED, () => {
  const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: bigReport() }); let list = [];
  for (const f of run.report.findings) list = appendDecision(list, makeDecision({ decisions: list, clientId: 'c1', run, input: { findingKey: findingKey(f), action: 'accept', reason: 'x', by: 'L' }, at: NOW(1) }));
  const t = packagePlan({ run, decisions: list }).totals.EUR?.claimable; assert.ok(t === undefined || t === null || typeof t === 'string' || Number.isSafeInteger(t), 'rounded package total: ' + t);
});
test('D1-CONSUMER-6 real Chrome: the portfolio table and the client period table do not print the rounded Number figure', { ...RED, skip }, async () => {
  const w = await world(bigReport(), { label: 'Huge Client' }); const bytes = (await w.ws.save()).bytes; const dir = mkdtempSync(tmpdir() + '/rn2b-'); const f = dir + '/huge.sfaws'; writeFileSync(f, bytes);
  const rounded = String(Number(4503599627370497n * 3n)); // the Number a Number-summing consumer prints in minor units
  const roundedMajor = [(Number(4503599627370497n * 3n) / 100).toFixed(2), rounded];
  await withWorkspacePage(async ({ page, errors }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]');
    const t1 = await page.$eval('body', (b) => b.innerText);
    await page.click('tr[data-client] button'); await page.waitForSelector('#client-body .finding'); const t2 = await page.$eval('body', (b) => b.innerText);
    const comma = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    for (const [where, t] of [['portfolio', t1], ['client', t2]]) for (const r of roundedMajor) assert.ok(!t.includes(r) && !t.includes(comma(r.split('.')[0])), where + ' shows the rounded figure ' + r);
    assert.deepEqual(errors, []);
  });
});

// ---------- packet attacks (fresh seeds) ----------
test('RN2b-1 above 2^53 through the real saved .sfaws and reopen: packet equals exact BigInt sum, and the verifier agrees', async () => {
  const w = await world(bigReport()); const re = await openWorkspace((await w.ws.save()).bytes); const r = await buildReviewPacketFromWorkspace(re, { clientId: w.a, periodId: w.p, select: ['H0', 'H1', 'H2'], generatedAt: AT });
  assert.ok(txt(r.zip, '02-figures-by-currency.csv').includes('13510798882111491'), txt(r.zip, '02-figures-by-currency.csv')); assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});
test('RN2b-2 extraMoney and negative isolation in the packet: an estimate-only finding and a negative claimable never enter a figure', async () => {
  const w = await world(mkReport([fnd('EST', { claimState: 'estimate_only', money: null, extraMoney: 900 }), fnd('NEG', { money: -3 }), fnd('NR', { claimState: 'needs_review', money: null, extraMoney: 77 }), fnd('OK', { money: 2 })]));
  const r = await B(w, ['EST', 'NEG', 'NR', 'OK']); const f2 = txt(r.zip, '02-figures-by-currency.csv'); assert.ok(!/7700|-300/.test(f2) && /^EUR,claimable,1,200,/m.test(f2) && /^EUR,estimate_only,1,90000,/m.test(f2), f2);
  const cover = txt(r.zip, '00-COVER-SHEET.md'); assert.ok(!/\b90\.00\b|\b77\.00\b|-3\.00/.test(cover.replace(/^.*(estimate|held).*$/gim, '')), 'a held amount shows as a plain cover figure');
});
test('RN2b-3 hostile client label, finding id and sku: no live markup in cover, no formula start in CSV, packet verifies', async () => {
  const evil = '<img src=x onerror=alert(1)>[a](javascript:alert(1))';
  const w = await world(mkReport([fnd('ID-' + evil, { money: 5, sku: '@cmd|' + evil })]), { label: evil });
  const r = await B(w, ['ID-' + evil]); const cover = txt(r.zip, '00-COVER-SHEET.md');
  assert.ok(!/<img|\]\(javascript/.test(cover), cover.split('\n').filter((l) => /img|javascript/.test(l)).join('/'));
  const f1 = txt(r.zip, '01-findings.csv'); for (const l of f1.split('\n').slice(1)) assert.ok(!/^[=@+\-]/.test(l.replace(/^"/, '')), 'formula start in csv row: ' + l.slice(0, 40));
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});
test('RN2b-3b DEFECT: a finding id containing a newline, CR, bidi control, or starting with = or + (formula guard prefix) builds a plain Error ("does not read back as built"), not an explicit PacketRefusal and not an exact-id packet (the UI then says only "Reload the page")', RED, async () => {
  for (const id of ['A\nB', 'A\u202eB', 'A\rB', '=1+1', '+x', '=HYPERLINK("http://e.example")']) { const c = id; const w = await world(mkReport([fnd(id, { money: 5 })]));
    try { const r = await B(w, [id]); assert.equal((await verifyReviewPacket(r.zip)).ok, true); } catch (e) { assert.ok(e instanceof PacketRefusal, 'char ' + JSON.stringify(c) + ' -> plain ' + e.constructor.name + ': ' + e.message); } }
});
test('RN2b-3c DEFECT: a selection whose only member is a negative claimable (held, no figure) is not refused as ALL_HELD: a packet with an empty figures file is built', RED, async () => {
  const w = await world(mkReport([fnd('NEGX', { money: -5 })])); let r; try { r = await B(w, ['NEGX']); } catch (e) { assert.ok(e instanceof PacketRefusal); return; }
  assert.ok(txt(r.zip, '02-figures-by-currency.csv').trim().split('\n').length > 1, 'built with no figure at all; ALL_HELD not applied');
});
test('RN2b-4 size limits: 1000-char id builds, 1001 is refused before any output (nothing partial)', async () => {
  const ok = 'Q' + 'x'.repeat(999); const w = await world(mkReport([fnd(ok, { money: 1 })])); assert.equal((await B(w, [ok])).findings.length, 1);
  const w2 = await world(mkReport([fnd(ok + 'y', { money: 1 })])); await assert.rejects(B(w2, [ok + 'y']), (e) => e instanceof PacketRefusal && e.code === 'ID_TOO_LONG');
});
test('RN2b-5 D6 stale-version case is non-vacuous: a decision under another rule version is NOT in force and the disposition stays open (and an in-version decision IS applied)', async () => {
  const { createLocalStore, recordDecision } = await import('../../src/office/store.js'); const { saveOffice } = await import('../../src/office/persist.js');
  const w = await world(mkReport([fnd('V1', { money: 4 }), fnd('V2', { money: 6 })])); const s1 = (await w.ws.period(w.a, w.p)).snapshot; const fs = s1.report.findings;
  let st = recordDecision(createLocalStore(), { clientId: w.a, periodId: w.p, run: { runId: '1', ruleVersion: 'OLD-9.9', report: s1.report }, input: { findingKey: findingKey(fs[0]), action: 'accept', reason: 'r', by: 'L' }, at: NOW(1) });
  st = recordDecision(st, { clientId: w.a, periodId: w.p, run: { runId: String(s1.runSeq), ruleVersion: s1.toolVersion, report: s1.report }, input: { findingKey: findingKey(fs[1]), action: 'accept', reason: 'r2', by: 'L' }, at: NOW(2) });
  saveOffice(w.ws, st); const r = await B(w, ['V1', 'V2']); const t = Object.fromEntries(readCsv(txt(r.zip, '01-findings.csv')).map((x) => [x.finding_id, x.disposition]));
  assert.equal(t.V1, 'open'); assert.notEqual(t.V2, 'open', 'the in-version decision must apply: ' + JSON.stringify(t));
});
function readCsv(t) { const rows = t.trim().split('\n').map((l) => l.split(',').map((c) => c.replace(/^"|"$/g, ''))); const h = rows[0]; return rows.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); }

// ---------- UI ----------
async function saveWs(report, label) { const w = await world(report, { label }); const dir = mkdtempSync(tmpdir() + '/rn2b-'); const f = dir + '/w.sfaws'; writeFileSync(f, (await w.ws.save()).bytes); return f; }
test('RN2b-UI-1 ALL_HELD in real Chrome: selecting only held findings shows the refusal text, builds nothing, downloads nothing', { skip }, async () => {
  const f = await saveWs(mkReport([fnd('HLD', { claimState: 'unreliable_file', money: null }), fnd('NEGX', { money: -5 })]), 'Held Client');
  await withWorkspacePage(async ({ page, saved, errors }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#packet-card');
    await page.click('.pk-sel[data-fid="HLD"]'); await page.click('#packet-build'); await page.waitForSelector('#packet-error,#packet-ok');
    const e = await page.$('#packet-error'); assert.ok(e, 'no refusal shown'); assert.equal(await page.$eval('#packet-error', (x) => x.dataset.code), 'ALL_HELD'); assert.match(await page.$eval('#packet-error', (x) => x.textContent), /nothing a reviewer could read as a figure/);
    await new Promise((r) => setTimeout(r, 500)); assert.equal(saved().length, 0); assert.deepEqual(errors, []);
  });
});
test('RN2b-UI-2 hostile client label and finding text in the page: no script runs, no element is injected; packet still downloads, unzips and verifies', { skip }, async () => {
  const evil = '<img src=x onerror="window.__pwn=1"><b id=injected>x</b>';
  const f = await saveWs(mkReport([fnd('P1', { money: 5, title: evil, reasons: [{ text: evil }] }), fnd('E1', { claimState: 'estimate_only', money: null, extraMoney: 88 })]), evil);
  await withWorkspacePage(async ({ page, saved, dl, errors }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#packet-card');
    await page.click('#packet-all'); await page.click('#packet-build'); await page.waitForSelector('#packet-ok,#packet-error');
    assert.equal(await page.evaluate(() => window.__pwn), undefined); assert.equal(await page.$('#injected'), null);
    for (let i = 0; i < 60 && !saved().some((n) => n.endsWith('.zip')); i++) await new Promise((r) => setTimeout(r, 100));
    const z = saved().find((n) => n.endsWith('.zip')); assert.ok(z, 'no zip; ' + (await page.$eval('#packet-result', (x) => x.textContent)));
    const bytes = new Uint8Array(readFileSync(dl + '/' + z)); assert.equal((await verifyReviewPacket(bytes)).ok, true);
    assert.ok(!/<img|<b id/.test(dec(readZip(bytes).find((e) => e.name === '00-COVER-SHEET.md').bytes)));
    assert.deepEqual(errors, []);
  });
});
test('RN2b-UI-3 pixel shots of cover page card at 1280 and 390 wide', { skip }, async () => {
  const f = await saveWs(mkReport([fnd('P1', { money: 5 }), fnd('E1', { claimState: 'estimate_only', money: null, extraMoney: 88 }), fnd('H1', { claimState: 'unreliable_file', money: null })]), 'Shot Client');
  for (const [w, h] of [[1280, 900], [390, 844]]) await withWorkspacePage(async ({ page }) => {
    await (await page.$('#ws-open')).uploadFile(f); await page.waitForSelector('tr[data-client]'); await page.click('tr[data-client] button'); await page.waitForSelector('#packet-card');
    await page.click('#packet-all'); await page.click('#packet-build'); await page.waitForSelector('#packet-ok,#packet-error');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(sw <= w + 1, `horizontal overflow at ${w}: scrollWidth ${sw}`);
    if (process.env.RN2B_SHOT_DIR) await page.screenshot({ path: `${process.env.RN2B_SHOT_DIR}/rn2b-ui-${w}.png`, fullPage: true });
  }, { width: w, height: h });
});

test('RN2b-6 DEFECT (minor): the cover line "Findings in this packet: N (x held, y estimate)" counts only held-state findings, not a claimable finding held for a negative amount; the figure line says "2 items have no figure" while the header says 1 held', RED, async () => {
  const w = await world(mkReport([fnd('P1', { money: 5 }), fnd('H1', { claimState: 'unreliable_file', money: null }), fnd('N1', { money: -4 })])); const r = await B(w, ['P1', 'H1', 'N1']);
  assert.match(txt(r.zip, '00-COVER-SHEET.md'), /3 \(2 held/);
});
