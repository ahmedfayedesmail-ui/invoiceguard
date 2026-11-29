// Multi-currency totals in minor units, and finding ids stable under upload order. SYNTHETIC data (generator by the QA reviewer, vendored).
import test from 'node:test';
import assert from 'node:assert/strict';
import { tsv, run, rep } from './redteam/gen.mjs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';

const file = (cur, a, b, sid, sku = 'AAA', start = 0) => tsv(run([...rep(a, 5), ...rep(b, 5)], sku, start, 1), { cur, sid, mk: cur === 'JPY' ? 'Amazon.co.jp' : cur === 'KWD' ? 'Amazon.ae' : 'Amazon.es' });
const D1 = (r, cur) => r.findings.filter((f) => f.rule === 'D1' && f.currency === cur);

test('JPY (0 decimals) total is an integer number of yen', () => {
  const r = runAudit({ settlements: [file('JPY', 300, 350, '1')] });
  assert.equal(D1(r, 'JPY')[0].money, 250); assert.equal(r.totalsByCurrency.JPY, 250); assert.equal(r.totals.byCurrency.JPY.claimable.ready.money + r.totals.byCurrency.JPY.claimable.blocked.money, 250);
});
test('KWD (3 decimals) keeps three decimals', () => {
  const r = runAudit({ settlements: [file('KWD', 3, 3.5, '2')] });
  assert.equal(r.totalsByCurrency.KWD, 2.5); assert.equal(r.totals.byCurrency.KWD.claimable.ready.money, 2.5);
});
test('mixed currencies are never added: one total per currency, each equal to its own findings', () => {
  const r = runAudit({ settlements: [file('EUR', 3, 3.5, '3', 'EU1'), file('JPY', 300, 350, '4', 'JP1', 100), file('KWD', 3, 3.5, '5', 'KW1', 200)] });
  assert.deepEqual(Object.keys(r.totalsByCurrency).sort(), ['EUR', 'JPY', 'KWD']);
  assert.equal(r.totalsByCurrency.EUR, 2.5); assert.equal(r.totalsByCurrency.JPY, 250); assert.equal(r.totalsByCurrency.KWD, 2.5);
  assert.ok(r.health.notes.some((x) => /never added across currencies/.test(x)));
});
test('finding ids are unique and do not depend on upload order or row order', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'fee_step', sku: 'SYN-SKU-003', day: 22, newFee: 1300 }, { kind: 'dup_line', sku: 'SYN-SKU-001', day: 10 }] });
  const a = runAudit({ settlements: g.files, declared: g.declared });
  const b = runAudit({ settlements: [...g.files].reverse(), declared: g.declared });
  const ids = (r) => r.findings.map((f) => f.id);
  assert.equal(new Set(ids(a)).size, ids(a).length, 'ids must be unique');
  assert.deepEqual([...ids(a)].sort(), [...ids(b)].sort());
  const key = (r) => r.findings.map((f) => [f.id, f.firstDay, f.money, f.claimState].join('|')).sort();
  assert.deepEqual(key(a), key(b));
});
