// OPEN BUGS. These tests state the correct behaviour and FAIL today because of known engine bugs (see test/harness/bugs.json).
// The runner expects every test in *.open.test.js to fail. When one starts passing, the runner fails with "FIXED: move this test into the main layer".
// Do not delete a test here to make a run green. Fix the engine, then promote the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUTATIONS, scenarioFor, invariants, runAudit, RUNS, BASE_SEED } from '../harness/lib.js';
import { evidencePack } from '../../../src/export.js';

const seeds = Array.from({ length: RUNS }, (_, i) => BASE_SEED + i);
test('B1 no estimate enters a claimable total: D4 is labelled "estimate-based" and must not be claimable or summed', () => {
  for (const s of seeds) { const { input } = scenarioFor(s); const r = runAudit(input); const v = invariants(r, input, { open: true }).filter((x) => x.startsWith('I10')); assert.deepEqual(v, [], `[seed ${s}] ${v.slice(0, 3).join(' | ')}`); }
});
test('B2 every finding cites rows that exist: when a finding spans several files, each ref carries the file the row is really in', () => {
  for (const s of seeds) { const { input } = scenarioFor(s); const r = runAudit(input); const v = invariants(r, input, { open: true }).filter((x) => x.startsWith('I7')); assert.deepEqual(v, [], `[seed ${s}] ${v.slice(0, 3).join(' | ')}`); }
});
test('B3 file order does not change findings: uploading the same settlements newest-first gives the same finding ids (D6 first day depends on file order today)', () => {
  let tested = 0;
  for (const s of seeds) { const { input } = scenarioFor(s); if (input.settlements.length < 2) continue; const a = runAudit(input), b = runAudit({ ...input, settlements: [...input.settlements].reverse() });
    const key = (r) => r.findings.map((f) => `${f.id}|${f.money}|${f.claimable}`).sort(); assert.deepEqual(key(b), key(a), `[seed ${s}] reversed upload order changed findings`); tested++; }
  assert.ok(tested > 0);
});
test('B4 row references stay physical line numbers when the file has Windows line endings (CRLF) and a BOM', () => {
  let tested = 0;
  for (const s of seeds.slice(0, 60)) { const { input } = scenarioFor(s); const files = input.settlements.map((t) => MUTATIONS.crlfAndBom(t)); const inp = { ...input, settlements: files }; const r = runAudit(inp);
    const v = invariants(r, inp).filter((x) => x.startsWith('I7s') || x.startsWith('I7bs')); assert.deepEqual(v, [], `[seed ${s}] ${v.slice(0, 2).join(' | ')}`); tested++; }
  assert.ok(tested > 0);
});
test('B5 a settlement file with no transaction-type (or order-id) column is held, or at least never raises the claimable total: without them refunds cannot be told from orders', () => {
  let tested = 0;
  for (const s of seeds.slice(0, 40)) { const { input } = scenarioFor(s); const base = runAudit(input).totalsByCurrency.EUR ?? 0;
    for (const col of ['transaction-type', 'order-id']) { const files = input.settlements.map((t) => { const h = t.split('\n')[0].split('\t'); const k = h.indexOf(col); return t.split('\n').map((l) => l.split('\t').filter((_, i) => i !== k).join('\t')).join('\n'); });
      const r = runAudit({ ...input, settlements: files }); const now = r.totalsByCurrency?.EUR ?? 0;
      assert.ok(r.ok === false || r.reliable === false || now <= base + 0.01, `[seed ${s}] without ${col} the report is "reliable" and claims ${now} instead of ${base}`); tested++; } }
  assert.ok(tested > 0);
});
test('B6 the case text never prints "Calculated difference" for a finding that is not claimable (listing-only D7, estimate D4/D9, held files)', () => {
  let n = 0;
  for (const s of seeds.slice(0, 60)) { const { input } = scenarioFor(s); const r = runAudit(input);
    for (const f of r.findings) { if (f.claimable || f.money == null) continue; n++; const t = evidencePack(r, f, input.settlements).text; assert.ok(!/Calculated difference/.test(t), `[seed ${s}] ${f.id} (claimable=${f.claimable}) prints a calculated difference`); } }
  assert.ok(n > 0, 'no non-claimable finding with a money figure was generated');
});
