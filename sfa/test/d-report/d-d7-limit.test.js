// Workstream D: D7 is listing-only (no money figure), so it is correctly not named under "claim steps not researched".
// Its own limit must then appear wherever a D7 finding appears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';
import { limitsFor } from '../../src/report/limits.js';

test('every D7 finding shows its unmatched-fee-type limit in report.json, report.md and its case text, and is not named as an unresearched claim step', async () => {
  const base = fixture({ marketplace: 'Amazon.com (SYNTHETIC)' });
  const d7 = base.report.findings.filter((f) => f.rule === 'D7');
  assert.ok(d7.length, 'vacuous: no D7 finding in the fixture');
  const limit = limitsFor('D7', base.report.params).find((l) => l.id === 'unmatchedFeeType');
  assert.ok(limit && limit.text.length > 40, 'D7 has no unmatchedFeeType limit');
  const ents = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const dec = (n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
  const json = JSON.parse(dec('report.json'));
  const md = dec('report.md');
  for (const f of json.findings.filter((x) => x.rule === 'D7')) {
    assert.ok(f.limits.some((l) => l.id === 'unmatchedFeeType'), `D7 finding ${f.rank}: report.json lacks the limit`);
    assert.ok(md.includes(limit.text.slice(0, 60)), 'report.md lacks the D7 limit');
    assert.ok(dec(`case-text-${f.rank}.txt`).includes(limit.text.slice(0, 60)), `D7 finding ${f.rank}: the case text lacks the limit`);
  }
  const spot = json.blindSpots.find((b) => b.code === 'CLAIM_STEPS_NOT_RESEARCHED');
  assert.ok(!spot || !/\bD7\b/.test(spot.what), 'a listing-only finding is named as an unresearched claim step');
});
