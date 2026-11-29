// Integration Lead: the pipeline property. Engine output goes straight through gate, report, bundle and the page model, on several synthetic
// scenarios, with no hand-built report in between. Each module has its own suite; this test fails when the pieces stop fitting together
// (the defect class where the gate and the report module emitted and read different shapes and no audit ever built a bundle).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit, validateReport } from '../../src/index.js';
import * as R from '../../src/report/index.js';
import { summarise, isLegacyReport } from '../../web/ui/model.js';

const AT = '2026-11-29T05:00:00.000Z';
const SCENARIOS = {
  fee_step: { seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] },
  dup_line: { seed: 7, periodDays: 28, faults: [{ kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] },
  clean: { seed: 3, periodDays: 28, faults: [] },
  usd_dot: { seed: 11, periodDays: 28, currency: 'USD', faults: [{ kind: 'fee_step', sku: 'SYN-SKU-003', day: 10, newFee: 900 }] },
};
const bookOf = (files) => new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })));

for (const [name, spec] of Object.entries(SCENARIOS)) {
  test(`PIPE ${name}: engine -> contract -> bundle -> zip -> report.json -> page model, with the same money at every hop`, async () => {
    const g = generate(spec);
    const report = runAudit({ settlements: g.files });
    assert.equal(report.ok, true, 'the engine refused a clean synthetic file: ' + JSON.stringify(report.error ?? report.errors ?? '').slice(0, 200));
    assert.deepEqual(validateReport(report), [], 'engine output fails its own contract');
    const b = await R.buildBundle(report, { book: bookOf(g.files), generatedAt: AT });
    const names = R.readZip(b.zip).map((e) => e.name);
    for (const n of ['findings.csv', 'report.json', 'report.md', 'MANIFEST.txt']) assert.ok(names.includes(n), `bundle is missing ${n}: ${names.join(',')}`);
    const zipEntries = R.readZip(b.zip); const json = JSON.parse(new TextDecoder().decode(zipEntries.find((e) => e.name === 'report.json').bytes));
    assert.equal(json.findings.length, report.findings.length, 'report.json has a different number of findings than the engine report');
    const csv = new TextDecoder().decode(zipEntries.find((e) => e.name === 'findings.csv').bytes);
    for (const f of report.findings) assert.ok(csv.includes(String(f.id ?? f.ref ?? f.rule)), 'a finding is missing from findings.csv: ' + (f.id ?? f.rule));
    // the money on the page equals the money in the export, per currency (confirmed/claimable only; estimates never in totals)
    const sum = summarise(report); const exported = json.totals?.byCurrency ?? json.totalsByCurrency ?? {};
    assert.ok(Object.keys(exported).length || !report.findings.length, 'report.json carries no totals at all');
    if (!sum.legacy) for (const [cur, v] of Object.entries(sum.tiers.confirmed.money ?? {})) {
      const e = exported[cur]; const em = e?.claimable?.money ?? e?.claimable ?? e;
      assert.equal(Number(em), Number(v), `page and export disagree on claimable money in ${cur}`);
    }
  });
  // isLegacyReport has two halves: totals.byCurrency missing, or any finding without a claimState. Which half is live depends on the
  // scenario: a report with no findings satisfies [].every(...) vacuously, so only the totals half can fail there. The assertion below
  // makes that explicit - if this scenario ever gains a finding it starts covering both halves, and the assertion fails so the comment
  // cannot quietly become wrong.
  test(`PIPE-V2 ${name}: the engine emits the v2 shape (claimState on every finding, totals.byCurrency) so the page is not in legacy mode`, () => {
    const report = runAudit({ settlements: generate(spec).files });
    assert.equal(isLegacyReport(report), false, 'the page would treat the engine output as a legacy report');
    if (name === 'clean') assert.equal(report.findings.length, 0, 'the clean scenario is the no-findings case, so it covers the totals.byCurrency half only; the claimState half is covered by the scenarios that produce findings');
  });
}
