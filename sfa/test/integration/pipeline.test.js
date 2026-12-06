// Integration Lead: the pipeline property. Engine output goes straight through gate, report, bundle and the page model, on several synthetic
// scenarios, with no hand-built report in between. Each module has its own suite; this test fails when the pieces stop fitting together
// (the defect class where the gate and the report module emitted and read different shapes and no audit ever built a bundle).
import { keyOf } from '../../src/report/text.js';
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
    // Property: no finding is lost between the engine and the CSV, and the CSV holds nothing the engine did not produce. The CSV shows an engine id only when it is a short plain token;
    // otherwise it shows the generated id finding-<rank>-<hash> and the raw id stays in report.json (src/report/text.js idToken). So the engine id itself is no longer in the CSV; its CSV form is.
    // An excluded finding is a CSV row 'EXCLUDED:<id>' and the rank inside a generated id is the display rank, so compare the id with the prefix and the rank removed (the hash part identifies the finding).
    const norm = (x) => String(x).replace(/^EXCLUDED:/, '').replace(/^finding-\d+-/, 'finding-');
    const csvIds = R.parseCsv(csv).slice(1).map((row) => row[2]).filter(Boolean).filter((x) => !/^TOTAL/i.test(x)).map(norm);
    // The CSV carries finding_key, a salted hash of the finding's identity (text.js keyOf), so the row maps back to the finding without the
    // internal id being rendered anywhere. Changed from idToken when the reference took over finding_id: the reason is the P1 requirement that
    // no internal id reaches a client-facing file, and the key is what keeps the file readable by a machine.
    // CHANGED (F1, 6 December, 23:24): this used to recompute the key from json.findings[].id. The packaged report.json no longer
    // carries an engine id at all (src/report/report-json.js), so recomputing would test a field the client never receives. The
    // assertion's job is that a CSV row and a report entry describe the same finding, so it now reads the key the client gets.
    // What the old one still covers: that both artifacts are built from the same in-memory findings, because the key is derived
    // from the finding's identity and is stable (text.js keyOf). Kill-check: the F1 package test walks every entry of every package
    // and fails on any value in the engine's id shape, so an artifact that reintroduces ids fails without anyone remembering this.
    for (const f of json.findings) assert.ok(csvIds.includes(norm(f.finding_key)), 'a finding is missing from findings.csv: ' + f.finding_key);
    const want = new Set(json.findings.map((f) => norm(f.finding_key)));
    for (const id of csvIds) assert.ok(want.has(id), 'a CSV row does not map to a finding: ' + id);
    assert.equal(json.findings.length, report.findings.length);
    // the money on the page equals the money in the export, per currency (confirmed/claimable only; estimates never in totals)
    const sum = summarise(report); const exported = json.totals?.byCurrency ?? json.totalsByCurrency ?? {};
    // Property: money never goes missing from the export. Either a currency bucket carries it, or each finding with no bucket is named in totals.excluded with its amount (a listing-only finding has no claimable figure by design).
    const excludedIds = new Set((json.totals?.excluded ?? []).map((x) => x.id));
    // Same change as above (F1): report.json's excluded list now names a finding by its finding_key, so the comparison is made in
    // the key space rather than against the raw id the client never receives.
    assert.ok(Object.keys(exported).length || report.findings.every((f) => excludedIds.has(keyOf(f.id))), 'report.json carries no totals and does not name the findings it left out');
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
