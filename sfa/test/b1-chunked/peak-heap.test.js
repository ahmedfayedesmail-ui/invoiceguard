// C1 F7: the parse peak must stay near the retained size (a file of identical lines makes every row a hash candidate: bookkeeping must not double the peak).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
test('B1 F7: peak heap growth while parsing 300k identical-looking rows stays under 150 MB (retained about 82 MB)', () => {
  const r = spawnSync('node', ['--expose-gc', new URL('./heap-probe.mjs', import.meta.url).pathname], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr); const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(o.ok, true); assert.ok(o.retainedAfterGcMB < 120, 'retained ' + o.retainedAfterGcMB); assert.ok(o.peakGrowthMB < 150, 'peak growth ' + o.peakGrowthMB + ' MB, retained ' + o.retainedAfterGcMB + ' MB');
});
