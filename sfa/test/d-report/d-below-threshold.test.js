// Workstream D: coverage.belowThreshold is printed as a count line and touches no finding, total, route or claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageLines } from '../../src/report/coverage.js';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';

const bt = { byCurrency: { EUR: { series: 3 }, USD: { series: 1 } }, unknownCurrencySeries: 2, thresholds: { percent: 5, amount: 0.1 }, note: 'Counted here and never flagged.' };
test('belowThreshold prints as one plain count line, with counts per currency and the engine note', () => {
  const L = coverageLines({ coverage: { filesRead: 1, rowsRead: 5, belowThreshold: bt } }, null);
  const line = L.find((l) => l.includes('below the step threshold'));
  assert.ok(line, 'no line for belowThreshold');
  assert.match(line, /6 series \(EUR 3, USD 1, currency not readable 2\)/);
  assert.match(line, /Counted here and never flagged\./);
  assert.ok(!/claim|route|Seller Support/i.test(line), 'the line touches claims');
});
test('no line when nothing is below the threshold or the field is absent or malformed', () => {
  for (const b of [undefined, null, 'x', { byCurrency: {}, unknownCurrencySeries: 0 }, { byCurrency: { eur: { series: 2 }, EUR: { series: -1 } } }]) assert.ok(!coverageLines({ coverage: { filesRead: 1, belowThreshold: b } }, null).some((l) => l.includes('below the step threshold')), JSON.stringify(b));
});
test('adding belowThreshold changes no finding, total or route file in the bundle', async () => {
  const base = fixture({});
  const run = async (cov) => readZip((await buildBundle({ ...base.report, coverage: cov }, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const cov = { filesRead: 1, rowsRead: 5 };
  const a = await run(cov); const b = await run({ ...cov, belowThreshold: bt });
  assert.deepEqual(a.map((e) => e.name), b.map((e) => e.name));
  for (const n of ['findings.csv', 'next-steps.csv']) assert.equal(new TextDecoder().decode(a.find((e) => e.name === n).bytes), new TextDecoder().decode(b.find((e) => e.name === n).bytes), `${n} changed`);
  const j = (x) => JSON.parse(new TextDecoder().decode(x.find((e) => e.name === 'report.json').bytes));
  assert.deepEqual(j(a).totals, j(b).totals);
  assert.ok(new TextDecoder().decode(b.find((e) => e.name === 'report.md').bytes).includes('below the step threshold'), 'the line is missing from report.md');
});
