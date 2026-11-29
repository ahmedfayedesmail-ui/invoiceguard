// The engine's per-rule limits are printed whole, in order, on the rule's line, and a rule with limits and no flags never reads as clean.
// totals.heldNoCurrency.text is this report's one sentence for money whose currency could not be read; report.md and report.json carry the same text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { reportMarkdown, buildBundle, readZip, resolveTotals, totalsForExport } from '../../src/report/index.js';

const LIMITS = ['A new fee level must last at least 3 rows to count.', 'A change under 5 percent is not treated as a step.', 'Lines with no SKU are not followed.'];
const withCov = (report, flagged) => ({ ...report, coverage: { ...(report.coverage ?? {}), perRule: [{ rule: 'D1', label: 'Per-unit fee changes', ran: true, examined: 10, unit: 'fee lines', flagged, limits: LIMITS }] } });

test('every limit sentence is on the rule line, verbatim and in order, with 0 flagged and with some flagged', () => {
  const { report } = fixture({});
  for (const flagged of [0, 2]) {
    const md = reportMarkdown(withCov(report, flagged));
    const line = md.split('\n').find((l) => /Check ran: D1/.test(l));
    assert.ok(line, 'the rule line exists');
    let at = 0;
    for (const s of LIMITS) { const i = line.indexOf(s, at); assert.ok(i >= 0, `limit not printed in order on the D1 line: ${s}`); at = i + s.length; }
    assert.ok(line.indexOf('Limits of this check') < line.indexOf(LIMITS[0]) && line.indexOf(`${flagged} flagged`) < line.indexOf('Limits of this check'), 'the count comes first and the limits follow on the same line');
  }
  const none = reportMarkdown(withCov(report, 0).coverage ? { ...withCov(report, 0), coverage: { ...withCov(report, 0).coverage, perRule: [{ rule: 'D1', label: 'x', ran: true, examined: 1, unit: 'rows', flagged: 0 }] } } : report);
  assert.ok(!/Limits of this check/.test(none), 'no limits stated, none invented');
});

test('totals.heldNoCurrency.text: count, that a figure exists, that the currency could not be read, that it is in no total; same text in report.md and report.json', async () => {
  const { report, sources } = fixture({});
  const bad = { ...report, findings: [...report.findings, { ...report.findings[0], id: 'held-1', currency: 'eur$', claimState: 'needs_review', claimable: false }], totals: { ...report.totals, heldNoCurrency: { count: 1 } } };
  const t = totalsForExport(resolveTotals(bad)).heldNoCurrency;
  assert.equal(t.count, 1);
  assert.equal(t.text, '1 finding carries a money figure, but its currency could not be read, so that money is in no total.');
  assert.ok(!/claimable|days? left|invalid|code/i.test(t.text));
  const two = totalsForExport(resolveTotals({ ...bad, totals: { ...bad.totals, heldNoCurrency: { count: 2 } } })).heldNoCurrency;
  assert.match(two.text, /^2 findings carry a money figure, but their currencies could not be read/);
  const ents = readZip((await buildBundle(bad, { generatedAt: GEN_AT, sources })).zip);
  const md = new TextDecoder().decode(ents.find((e) => e.name === 'report.md').bytes);
  const json = JSON.parse(new TextDecoder().decode(ents.find((e) => e.name === 'report.json').bytes));
  assert.ok(md.includes(json.totals.heldNoCurrency.text) && json.totals.heldNoCurrency.text.length > 20, 'report.md prints the sentence report.json carries');
  const ok = totalsForExport(resolveTotals(report)).heldNoCurrency;
  assert.deepEqual(ok, { count: 0, text: '' });
});
