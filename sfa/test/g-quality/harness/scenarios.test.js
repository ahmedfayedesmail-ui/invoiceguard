// Synthetic scenario suite: every realistic seller failure shape in scenarios.js, built live AND read back from the committed fixtures.
// A scenario whose fixtures drifted from its builder, or whose expectation fails, fails the run. Fewer than 20 scenarios fails the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCENARIOS } from './scenarios.js';
import { evaluate } from './check.js';
import { runAudit } from '../../../src/engine.js';
import { invariants } from './lib.js';

const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url));
test('SCN-0 at least 20 distinct failure shapes are encoded, each with a complaint and an expectation', () => {
  assert.ok(SCENARIOS.length >= 20, `only ${SCENARIOS.length}`); assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length);
  for (const s of SCENARIOS) { assert.ok(s.complaint.length > 20, s.id); assert.ok(Object.keys(s.expect).length >= 2, s.id); }
});
for (const s of SCENARIOS) {
  test(`SCN ${s.id}`, () => {
    const built = s.build(); const report = runAudit(built.input);
    const bad = evaluate(s.expect, report, built); assert.deepEqual(bad, [], `${s.id}: ${bad.join(' | ')}`);
    const v = invariants(report, built.input); assert.deepEqual(v, [], `${s.id} invariants: ${v.slice(0, 3).join(' | ')}`);
    // the committed fixture must be byte-identical to the builder output, and must give the same verdict
    const dir = FIX + s.id + '/'; assert.ok(existsSync(dir), `fixture ${s.id} is missing: run node test/harness/gen-fixtures.mjs`);
    const inp = JSON.parse(readFileSync(dir + 'input.json', 'utf8')); const files = readdirSync(dir).filter((f) => /^settlement-\d+\.txt$/.test(f)).sort().map((f) => readFileSync(dir + f, 'utf8'));
    assert.deepEqual(files, built.input.settlements, `${s.id}: settlement fixtures drifted from the builder`);
    if (existsSync(dir + 'feepreview.txt')) assert.equal(readFileSync(dir + 'feepreview.txt', 'utf8'), built.input.feePreview, `${s.id}: fee preview drifted`);
    assert.deepEqual(JSON.parse(readFileSync(dir + 'expected.json', 'utf8')).expect, JSON.parse(JSON.stringify(s.expect, (k, x) => (x instanceof RegExp ? { re: x.source } : x))), `${s.id}: expected.json drifted`);
    const r2 = runAudit({ ...inp, settlements: files, feePreview: existsSync(dir + 'feepreview.txt') ? readFileSync(dir + 'feepreview.txt', 'utf8') : undefined });
    assert.deepEqual(evaluate(s.expect, r2, built), [], `${s.id}: fixture run disagrees`);
  });
}
