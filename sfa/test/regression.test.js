// Frozen regression corpus (SYNTHETIC). Any change in findings, money, units or row counts must be reviewed on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAudit } from '../src/engine.js';
const corpus = JSON.parse(readFileSync(new URL('../corpus/regression-v1.json', import.meta.url), 'utf8'));
test('corpus is synthetic and non-trivial', () => { assert.ok(corpus.cases.length >= 10); assert.ok(corpus.cases.some((c) => c.expected.length > 0)); assert.ok(corpus.cases.every((c) => c.synthetic)); });
for (const c of corpus.cases) test(`regression seed ${c.seed}: findings unchanged`, () => {
  const r = runAudit(c.input);
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  assert.deepEqual(r.findings.map((f) => ({ id: f.id, rule: f.rule, money: f.money ?? f.estimateMoney, units: f.units, firstDay: f.firstDay, refsTotal: f.refsTotal })).sort(byId), [...c.expected].sort(byId));
});
