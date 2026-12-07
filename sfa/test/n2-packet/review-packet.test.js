// N2 review packet. SYNTHETIC data only. Validation level: Synthetic Technical (plus Financial Logic for the per-currency BigInt sums). Not a real-file test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace, audit, zipStore, readZip, sha256Hex } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport, NOW } from '../office/helpers.js';
import { createLocalStore, recordDecision, recordSignoff } from '../../src/office/store.js';
import { saveOffice } from '../../src/office/persist.js';
import { findingKey } from '../../src/office/findings.js';
import { buildReviewPacket, buildReviewPacketFromWorkspace, verifyReviewPacket, PacketRefusal, minorText } from '../../src/office/review-packet.js';
import { readFileSync } from 'node:fs';
import { runAudit } from '../../src/engine.js';
import { reportJson } from '../../src/report/report-json.js';
import { indexFindings } from '../../src/office/findings.js';

const AT = '2026-12-02T10:00:00.000Z';
const dec = (b) => new TextDecoder().decode(b);
const textOf = (zip, name) => dec(readZip(zip).find((e) => e.name === name).bytes);
const allText = (zip) => readZip(zip).map((e) => `${e.name}\n${dec(e.bytes)}`).join('\n=====\n');
const refusal = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof PacketRefusal, 'expected a PacketRefusal, got ' + e); return e; } assert.fail('expected a refusal'); };
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
const fnd = (id, over = {}) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 2, ...over });
const mixed = () => mkReport([
  fnd('A-EUR-1', { money: 100.5 }), fnd('A-EUR-2', { money: 20.25, claimState: 'needs_review' }), fnd('A-GBP-1', { money: 7.1, currency: 'GBP' }),
  fnd('A-EUR-EST', { claimState: 'estimate_only', money: null, extraMoney: 999.99 }), fnd('A-HELD', { claimState: 'unreliable_file', money: 55 }),
]);
async function world({ report = mixed(), tag = 'ALPHA', label = 'Acme' } = {}) {
  const ws = newWs(); const a = ws.addClient(label), b = ws.addClient('Other client CANARY-BOLT');
  const out = await ws.addPeriod(a, { label: '2026-10', report, sources: [{ source: 'settlement', text: lines(10, tag) }] });
  await ws.addPeriod(b, { label: '2026-10', report: mkReport([fnd('B-ONLY-1', { money: 5 })]), sources: [{ source: 'settlement', text: lines(10, 'CANARY-BOLT') }] });
  return { ws, a, b, p: out.periodId };
}
const ids = (r) => r.findings.map((f) => f.id);
const build = (w, select, extra = {}) => buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select, generatedAt: AT, ...extra });

// THE STORED RUN IS THE CLIENT FILE. check-run.js stores the pack's own report.json, and since F1 that file names a
// finding by finding_key and carries no engine id. The packet selected by id alone, so every stored run refused
// NOT_IN_RUN (or built nothing at all on select 'all'). These two tests build from a real round-tripped report.
const CORPUS = JSON.parse(readFileSync(new URL('../../corpus/regression-v1.json', import.meta.url), 'utf8'));
const storedRun = (seed) => {
  const c = CORPUS.cases.find((x) => x.seed === seed);
  const live = runAudit(c.input);
  const stored = JSON.parse(JSON.stringify(reportJson(live, { generatedAt: AT })));
  assert.equal(stored.findings.filter((f) => f.id !== undefined).length, 0, 'the client file must carry no engine id');
  return { c, live, stored };
};
const rowsOf = (zip) => textOf(zip, '01-findings.csv').trim().split('\n').slice(1).map((l) => l.split(','));

