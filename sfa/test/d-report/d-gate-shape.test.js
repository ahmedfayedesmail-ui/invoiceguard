// The gate's totals cell shape goes straight into buildBundle: no throw, and the headline equals the
// sum of the findings by state. A reader that finds nothing would compute 0.00 and fail its own check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, deriveTotals, resolveTotals, totalsForExport, fromMinor } from '../../src/report/index.js';

for (const shape of ['canonical', 'plain-numbers']) {
  test(`gate totals in the ${shape} shape build a bundle and equal the findings`, async () => {
    const { report, sources } = fixture({});
    const d = deriveTotals(report);
    const cur = Object.keys(d.byCurrency);
    assert.ok(cur.length > 0 && cur.some((c) => d.byCurrency[c].claimable.minor > 0), 'vacuous: the fixture has no claimable money');
    const cell = (m, c) => ({ money: fromMinor(m.minor, c), minor: m.minor, count: m.count });
    const byCurrency = {};
    for (const c of cur) {
      const b = d.byCurrency[c];
      byCurrency[c] = {
        claimable: shape === 'canonical'
          ? { ready: cell(b.claimable.ready, c), blocked: cell(b.claimable.blocked, c) }
          : { ready: Number(fromMinor(b.claimable.ready.minor, c)), blocked: Number(fromMinor(b.claimable.blocked.minor, c)), total: Number(fromMinor(b.claimable.minor, c)) },
        needsReview: cell(b.needsReview, c), estimate: cell(b.estimate, c),
      };
    }
    const r = { ...report, totals: { byCurrency } };
    const res = resolveTotals(r);
    for (const c of cur) {
      assert.equal(res.byCurrency[c].claimable.minor, d.byCurrency[c].claimable.minor, `${c} claimable: gate shape read as ${res.byCurrency[c].claimable.minor} minor, findings say ${d.byCurrency[c].claimable.minor}`);
      assert.equal(res.byCurrency[c].claimable.minor, res.byCurrency[c].claimable.ready.minor + res.byCurrency[c].claimable.blocked.minor);
    }
    assert.deepEqual(res.mismatches, []);
    const out = totalsForExport(res);
    for (const c of cur) assert.equal(out.byCurrency[c].held.minor, d.byCurrency[c].needsReview.minor);
    await buildBundle(r, { generatedAt: GEN_AT, sources });
  });
}
