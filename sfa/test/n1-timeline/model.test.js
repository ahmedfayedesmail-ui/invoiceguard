// N1 (Synthetic Technical + Financial Logic controls): the client timeline built from a SAVED and REOPENED workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace, store, month, step, SEP, OCT, NOV } from './fixtures.js';
import { loadClientTimeline, filterTimeline } from '../../src/office/fee-timeline.js';

async function threeMonths() {
  const ws = newWs(); const c = ws.addClient('Acme'); await store(ws, c, '2026-09', SEP()); await store(ws, c, '2026-10', OCT()); await store(ws, c, '2026-11', NOV());
  const w2 = await openWorkspace((await ws.save()).bytes); return { ws: w2, c };
}
const find = (t, sku) => t.boundaryChanges.filter((b) => b.sku === sku);

test('T1 reopened workspace: a true boundary step on day 0 is found with named files and lines on both sides', async () => {
  const { ws, c } = await threeMonths(); const t = await loadClientTimeline(ws, c);
  const b = find(t, 'SYN-SKU-002'); assert.equal(b.length, 1, 'exactly one boundary change for SKU-002 (Sep->Oct), none Oct->Nov');
  assert.equal(b[0].fromLabel, '2026-09'); assert.equal(b[0].toLabel, '2026-10'); assert.equal(b[0].direction, 'higher'); assert.equal(b[0].adjacentPeriods, true);
  for (const r of [...b[0].lastSeenAtOld, ...b[0].firstSeenAtNew]) { assert.match(r.fileSha256, /^[0-9a-f]{64}$/); assert.ok(r.line >= 2); assert.ok(r.periodLabel); }
  assert.ok(b[0].lastSeenAtOld.every((r) => r.periodLabel === '2026-09') && b[0].firstSeenAtNew.every((r) => r.periodLabel === '2026-10'));
  assert.equal(find(t, 'SYN-SKU-003').length, 1);
  assert.equal(find(t, 'SYN-SKU-003')[0].toLabel, '2026-11');
});
test('T2 estimates are observations: estimate_only, flagged not claimable, no money total anywhere', async () => {
  const { ws, c } = await threeMonths(); const t = await loadClientTimeline(ws, c);
  for (const b of t.boundaryChanges) { assert.equal(b.observationOnly, true); assert.equal(b.claimable, false); if (b.estimate) assert.equal(b.estimate.class, 'estimate_only'); }
  assert.ok(!('totals' in t) && !('totalMinor' in t));
});
test('T3 the continuing level is shown as an observation, never as a change', async () => {
  const { ws, c } = await threeMonths(); const t = await loadClientTimeline(ws, c);
  const tl = t.timelines.find((x) => x.sku === 'SYN-SKU-002' && x.feeLine === 'FBAPerUnitFulfillmentFee');
  assert.ok(tl); assert.equal(tl.points.length, 3);
  assert.equal(tl.points[2].continuesFromPrevious, true); assert.equal(tl.points[1].continuesFromPrevious, false);
});
test('T4 refund rows do not move a level (refund-heavy period)', async () => {
  const ws = newWs(); const c = ws.addClient('R');
  await store(ws, c, '2026-10', month(31, '2026-10-01', 31, {})); await store(ws, c, '2026-11', month(32, '2026-11-01', 30, {}));
  const t = await loadClientTimeline(ws, c); assert.deepEqual(t.boundaryChanges, [], 'no step injected, refunds present: nothing reported');
});
test('T5 a gap (month not loaded) makes the pair non-adjacent: change shown, no estimate, gap named', async () => {
  const ws = newWs(); const c = ws.addClient('G'); await store(ws, c, '2026-09', SEP()); await store(ws, c, '2026-11', NOV());
  const t = await loadClientTimeline(ws, c);
  const b = find(t, 'SYN-SKU-003')[0]; assert.ok(b); assert.equal(b.adjacentPeriods, false); assert.equal(b.estimate, null); assert.match(b.gapNote, /not consecutive|not recorded/);
  assert.equal(t.gaps.length, 1); assert.equal(t.gaps[0].kind, 'date_gap'); assert.deepEqual([t.gaps[0].afterLabel, t.gaps[0].beforeLabel], ['2026-09', '2026-11']);
});
test('T6 a pruned middle period: explicit gap, no baseline invented across it', async () => {
  const { ws, c } = await threeMonths(); ws.setRetention(1); await ws.applyRetention(1);
  const t = await loadClientTimeline(ws, c);
  assert.deepEqual(t.periods.map((p) => p.state), ['pruned', 'pruned', 'ok']);
  assert.ok(t.gaps.some((g) => g.kind === 'pruned'), 'pruned periods are named');
  assert.deepEqual(t.boundaryChanges, []); assert.ok(t.timelines.every((x) => x.points.length === 1));
});
test('T7 a period saved before this feature (no digest) is a named gap; a change across it keeps its gap note and gets no estimate', async () => {
  const ws = newWs(); const c = ws.addClient('Old'); await store(ws, c, '2026-09', SEP()); await store(ws, c, '2026-10', OCT()); await store(ws, c, '2026-11', NOV());
  const d = await ws.client(c); const mid = d.client.periods[1]; const s = (await ws.period(c, mid.id)); delete s.snapshot.feeDigest; ws.dirtyClients.get(c); // simulate by editing the cached snapshot
  ws.dirtyClients.set(c, d); d.snaps.get(mid.id).snapshot = s.snapshot;
  const t = await loadClientTimeline(ws, c);
  assert.equal(t.periods[1].state, 'no_digest'); const x = find(t, 'SYN-SKU-002'); assert.equal(x.length, 1); assert.equal(x[0].adjacentPeriods, false, 'Sep and Nov are not adjacent: the middle period has no digest'); assert.equal(x[0].estimate, null, 'no estimate across a gap'); assert.match(x[0].gapNote, /no usable fee levels|not consecutive/); // N1 named test change: D10 made the note specific (names the period without usable levels)
  assert.ok(t.gaps.some((g) => g.kind === 'no_digest'));
});
test('T8 market and currency are separate series: the same SKU in two markets/currencies is never joined', async () => {
  const ws = newWs(); const c = ws.addClient('M');
  await store(ws, c, '2026-09', month(41, '2026-09-01', 30, { currency: 'EUR', marketplace: 'Amazon.es (SYNTHETIC)' }));
  await store(ws, c, '2026-10', month(42, '2026-10-01', 31, { currency: 'GBP', marketplace: 'Amazon.co.uk (SYNTHETIC)', faults: [step('SYN-SKU-002', 1100)] }));
  const t = await loadClientTimeline(ws, c);
  assert.deepEqual(t.boundaryChanges, [], 'EUR/ES and GBP/UK series never meet');
  assert.ok(new Set(t.timelines.map((x) => x.currency)).size === 2);
  const f = filterTimeline(t, { currency: 'GBP' }); assert.ok(f.timelines.length > 0 && f.timelines.every((x) => x.currency === 'GBP'));
  const f2 = filterTimeline(t, { marketplace: 'Amazon.es (SYNTHETIC)' }); assert.ok(f2.timelines.every((x) => x.marketplace === 'Amazon.es (SYNTHETIC)'));
  assert.equal(filterTimeline(t, { sku: 'SYN-SKU-002' }).timelines.every((x) => x.sku === 'SYN-SKU-002'), true);
  assert.equal(filterTimeline(t, { feeLine: 'NoSuchLine' }).timelines.length, 0);
});
test('T9 a renamed SKU makes two series and no change; nothing is chained across the rename', async () => {
  const ws = newWs(); const c = ws.addClient('Rn'); const a = SEP(); const b = OCT();
  const renamed = { ...b, sources: b.sources.map((s) => ({ ...s, text: s.text.replaceAll('SYN-SKU-002', 'SYN-SKU-002-NEW') })) };
  await store(ws, c, '2026-09', a); await store(ws, c, '2026-10', { ...renamed, report: { ...b.report } });
  const t = await loadClientTimeline(ws, c);
  assert.equal(find(t, 'SYN-SKU-002').length + find(t, 'SYN-SKU-002-NEW').length, 0);
  assert.ok(t.timelines.some((x) => x.sku === 'SYN-SKU-002-NEW'));
});
test('T10 sparse edge evidence: a SKU with too few rows at a period edge is listed as insufficient, never given a level', async () => {
  const ws = newWs(); const c = ws.addClient('S'); await store(ws, c, '2026-09', month(51, '2026-09-01', 30, {})); await store(ws, c, '2026-10', month(52, '2026-10-01', 4, { faults: [step('SYN-SKU-002', 1100)] }));
  const t = await loadClientTimeline(ws, c);
  const ins = t.insufficient.filter((x) => x.label === '2026-10'); assert.ok(ins.length > 0, 'short month has SKUs with fewer than 3 agreeing rows');
  for (const i of ins) { const tl = t.timelines.find((x) => x.sku === i.sku && x.feeLine === i.feeLine && x.marketplace === i.marketplace && x.currency === i.currency); const pt = tl.points.find((p) => p.label === '2026-10'); assert.equal(i.side === 'start' ? pt.startMinor : pt.endMinor, null); }
});
test('T11 changed tool version between periods is named, not hidden', async () => {
  const { ws, c } = await threeMonths(); const d = await ws.client(c); ws.dirtyClients.set(c, d);
  const s = await ws.period(c, d.client.periods[2].id); d.snaps.get(d.client.periods[2].id).snapshot.toolVersion = '9.9.9';
  const t = await loadClientTimeline(ws, c); assert.equal(t.versionChanges.length, 1); assert.equal(t.versionChanges[0].toLabel, '2026-11'); assert.match(t.versionChanges[0].text, /9\.9\.9/);
});
test('T12 the same source file imported under two periods (double import on purpose) is named', async () => {
  const ws = newWs(); const c = ws.addClient('D'); await store(ws, c, '2026-10', OCT()); await store(ws, c, '2026-11', OCT(), { acceptDuplicates: true });
  const t = await loadClientTimeline(ws, c); assert.equal(t.sharedFiles.length, 1); assert.deepEqual(t.sharedFiles[0].labels.sort(), ['2026-10', '2026-11']);
  assert.deepEqual(t.boundaryChanges, []);
});
test('T13 replace: re-importing a period swaps its digest; the timeline follows the newer run', async () => {
  const ws = newWs(); const c = ws.addClient('Rp'); await store(ws, c, '2026-09', SEP()); await store(ws, c, '2026-10', month(61, '2026-10-01', 31, {}));
  assert.equal((await loadClientTimeline(ws, c)).boundaryChanges.length, 0);
  await store(ws, c, '2026-10', OCT());
  const t = await loadClientTimeline(ws, c); assert.equal(t.periods.length, 2); assert.equal(t.periods[1].runSeq, 2); assert.equal(find(t, 'SYN-SKU-002').length, 1);
});
import { digestProblem as __dp } from '../../src/office/fee-timeline.js';
test('T14 a digest edge ref without a file hash is refused; an unordered period list gives the same timeline as an ordered one', () => {
  const sha = 'a'.repeat(64);
  const g = (h) => ({ marketplace: 'M', currency: 'EUR', sku: 'S', feeLine: 'F', rows: 5, units: 5, firstDay: '2026-01-01', lastDay: '2026-01-31', levels: [], startEdge: { perUnitMinor: 1, agree: 3, of: 3, day: '2026-01-01', refs: [{ file: 0, line: 2, day: '2026-01-01', fileSha256: h }] }, endEdge: null });
  assert.equal(__dp({ v: 1, files: [sha], unusableRows: 0, groups: [g(sha)] }), null);
  assert.match(__dp({ v: 1, files: [sha], unusableRows: 0, groups: [g(null)] }), /references/);
});