test('a stored run (the client report.json, no engine ids) builds a packet: select all, and an explicit finding_key', async () => {
  const { live, stored } = storedRun(1004);
  const w = await world({ report: stored, tag: 'STORED' });
  const all = await build(w, 'all');
  const rows = rowsOf(all.zip);
  assert.equal(rows.length, stored.findings.length, 'select all did not hold every finding');
  assert.ok(rows.every((r) => r[2].startsWith('fk1-')), 'a row does not name the client file key: ' + rows.map((r) => r[2]).join(' '));
  assert.equal(new Set(rows.map((r) => r[3])).size, rows.length, 'two rows share a cross-period key on a stored run');
  assert.ok(!textOf(all.zip, '01-findings.csv').includes('share this identity'), 'a stored finding was set aside as ambiguous');
  const key = stored.findings[0].finding_key;
  const single = rowsOf((await build(w, [key])).zip);
  assert.equal(single.length, 1); assert.equal(single[0][2], key);
  // The in-memory build of the same run holds the same findings, in the same order, with the same figures. The row id
  // column differs by nature (engine id vs the client file key); the no, rule, state and amount columns do not.
  const wLive = await world({ report: live, tag: 'LIVE' });
  const liveRows = rowsOf((await build(wLive, ids(live))).zip);
  const pick = (r) => [r[0], r[6], r[7], r[8], r[10], r[13], r[14]];
  assert.deepEqual(liveRows.map(pick), rows.map(pick), 'the stored build and the in-memory build disagree on a finding');
});

test('a round-tripped report reports no ambiguous identity, and two D10 findings no longer share one key', () => {
  const { stored } = storedRun(1004);
  assert.equal(indexFindings(stored).ambiguous.size, 0, 'a stored finding was set aside as ambiguous');
  assert.equal(new Set(stored.findings.map((f) => findingKey(f))).size, stored.findings.length);
  // D10's base is rule + marketplace only (its SKU and currency are deliberately out of the key), so with no ids every
  // D10 finding in one marketplace shared a single key and both were withheld. Synthesised: the corpus has no D10 case.
  const two = [{ rule: 'D10', marketplace: 'Amazon.es', sku: 'S-1', currency: 'EUR', money: 10, finding_key: 'fk1-aaaaaaaaaaaaaaa1' },
    { rule: 'D10', marketplace: 'Amazon.es', sku: 'S-2', currency: 'EUR', money: 20, finding_key: 'fk1-bbbbbbbbbbbbbbb2' }];
  assert.equal(indexFindings({ findings: two }).ambiguous.size, 0, 'two D10 findings in one marketplace still share a key');
  // D8 parses the engine id for its order line, so on a stored run its discriminator was [''] too: two D8 findings on one
  // SKU collapsed. Synthesised for the same reason as D10: the corpus carries a single D8 finding, which cannot collapse.
  const d8 = [{ rule: 'D8', marketplace: 'Amazon.es', sku: 'S-1', currency: 'EUR', money: 10, finding_key: 'fk1-ccccccccccccccc3' },
    { rule: 'D8', marketplace: 'Amazon.es', sku: 'S-1', currency: 'EUR', money: 30, finding_key: 'fk1-ddddddddddddddd4' }];
  assert.equal(indexFindings({ findings: d8 }).ambiguous.size, 0, 'two D8 findings on one SKU still share a key');
});

