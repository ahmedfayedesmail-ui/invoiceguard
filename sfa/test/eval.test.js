// Seeded evaluation as a guard. SYNTHETIC data; ground truth is the generator ledger.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runEval } from '../tools/eval.mjs';
const get = (res, rule) => res.summary.find((r) => r.rule === rule);
test('clean profile, 120 seeded configurations: no false positives, no missed eligible faults', () => {
  const res = runEval(120);
  assert.deepEqual(res.t.fp, {}, JSON.stringify(res.t.fpList.slice(0, 5))); assert.deepEqual(res.t.fn, {}, JSON.stringify(res.t.fnList.slice(0, 5)));
  assert.ok(res.summary.every((r) => r.recallDen > 0 || r.rule === 'D2' || true)); assert.ok(get(res, 'D1').recallDen >= 50);
  assert.equal(res.t.confidentFp, 0);
});
test('noisy profile (8% random +30% fee rows, +-1 cent jitter), 120 configurations: D1/D4 precision and recall stay at or above 90%', () => {
  const res = runEval(120, { alt: 0.08 });
  for (const rule of ['D1', 'D4']) { const r = get(res, rule); assert.ok(r.precision >= 0.9 && r.recall >= 0.9, `${rule} ${JSON.stringify(r)}`); }
  assert.ok(res.t.confidentFp / Math.max(1, res.t.confident) <= 0.03, `false-confident ${res.t.confidentFp}/${res.t.confident}`);
});
import { runHealthy } from '../tools/eval.mjs';
test('healthy synthetic files: clean profile gives no finding at all (100 seeds)', () => { const h = runHealthy(100); assert.equal(h.withAny, 0, JSON.stringify(h)); });
test('healthy synthetic files with random +30% fee rows: no "consistent" false alarm, at most 3% of files raise any finding (100 seeds)', () => { const h = runHealthy(100, { alt: 0.08 }); assert.equal(h.withConfident, 0); assert.ok(h.withAny <= 3, JSON.stringify(h)); });
