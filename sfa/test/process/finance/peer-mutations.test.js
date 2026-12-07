// The mutation harness, held to its own standard: the control must be caught, and the set of survivors must be exactly the
// benchmark holes we know about. A new survivor fails this test, which is the point: a survivor is a hole in the benchmark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/peer-mutations.mjs', import.meta.url));

test('M01 the harness catches a one-unit drift, catches the currency mutant, and its survivors are the known holes', () => {
  const run = spawnSync(process.execPath, [TOOL], { encoding: 'utf8' });
  const out = String(run.stdout || '') + String(run.stderr || '');
  assert.match(out, /CONTROL-open-off-by-one\s+caught by/, 'the control was not caught, so the harness proves nothing');
  assert.match(out, /currencies-summed-together\s+caught by 1 row/);
  const survivors = out.split('\n').filter((l) => l.includes('SURVIVED')).map((l) => l.trim().split(/\s+/)[0]).sort();
  assert.deepEqual(survivors, [
    'allocation-capped-at-invoice',
    'bank-leg-dropped',
    'credit-subtracted-twice',
    'duplicate-ids-not-collapsed',
    'non-integer-amount-accepted',
    'open-ignores-credit-notes',
    'settlement-total-ignored'
  ], 'the set of surviving mutations changed: either a hole was closed (update this list and say so) or a new one opened');
});