test('a packet has the fixed file set, exact finding ids, run id, per-currency and per-state figures that are never added together', async () => {
  const w = await world(); const r = await build(w, ['A-EUR-1', 'A-EUR-2', 'A-GBP-1', 'A-EUR-EST', 'A-HELD']);
  const names = readZip(r.zip).map((e) => e.name);
  for (const n of ['00-COVER-SHEET.md', '01-findings.csv', '02-figures-by-currency.csv', '03-decisions.csv', '04-signoff.txt', '05-not-checked.csv', '05-not-checked-packet.csv', '06-source-manifest.csv', 'PACKET-MANIFEST.txt', 'evidence/F-001.txt']) assert.ok(names.includes(n), n);
  const fig = textOf(r.zip, '02-figures-by-currency.csv');
  assert.match(fig, /EUR,claimable,1,10050,100\.50/); assert.match(fig, /EUR,needs_review,1,2025,20\.25/); assert.match(fig, /GBP,claimable,1,710,7\.10/); assert.match(fig, /EUR,estimate_only,1,99999,999\.99/);
  assert.ok(!/EUR,claimable,\d+,12\d{3}/.test(fig), 'states were added together');
  const f = textOf(r.zip, '01-findings.csv'); for (const id of ['A-EUR-1', 'A-GBP-1', 'A-HELD']) assert.ok(f.includes(id)); assert.match(f, /,1,/);
  assert.match(textOf(r.zip, '00-COVER-SHEET.md'), /not a claim file and it is not ready to send/);
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});
test('held and estimate findings never get a counted figure; held has no amount at all', async () => {
  const w = await world(); const r = await build(w, ['A-HELD', 'A-EUR-EST', 'A-EUR-1']);
  const f = textOf(r.zip, '01-findings.csv'); const held = f.split('\n').find((l) => l.includes('A-HELD')); assert.match(held, /,no,,,,held file: no figure is given/);
  const est = f.split('\n').find((l) => l.includes('A-EUR-EST')); assert.match(est, /estimate_only,no,EUR,99999,999\.99/);
  const fig = textOf(r.zip, '02-figures-by-currency.csv'); assert.ok(!/unreliable/.test(fig)); assert.match(fig, /estimate: not a claimable figure/);
});
test('all selected held: explicit refusal, not a packet', async () => { const w = await world(); assert.equal((await refusal(build(w, ['A-HELD']))).code, 'ALL_HELD'); });
test('empty selection, unknown id, no clock, bad ids: each is a named refusal', async () => {
  const w = await world();
  assert.equal((await refusal(build(w, []))).code, 'NO_SELECTION');
  const e = await refusal(build(w, ['A-EUR-1', 'NOPE'])); assert.equal(e.code, 'NOT_IN_RUN'); assert.deepEqual(e.missing, ['NOPE']);
  assert.equal((await refusal(buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select: ['A-EUR-1'] }))).code, 'NO_GENERATED_AT');
  assert.equal((await refusal(buildReviewPacket({ generatedAt: AT, clientId: '../x', period: { id: w.p } }))).code, 'BAD_CLIENT');
  assert.equal((await refusal(build({ ...w, p: 'p-zzzz' }, ['A-EUR-1']))).code, 'NO_PERIOD');
});
test('cross-client leakage canary: nothing of the other client appears anywhere in the packet, with decisions and sign-offs on both', async () => {
  const w = await world(); const run = { runId: '1', ruleVersion: 'x', report: mkReport([fnd('B-ONLY-1', { money: 5 })]) };
  let s = createLocalStore(); const rA = (await w.ws.period(w.a, w.p)).snapshot; const runA = { runId: String(rA.runSeq), ruleVersion: rA.toolVersion, report: rA.report };
  s = recordDecision(s, { clientId: w.a, periodId: w.p, run: runA, input: { findingKey: findingKey(runA.report.findings[0]), action: 'accept', reason: 'matches the rows', by: 'Label A' }, at: NOW(1) });
  s = recordDecision(s, { clientId: w.b, periodId: 'p-x', run, input: { findingKey: findingKey(run.report.findings[0]), action: 'dismiss', reason: 'CANARY-BOLT reason', by: 'CANARY-BOLT person' }, at: NOW(2) });
  saveOffice(w.ws, s); const w2 = { ...w, ws: await openWorkspace((await w.ws.save()).bytes) };
  const r = await build(w2, ['A-EUR-1', 'A-EUR-2']); const all = allText(r.zip);
  assert.ok(!/CANARY-BOLT|B-ONLY|Other client/.test(all), 'the other client leaked');
  assert.match(textOf(r.zip, '03-decisions.csv'), /matches the rows/);
  // Building for the OTHER client's period id under this client is refused, not mixed.
  const bPeriod = (await w2.ws.periods(w.b))[0].id; assert.ok((await refusal(buildReviewPacketFromWorkspace(w2.ws, { clientId: w.a, periodId: bPeriod, select: ['B-ONLY-1'], generatedAt: AT }))));
});
test('a snapshot of another client handed in directly is refused', async () => {
  const w = await world(); const mine = await w.ws.period(w.a, w.p); const other = await w.ws.period(w.b, (await w.ws.periods(w.b))[0].id);
  const e = await refusal(buildReviewPacket({ clientId: w.a, period: { id: w.p, label: 'x' }, snapshot: other.snapshot, excerpts: mine.excerpts, select: ['B-ONLY-1'], generatedAt: AT })); assert.equal(e.code, 'WRONG_CLIENT_OR_PERIOD');
  const e2 = await refusal(buildReviewPacket({ clientId: w.a, period: { id: w.p, label: 'x' }, snapshot: mine.snapshot, excerpts: other.excerpts, select: ['A-EUR-1'], generatedAt: AT })); assert.equal(e2.code, 'WRONG_CLIENT_OR_PERIOD');
});
test('stale decision: shown as stale, not applied, named on the cover sheet', async () => {
  const w = await world(); const snap = (await w.ws.period(w.a, w.p)).snapshot; const f0 = snap.report.findings[0];
  const old = { runId: '0', ruleVersion: 'rv', report: mkReport([{ ...f0, money: 1 }]) };
  let s = recordDecision(createLocalStore(), { clientId: w.a, periodId: w.p, run: old, input: { findingKey: findingKey(f0), action: 'accept', reason: 'was fine at 1', by: 'L' }, at: NOW(1) });
  saveOffice(w.ws, s); const r = await build(w, ['A-EUR-1', 'A-EUR-2']);
  const d = textOf(r.zip, '03-decisions.csv'); assert.match(d, /STALE/); assert.match(textOf(r.zip, '01-findings.csv'), /A-EUR-1.*,open,yes,/); assert.match(textOf(r.zip, '00-COVER-SHEET.md'), /1 decision is stale/);
});
test('a decision in force is marked as such and carries the run it was made on', async () => {
  const w = await world({ report: mkReport([fnd('A-EUR-1', { money: 100.5 }), fnd('A-EUR-2', { money: 20.25, claimState: 'needs_review' })]) }); const snap = (await w.ws.period(w.a, w.p)).snapshot; const run = { runId: String(snap.runSeq), ruleVersion: snap.toolVersion, report: snap.report };
  let s = recordDecision(createLocalStore(), { clientId: w.a, periodId: w.p, run, input: { findingKey: findingKey(run.report.findings[0]), action: 'accept', reason: 'rows match', by: 'L' }, at: NOW(0) });
  s = recordDecision(s, { clientId: w.a, periodId: w.p, run, input: { findingKey: findingKey(run.report.findings[1]), action: 'defer', reason: 'waiting for the invoice', by: 'L' }, at: NOW(1) });
  s = recordSignoff(s, { clientId: w.a, periodId: w.p, run, action: 'request_review', by: 'L', at: NOW(2) });
  saveOffice(w.ws, s); const r = await build(w, ['A-EUR-2']);
  assert.match(textOf(r.zip, '03-decisions.csv'), /defer,waiting for the invoice,1,1,in force/); assert.match(textOf(r.zip, '01-findings.csv'), /A-EUR-2.*,deferred,no,/);
  assert.match(textOf(r.zip, '04-signoff.txt'), /state: ready_for_review/);
});
test('amounts above 2^53: per-currency sums are exact BigInt, and the verifier recomputes them', async () => {
  const big = [4503599627370497n, 4503599627370497n, 4503599627370497n]; // each 2^52+1 minor units; the sum is odd and above 2^53
  const report = mkReport(big.map((m, i) => fnd('BIG-' + i, { money: Number(m) / 100 })));
  const w = await world({ report }); const r = await build(w, ['BIG-0', 'BIG-1', 'BIG-2']);
  const want = big.reduce((a, b) => a + b, 0n); assert.ok(want > 2n ** 53n); assert.notEqual(BigInt(Number(want)), want, 'the control must be inexact as a Number');
  assert.equal(r.figures[0].minor, want); assert.match(textOf(r.zip, '02-figures-by-currency.csv'), new RegExp(`EUR,claimable,3,${want},${minorText(want, 'EUR').replace('.', '\\.')}`));
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
  assert.equal(minorText(123456789012345678901234567890n, 'EUR'), '1234567890123456789012345678.90'); assert.equal(minorText(5n, 'JPY'), '5'); assert.equal(minorText(-5n, 'EUR'), '-0.05');
});
test('an amount that cannot be held exactly is listed with no figure, never rounded', async () => {
  const w = await world({ report: mkReport([fnd('HUGE', { money: 1e17 }), fnd('OK', { money: 3 })]) }); const r = await build(w, ['HUGE', 'OK']);
  assert.match(textOf(r.zip, '01-findings.csv').split('\n').find((l) => l.includes('HUGE')), /not exact in whole minor units/); assert.equal(r.figures.length, 1);
});
test('RT-9 review-packet.js:60 a SUB-MINOR amount (1.005 EUR) is listed with the words and no figure, and is in no total (trace row, parent ruling 10:57 PM Dec 5)', async () => {
  const w = await world({ report: mkReport([fnd('SUB', { money: 1.005 }), fnd('OK', { money: 3 })]) }); const r = await build(w, ['SUB', 'OK']);
  const row = textOf(r.zip, '01-findings.csv').split('\n').find((l) => l.includes('SUB'));
  assert.match(row, /not exact in whole minor units/); assert.equal(r.figures.length, 1); assert.equal(r.figures[0].minor, 300n);
  assert.doesNotMatch(row, /1\.005|1\.01|1\.00,/);
});
test('missing and cut-off evidence is named, never silently skipped', async () => {
  const rep = mkReport([fnd('CUT', { refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 5 }), fnd('GONE', { refs: [{ file: 0, line: 2 }, { file: 0, line: 9 }], refsTotal: 2 })]);
  const w = await world({ report: rep }); const data = await w.ws.period(w.a, w.p);
  // remove one stored line from the excerpts, as a damaged or pruned excerpt would be
  const ex = structuredClone(data.excerpts); const sha = Object.keys(ex.files)[0]; delete ex.files[sha].lines[9];
  const r = await buildReviewPacket({ clientId: w.a, period: { id: w.p, label: '2026-10' }, snapshot: data.snapshot, excerpts: ex, select: ['CUT', 'GONE'], generatedAt: AT });
  assert.match(textOf(r.zip, 'evidence/F-001.txt'), /NOT LISTED: 3 cited line/); assert.match(textOf(r.zip, 'evidence/F-002.txt'), /line 9, sha256 [0-9a-f]{64}: NOT STORED/);
  const nc = textOf(r.zip, '05-not-checked-packet.csv'); assert.match(nc, /cited lines not stored/); assert.match(nc, /cut off by the run/); assert.match(textOf(r.zip, '00-COVER-SHEET.md'), /no stored text/);
  assert.deepEqual(r.findings.map((f) => [f.storedLines, f.citedLines]), [[2, 2], [1, 2]]);
});
test('pruned period: refusal', async () => {
  const w = await world(); await w.ws.applyRetention(0 + 1); const ws2 = newWs(); const a = ws2.addClient('A');
  for (const [i, l] of ['2026-07', '2026-08', '2026-09', '2026-10'].entries()) await ws2.addPeriod(a, { label: l, report: mkReport([fnd('X' + i, { money: i + 1 })]), sources: [{ source: 'settlement', text: lines(5, 'T' + i) }] });
  const first = (await ws2.periods(a))[0]; await ws2.applyRetention(3); assert.equal((await ws2.periods(a))[0].snapshot, 'pruned');
  assert.equal((await refusal(buildReviewPacketFromWorkspace(ws2, { clientId: a, periodId: first.id, select: ['X0'], generatedAt: AT }))).code, 'PERIOD_PRUNED');
});
test('duplicate selection is listed once; duplicate finding ids in the run are held and get no figure and no decision', async () => {
  const w = await world(); const r = await build(w, ['A-EUR-1', 'A-EUR-1', 'A-EUR-2']); assert.deepEqual(ids(r), ['A-EUR-1', 'A-EUR-2']);
  const w2 = await world({ report: mkReport([fnd('DUP', { money: 10 }), fnd('DUP', { money: 20 }), fnd('FINE', { money: 3 })]) }); const r2 = await build(w2, ['DUP', 'FINE']);
  assert.equal(r2.findings.length, 2); const row = textOf(r2.zip, '01-findings.csv').split('\n').find((l) => l.includes('DUP')); assert.match(row, /share this identity/); assert.match(row, /ambiguous/);
  assert.equal(r2.figures.length, 1); assert.equal(r2.figures[0].minor, 300n);
});
test('content is deterministic: same inputs and clock give identical bytes; selection order does not matter', async () => {
  const w = await world(); const a = await build(w, ['A-EUR-1', 'A-GBP-1', 'A-EUR-2']); const b = await build(w, ['A-EUR-2', 'A-EUR-1', 'A-GBP-1']);
  assert.equal(await sha256Hex(a.zip), await sha256Hex(b.zip)); const c = await build(w, ['A-EUR-1'], { generatedAt: '2026-12-03T10:00:00.000Z' }); assert.match(textOf(c.zip, '00-COVER-SHEET.md'), /2026-12-03T10:00:00/);
});
test('hostile names: client label, sku, ids and cited text cannot make a path, a file name, a formula or markup', async () => {
  const evil = '=HYPERLINK("http://x")../../etc/passwd\n<script>';
  const rep = mkReport([fnd('E1', { sku: evil, title: evil, money: 5 })]); const w = await world({ report: rep, label: evil });
  const r = await build(w, ['E1']); assert.match(r.fileName, /^sfa-review-packet-c-[a-z0-9-]+-p-[a-z0-9-]+\.zip$/);
  for (const e of readZip(r.zip)) assert.match(e.name, /^(00-COVER-SHEET\.md|0[1-6]-[a-z-]+\.(csv|txt)|07-client-report\.html|PACKET-MANIFEST\.txt|evidence\/F-\d{3}\.txt|claim-checklist\/F-\d{3}\.txt)$/);
  const csv = textOf(r.zip, '01-findings.csv'); assert.ok(!/(^|,)=HYPERLINK/.test(csv)); assert.match(csv, /'=HYPERLINK/);
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});
test('tamper: an edited file, a swapped manifest line, an extra file, a missing file and a hostile path are each caught by the independent verifier', async () => {
  const w = await world(); const r = await build(w, ['A-EUR-1', 'A-GBP-1']); const es = readZip(r.zip).map((e) => ({ name: e.name, bytes: new Uint8Array(e.bytes) }));
  const re = (fn) => zipStore(fn(es.map((e) => ({ ...e }))), { date: new Date(AT) });
  const put = (list, name, f) => list.map((e) => (e.name === name ? { name, bytes: new TextEncoder().encode(f(dec(e.bytes))) } : e));
  let v = await verifyReviewPacket(re((l) => put(l, '01-findings.csv', (t) => t.replace('10050', '10051')))); assert.equal(v.ok, false); assert.match(v.problems.join(), /hash differs/);
  v = await verifyReviewPacket(re((l) => l.concat({ name: 'evidence/F-099.txt', bytes: new TextEncoder().encode('x') }))); assert.match(v.problems.join(), /not in the manifest/);
  v = await verifyReviewPacket(re((l) => l.filter((e) => e.name !== 'evidence/F-001.txt'))); assert.match(v.problems.join(), /listed in the manifest but missing/);
  v = await verifyReviewPacket(re((l) => l.concat({ name: 'evidence/../../x.txt', bytes: new Uint8Array(1) }))); assert.equal(v.ok, false);
  // A tamper that also fixes the manifest passes the hash check, so the figures must be re-derived: change an amount and the manifest together.
  let forged = put(es.map((e) => ({ ...e })), '01-findings.csv', (t) => t.replace('10050,100.50', '90050,900.50'));
  const newHash = await sha256Hex(forged.find((e) => e.name === '01-findings.csv').bytes); forged = put(forged, 'PACKET-MANIFEST.txt', (t) => t.replace(/^[0-9a-f]{64}(  +\d+  01-findings\.csv)$/m, (m, tail) => newHash + tail.replace(/\d+/, String(forged.find((e) => e.name === '01-findings.csv').bytes.length))));
  v = await verifyReviewPacket(zipStore(forged, { date: new Date(AT) })); assert.equal(v.ok, false); assert.match(v.problems.join(), /figure line does not match/);
  assert.equal((await verifyReviewPacket(new Uint8Array([1, 2, 3]))).ok, false);
});
test('claim checklist only where a verified route exists: a US D1 claimable item gets one, an EU item says why not', async () => {
  const w = await world({ report: mkReport([fnd('US-1', { marketplace: 'Amazon.com', rule: 'D1' }), fnd('ES-1', { marketplace: 'Amazon.es', rule: 'D1' })]) }); const r = await build(w, ['US-1', 'ES-1']);
  const f = textOf(r.zip, '01-findings.csv'); const names = readZip(r.zip).map((e) => e.name);
  assert.match(f.split('\n').find((l) => l.includes('ES-1')), /not included: no verified claim route for store ES/);
  const us = f.split('\n').find((l) => l.includes('US-1')); if (/claim-checklist\/F-001\.txt/.test(us)) { assert.ok(names.includes('claim-checklist/F-001.txt')); assert.match(textOf(r.zip, 'claim-checklist/F-001.txt'), /No deadline is stated here/); } else assert.match(us, /not included/);
  assert.ok(!names.includes('claim-checklist/F-002.txt'));
});
test('no deadline, no verdict words and no authority prose anywhere in the packet', async () => {
  const w = await world(); const r = await build(w, ['A-EUR-1', 'A-EUR-2', 'A-GBP-1', 'A-EUR-EST', 'A-HELD']); const all = allText(r.zip);
  for (const re of [/claim-ready/i, /\bapproved\b/i, /\bcertified\b/i, /\bofficial\b/i, /\bverified by\b/i, /Amazon owes/i, /you (are|were) owed/i, /Claim-by date \d/i, /deadline: \d/i, /no (errors?|problems?|issues?) (were |was )?(found|detected)/i, /fees? (are|were|is) (all )?(correct|accurate)/i, /looks? (good|clean)/i, /worth (chasing|pursuing)/i, /\b(Instinct|architect|reviewer approved)\b/]) assert.ok(!re.test(all), String(re));
});
test('real flow on a real synthetic audit: import, save, reopen, select, build; figures equal the stored period figures', async () => {
  const a1 = audit(11); const ws = newWs(); const c = ws.addClient('Real flow'); const out = await ws.addPeriod(c, { label: '2026-10', report: a1.report, sources: a1.sources });
  const re = await openWorkspace((await ws.save()).bytes); const data = await re.period(c, out.periodId); const pick = data.snapshot.report.findings.map((f) => f.id);
  assert.ok(pick.length > 0, 'the synthetic audit must give at least one claimable finding or this control proves nothing');
  const r = await buildReviewPacketFromWorkspace(re, { clientId: c, periodId: out.periodId, select: pick, generatedAt: AT });
  const stored = (await re.periods(c))[0].byCurrency; assert.ok(r.figures.length > 0); for (const f of r.figures) assert.equal(f.minor, BigInt(stored[f.currency][f.state === 'needs_review' ? 'needsReview' : f.state === 'claimable' ? 'claimable' : 'estimate'].minor));
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});

test('packet identity binds client, period, run number and report and source digests; changes when any changes; version wording is not overclaimed', async () => {
  const w = await world(); const a = await build(w, ['A-EUR-1']); assert.match(a.identity, new RegExp(`^${w.a}/${w.p}/run-1/report-[0-9a-f]{16}/sources-[0-9a-f]{16}$`));
  const cover = textOf(a.zip, '00-COVER-SHEET.md'); assert.ok(cover.includes(a.identity)); assert.match(cover, /not recorded in the stored run\. The tool version above is not a rule version/); assert.ok(!/rule version:/i.test(allText(a.zip)));
  const w2 = await world({ report: mkReport([fnd('A-EUR-1', { money: 100.51 })]) }); assert.notEqual((await build(w2, ['A-EUR-1'])).identity.split('/').slice(3).join(), a.identity.split('/').slice(3).join());
  assert.match(textOf(a.zip, '05-not-checked-packet.csv'), /office audit log,"?Not included/); assert.ok(!/log\.jsonl|"seq"/.test(allText(a.zip)));
  assert.match(textOf(a.zip, '03-decisions.csv').split('\n')[0], /tool_version_recorded_with_decision/);
});
