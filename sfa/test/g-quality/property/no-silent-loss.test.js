// No silent data loss: a fee line whose description the tool does not recognise must leave its money visible somewhere, with a
// count, and must never be dropped. A found the old behaviour - the rows were skipped and the money survived only as a blindSpots
// count - so this asserts the property as a class rather than as a case of D7.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../../gen/generate.js';
import { runAudit } from '../../../src/index.js';

const claimableMoney = (r) => Object.values(r.totals?.byCurrency ?? {}).reduce((a, t) => a + (t.claimable?.ready?.money ?? 0) + (t.claimable?.blocked?.money ?? 0), 0);

const check = (faults, expectedRows, expectedSumCents, label) => {
  const g = generate({ faults });
  const r = runAudit({ settlements: g.files });
  assert.equal(r.ok, true, `${label}: the run failed`);
  const d7 = r.findings.filter((f) => f.rule === 'D7');
  assert.equal(d7.length, 1, `${label}: expected one D7 listing for the unrecognised description, got ${d7.map((f) => f.id).join(', ') || 'none'}`);
  const f = d7[0];
  assert.match(f.title, new RegExp(`^${expectedRows} ${expectedRows === 1 ? 'line' : 'lines'}\\b`), `${label}: the listing must state the row count, got "${f.title}"`);
  assert.equal(f.netAmount, -expectedSumCents / 100, `${label}: the signed net amount must be the sum of the dropped lines`);
  assert.equal(f.claimable, false, `${label}: an unrecognised line is not a claim`);
  assert.equal(f.money, null, `${label}: a listing must not carry a claimable-looking money field`);
  assert.equal(f.extraMoney, expectedSumCents / 100, `${label}: the figure must still be visible in extraMoney, not lost`);
  assert.equal(claimableMoney(r), 0, `${label}: the money must not reach a claimable total`);
  assert.ok((f.refs ?? []).length === expectedRows, `${label}: every line must be cited, got ${(f.refs ?? []).length}`);
  return f;
};

test('an unrecognised fee description is listed with its count and its signed amount', () => {
  const f = check([{ kind: 'other_lump', day: 30, cents: 4250, desc: 'Mystery adjustment XYZ' }], 1, 4250, 'single line');
  assert.equal(f.rule, 'D7');
});

test('several unrecognised lines of the same description are one listing that states the row count and the sum', () => {
  const f = check([{ kind: 'other_lump', day: 20, cents: 1250, desc: 'Mystery adjustment XYZ' }, { kind: 'other_lump', day: 24, cents: 2000, desc: 'Mystery adjustment XYZ' }, { kind: 'other_lump', day: 30, cents: 1000, desc: 'Mystery adjustment XYZ' }], 3, 4250, 'three lines');
  assert.equal(f.rule, 'D7');
});

// NOT asserted here, and reported instead: a fee line that classifies as an FBA fee but has no SKU is dropped from findings, and the
// only trace is a blindSpot note with a count and no amount - "1 FBA fee line(s) were skipped because they have no SKU". A near-miss
// description such as FBAPerUnitFulfillmentFeeExtra lands in the same branch. So the money is not visible anywhere, which is the same
// no-silent-loss class as the D7 bug this file guards, one branch over. Pinning today's behaviour in a test would make it expected.
