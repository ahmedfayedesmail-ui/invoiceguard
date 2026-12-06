// v2 baseline: money, claim state and report structure per golden case, recorded with its provenance by
// tools/golden-baseline.mjs. It exists because the v1 baseline (golden.json) is a set of byte digests that cannot be
// reproduced from any tree in the repo, so it cannot tell a wording change from a money change. This one carries no ids
// (the D7 id form changed on purpose) and no wording digests, so it fails only when a figure, a claim state, a total, or
// the presence of a money string in the report changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases, baselineFacts } from './golden-cases.js';

const doc = JSON.parse(readFileSync(new URL('./golden-baseline.json', import.meta.url), 'utf8'));

test('GB-0 the baseline carries its provenance, so it cannot be mistaken for a regenerated one', () => {
  const p = doc.provenance ?? {};
  assert.match(String(p.commit), /^[0-9a-f]{40}$/, 'no commit recorded');
  assert.equal(p.command, 'node tools/golden-baseline.mjs', 'the generating command is not recorded');
  assert.ok(p.generatedAt && !Number.isNaN(Date.parse(p.generatedAt)), 'no generation time');
  assert.equal(p.dirty, false, 'the baseline was generated from a tree with uncommitted changes, so it records no state anyone can return to');
  assert.ok(String(p.note).includes('golden.json is the v1 byte baseline and is left untouched'));
});
test('GB-0b the baseline covers every golden case, and every case holds a figure or a stated absence', () => {
  assert.deepEqual(cases().map((c) => c.name).sort(), Object.keys(doc.cases).sort());
  const withMoney = Object.values(doc.cases).filter((x) => x.ok && x.figures.some((f) => f.money != null || f.extra != null)).length;
  assert.ok(withMoney >= 15, 'only ' + withMoney + ' cases carry money, so the baseline would not notice a money change');
});
for (const c of cases()) test('GB ' + c.name, () => { assert.deepEqual(JSON.parse(JSON.stringify(baselineFacts(c))), doc.cases[c.name]); });
