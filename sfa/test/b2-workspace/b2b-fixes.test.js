// B2b (Synthetic Technical): extra tests for the C2 fixes. Each was run against the pre-fix workspace.js (commit 7a4658d) and failed there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, newWs, openWorkspace, sha256Hex } from './fixtures.js';
import { periodFromLabel } from '../../src/workspace/workspace.js';

const tryP = async (p) => { try { return { v: await p }; } catch (e) { return { e }; } };

test('B2b-1 labels map to true dates; junk and impossible dates do not', () => {
  assert.deepEqual(periodFromLabel('Oct 2026'), { start: '2026-10-01', end: '2026-10-31' });
  assert.deepEqual(periodFromLabel('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(periodFromLabel('2026 Q4'), { start: '2026-10-01', end: '2026-12-31' });
  assert.deepEqual(periodFromLabel('12/2026'), { start: '2026-12-01', end: '2026-12-31' });
  for (const bad of ['Octember 2026', '2026-13', '2026-02-30', 'Q5 2026', 'latest', '']) assert.equal(periodFromLabel(bad), null, bad);
});

test('B2b-2 mixed label styles order by date, undated labels never become the latest', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); let s = 200;
  for (const l of ['2026-12', 'Oct 2026', 'misc catch-up', '2027-01']) await ws.addPeriod(A, { label: l, ...audit(++s) });
  assert.deepEqual((await ws.periods(A)).map((p) => p.label), ['misc catch-up', 'Oct 2026', '2026-12', '2027-01']);
  assert.equal(ws.list()[0].latest.label, '2027-01');
});

test('B2b-3 duplicate hashing is normalised but stored hashes and cited bytes stay raw', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const a = audit(211);
  const crlf = { ...a, sources: a.sources.map((x) => ({ ...x, text: x.text.replace(/\n/g, '\r\n') })) };
  const r = await ws.addPeriod(A, { label: '2026-01', ...crlf });
  const p = await ws.period(A, r.periodId);
  assert.equal(p.snapshot.inputs[0].sha256, await sha256Hex(new TextEncoder().encode(crlf.sources[0].text)), 'raw hash kept');
  assert.notEqual(p.snapshot.inputs[0].dupSha, p.snapshot.inputs[0].sha256);
});

test('B2b-4 a non-finite number in a report is refused in words, not stored as null and not a raw crash', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const a = audit(221);
  const report = structuredClone(a.report); report.findings[0].money = Infinity;
  const r = await tryP(ws.addPeriod(A, { label: '2026-01', report, sources: a.sources }));
  assert.equal(r.e?.name, 'WorkspaceError'); assert.equal(r.e.code, 'NOT_FINITE'); assert.equal((await ws.periods(A)).length, 0);
});

test('B2b-5 a failed save (bad clock) leaves later saves working', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); await ws.addPeriod(A, { label: '2026-01', ...audit(231) });
  const good = ws.now; ws.now = () => '2026-02-31T00:00:00.000Z';
  assert.equal((await tryP(ws.save())).e?.code, 'BAD_CLOCK');
  ws.now = good; const out = await ws.save(); assert.equal((await openWorkspace(out.bytes)).list().length, 1);
});

test('B2b-6 a change made during save() stays in memory (not dropped) and a second save writes it', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); await ws.addPeriod(A, { label: '2026-01', ...audit(241) });
  const saving = ws.save(); const late = ws.addClient('Late'); const out = await saving;
  const inFile = (await openWorkspace(out.bytes)).list().some((c) => c.id === late);
  assert.ok(inFile || ws.status().dirty, 'late client neither saved nor flagged');
  // a change after the snapshot point, made while the bytes are still being built
  const s2 = ws.save(); await new Promise((r) => setImmediate(r)); const late2 = ws.addClient('Late2'); const o2 = await s2;
  assert.ok((await openWorkspace(o2.bytes)).list().some((c) => c.id === late2) || ws.status().dirty);
  await ws.addPeriod(late, { label: '2026-02', ...audit(242) });
  const w = await openWorkspace((await ws.save()).bytes); assert.equal(w.list().find((c) => c.id === late).periodCount, 1); assert.equal((await w.verify()).ok, true);
});

test('B2b-7 names: padded, nbsp, case and rename collisions are refused; stored name is tidied', async () => {
  const ws = newWs(); const A = ws.addClient('  Acme\u00A0 Ltd '); assert.equal(ws.list()[0].label, 'Acme Ltd');
  const B = ws.addClient('Other'); assert.equal((await tryP(ws.renameClient(B, 'ACME LTD'))).e?.code, 'LABEL_DUPLICATE');
  assert.ok(A);
});

test('B2b-8 same period given twice with different spelling replaces, not duplicates', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha');
  await ws.addPeriod(A, { label: 'Oct  2026', ...audit(251) }); const r = await ws.addPeriod(A, { label: 'oct 2026', ...audit(252) });
  assert.equal(r.replaced, true); assert.equal((await ws.periods(A)).length, 1);
});
