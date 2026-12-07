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
  assert.match(out, /split-allocated-oldest-first\s+caught by 6 row/);
  const survivors = out.split('\n').filter((l) => l.includes('SURVIVED')).map((l) => l.trim().split(/\s+/)[0]).sort();
  assert.deepEqual(survivors, [], 'a mutation survived: that is a hole in the benchmark, not in the engine');
  assert.match(out, /mutations 13: 13 caught, 0 survived/);
});
