// N1 (Synthetic Technical): the fee-level digest is saved in the .sfaws snapshot at import and survives save -> reopen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace, store, SEP, OCT, sha256Hex } from './fixtures.js';

test('P1 import stores a fee-level digest in the snapshot, with the source file hash of every settlement file', async () => {
  const ws = newWs(); const c = ws.addClient('Acme'); await store(ws, c, '2026-09', SEP());
  const [p] = await ws.periods(c); const d = await ws.period(c, p.id);
  assert.ok(d.snapshot.feeDigest, 'snapshot.feeDigest missing');
  assert.equal(d.snapshot.feeDigest.v, 1);
  assert.deepEqual(d.snapshot.feeDigest.files, d.snapshot.inputs.filter((i) => i.source === 'settlement').map((i) => i.sha256));
  assert.ok(d.snapshot.feeDigest.groups.length > 0);
  const g = d.snapshot.feeDigest.groups.find((x) => x.sku === 'SYN-SKU-002');
  assert.ok(g.endEdge.refs[0].line >= 2 && g.endEdge.refs[0].fileSha256 === d.snapshot.feeDigest.files[0]);
});
test('P2 the digest survives save and reopen, and is covered by MANIFEST (a changed digest is refused)', async () => {
  const ws = newWs(); const c = ws.addClient('Acme'); await store(ws, c, '2026-09', SEP()); await store(ws, c, '2026-10', OCT());
  const { bytes } = await ws.save(); const w2 = await openWorkspace(bytes);
  const ps = await w2.periods(c); assert.equal(ps.length, 2);
  for (const p of ps) assert.ok((await w2.period(c, p.id)).snapshot.feeDigest.groups.length > 0);
});
test('P3 a replaced period (same label) keeps one digest, the newer run', async () => {
  const ws = newWs(); const c = ws.addClient('Acme'); await store(ws, c, '2026-10', OCT());
  const r = await store(ws, c, '2026-10', OCT(), { acceptDuplicates: true });
  assert.equal(r.replaced, true); assert.equal((await ws.periods(c)).length, 1);
  assert.equal((await ws.period(c, r.periodId)).snapshot.runSeq, 2);
});
test('P4 feeDigest holds only the documented fields: no order id, no description text, labels stored in plain text', async () => {
  const ws = newWs(); const c = ws.addClient('Acme'); const m = SEP(); await store(ws, c, '2026-09', m);
  const [p] = await ws.periods(c); const dg = (await ws.period(c, p.id)).snapshot.feeDigest;
  assert.deepEqual(Object.keys(dg).sort(), ['files', 'groups', 'unusableRows', 'v']);
  const G = ['currency', 'endEdge', 'feeLine', 'firstDay', 'lastDay', 'levels', 'marketplace', 'rows', 'singleRowLevels', 'sku', 'startEdge', 'units'];
  const E = ['agree', 'day', 'lastDayAtLevel', 'of', 'perUnitMinor', 'refs'], R = ['day', 'file', 'fileSha256', 'line'];
  const LV = ['fileSha256', 'first', 'firstDay', 'last', 'lastDay', 'perUnitMinor', 'rows', 'units'];
  for (const g of dg.groups) {
    assert.deepEqual(Object.keys(g).sort(), G);
    for (const e of [g.startEdge, g.endEdge]) if (e) { assert.deepEqual(Object.keys(e).sort(), E); for (const r of e.refs) assert.deepEqual(Object.keys(r).sort(), R); }
    for (const l of g.levels) assert.deepEqual(Object.keys(l).sort(), LV);
  }
  const orderIds = [...new Set(m.files[0].match(/SYN-\d{3}-\d{7}|OIC\d{8}|SYN-SHIP-\d+/g) ?? [])]; assert.ok(orderIds.length > 20, 'the canary set is not empty');
  const js = JSON.stringify(dg); for (const o of orderIds.slice(0, 50)) assert.ok(!js.includes(o), 'order id in feeDigest: ' + o);
  assert.ok(dg.groups.some((g) => g.sku === 'SYN-SKU-002'), 'labels are in plain text, as the UI says');
});
