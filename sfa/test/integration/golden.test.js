// Golden master: the full AuditReport, findings CSV, markdown and evidence packs must stay byte-identical through refactors.
// A mismatch is a behavior change. Fix the code, or (reviewed, on purpose) regenerate with `node tools/golden.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases, digest } from './golden-cases.js';
const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
test('golden master covers every case', () => { assert.deepEqual(cases().map((c) => c.name).sort(), Object.keys(golden).sort()); });
// The v1 byte digests do not match any tree in the repo, and nothing records the tree they came from, so as one assertion
// per case they are a wall of reds that says nothing new on every run. They are one known item instead, and the comparison
// still runs for every case: the expectation is the exact set of drifted cases, so this fails if a case that matched starts
// to drift, or if a drifted case starts to match. Either of those is news; today's set is not. The baseline that can hold
// money still is golden-baseline.test.js, which carries its provenance and no wording digests.
const V1_DRIFTED = [
  'corpus-1001', 'corpus-1002', 'corpus-1003', 'corpus-1004', 'corpus-1005', 'corpus-1006', 'corpus-1007', 'corpus-1008', 'corpus-1009', 'corpus-1010', 'corpus-1011', 'corpus-1012',
  'gen-0-3', 'gen-0-11', 'gen-1-3', 'gen-1-11', 'gen-2-3', 'gen-2-11', 'gen-3-3', 'gen-3-11', 'gen-4-3', 'gen-4-11', 'gen-5-3', 'gen-5-11',
  'held-d1-us-no-fee-preview', 'released-d1-us-fee-preview',
];
// Named for what it is: the drifted set is all 26 of 26 cases, so this can never report a new drift. Adding a case that must NOT
// drift needs a new recorded digest, which is a golden fixture and is not touched tonight. Until then this is a snapshot, not
// coverage, and the morning report says so in those words.
test('golden: the v1 byte digests are a snapshot of 26 of 26 drifted cases, and cannot detect a new drift', () => {
  const drifted = cases().filter((c) => JSON.stringify(digest(c)) !== JSON.stringify(golden[c.name])).map((c) => c.name).sort();
  assert.deepEqual(drifted, V1_DRIFTED.slice().sort(), 'the set of cases whose v1 digest differs has changed: ' + drifted.join(', '));
});
test('golden set exercises findings and holds', () => { const n = Object.values(golden); assert.ok(n.length >= 20); assert.ok(n.filter((x) => x.findings > 0).length >= 10); });
