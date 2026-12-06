// Bite check: every mutant reader must diverge from the reference somewhere on the fixture matrix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES, BYTES_1252 } from './fixtures.mjs';
import { reference, splitEvery, splitAt, splitByRecords, canon } from './harness.mjs';
import { MUTANTS } from './mutants.mjs';
const all = { ...Object.fromEntries(Object.entries(CASES).map(([k, f]) => [k, f()])), latin1_fallback: BYTES_1252() };
function* plans(bytes) {
  for (const s of [1, 2, 3, 5, 7, 64]) yield splitEvery(bytes, s);
  for (const k of [1, 2]) yield splitByRecords(bytes, k);
  for (let c = 1; c < bytes.length; c += 1) yield splitAt(bytes, [c]);
}
for (const [mname, fn] of Object.entries(MUTANTS)) {
  test(`mutant ${mname} is caught`, () => {
    for (const kind of ['table', 'settlement']) for (const bytes of Object.values(all)) {
      const ref = canon(reference(bytes, kind));
      for (const ch of plans(bytes)) { let got; try { got = canon(fn(ch, kind)); } catch { return; } if (got !== ref) return; }
    }
    assert.fail('mutant ' + mname + ' passed every fixture: the fixture set cannot see this bug');
  });
}
