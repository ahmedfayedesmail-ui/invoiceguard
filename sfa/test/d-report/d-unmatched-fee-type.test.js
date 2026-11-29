// Workstream D: a line whose fee description is not in the dictionary reaches the seller as an unclassified line (D7).
// The text says it is this tool's gap, that the amount and count are shown, and that the rows can be found. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';
import { UNMATCHED } from '../../src/report/limits.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
test('D7 says the fee type was not recognised, that it is the tool\'s gap, and where the rows are', async () => {
  const base = fixture({});
  const ents = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const md = dec(ents, 'report.md'); const json = JSON.parse(dec(ents, 'report.json'));
  const d7 = json.findings.filter((f) => f.rule === 'D7');
  assert.ok(d7.length, 'vacuous: no D7 finding in the fixture');
  assert.equal(UNMATCHED.length, 1);
  const t = UNMATCHED[0].text;
  assert.match(t, /could not match to a known fee type/);
  assert.match(t, /The gap is in this tool, not in anything you did/);
  assert.match(t, /shortened and cleaned, so read the exact text on the line itself/);
  assert.match(t, /listed by order and SKU where a line has them/);
  assert.match(t, /counted in what was read/);
  assert.ok(md.includes(t.slice(0, 80)), 'report.md does not carry it');
  for (const f of d7) {
    assert.ok(f.limits.some((l) => l.id === 'unmatchedFeeType'), 'report.json lacks it');
    assert.ok(dec(ents, `case-text-${f.rank}.txt`).includes(t), `case text ${f.rank} lacks it`);
  }
  for (const f of json.findings.filter((x) => x.rule !== 'D7')) assert.ok(!f.limits.some((l) => l.id === 'unmatchedFeeType'), `${f.rule} carries the unmatched text`);
});
