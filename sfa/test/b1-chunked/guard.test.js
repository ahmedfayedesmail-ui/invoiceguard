// Runtime memory guards (C1 F3c): a shape the static estimate does not model must end in a clean refusal, never a process abort.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseSettlementStream, runAuditStream, chunksFromBytes, heapOver } from '../../src/index.js';
import { synth } from '../../tools/bench/synth.js';
const enc = new TextEncoder(); const bytes = enc.encode(synth(45000, 'mixed', 3));
const root = new URL('../../', import.meta.url).pathname;

test('B1 guard: heapOver uses fraction x limit, and never trips without a readable heap or limit', () => {
  assert.equal(heapOver(0.5, 1000, () => 501), true); assert.equal(heapOver(0.5, 1000, () => 500), false);
  assert.equal(heapOver(0.5, 1000, () => null), false); assert.equal(heapOver(0.5, 0, () => 10), false);
});
test('B1 guard: while rows are built, heap over 70% of the limit refuses cleanly (no rows, no report)', async () => {
  const r = await parseSettlementStream(chunksFromBytes(bytes, 50000), { memoryBytes: 1000, heapUsedFn: () => 701 });
  assert.equal(r.ok, false); assert.equal(r.error, 'MEMORY_EXHAUSTED'); assert.equal(r.runtimeGuard, true); assert.equal(r.rows, undefined);
  const ok = await parseSettlementStream(chunksFromBytes(bytes, 50000), { memoryBytes: 1000, heapUsedFn: () => 699 }); assert.equal(ok.ok, true);
});
test('B1 guard: before the engine starts, heap in use x 3 over the limit ends the run with OUT_OF_MEMORY_RISK and no findings', async () => {
  const run = async (used, limit) => runAuditStream({ settlementSources: [{ source: chunksFromBytes(bytes, 50000) }] }, {}, {}, { heapBudget: Infinity, memoryBytes: limit, heapUsedFn: () => used });
  const no = await run(400, 1000); assert.equal(no.ok, false); assert.equal(no.error, 'OUT_OF_MEMORY_RISK'); assert.equal(no.partial, false); assert.deepEqual(no.findings, []);
  const yes = await run(300, 1000); assert.notEqual(yes.error, 'OUT_OF_MEMORY_RISK'); assert.equal(yes.ok, true);
  const mid = await run(100, 1000).then(() => runAuditStream({ settlementSources: [{ source: chunksFromBytes(bytes, 50000) }] }, {}, {}, { heapBudget: Infinity, memoryBytes: 1000, heapUsedFn: (() => { let n = 0; return () => (n++ === 0 ? 100 : 900); })() })); // low at start, high between stages
  assert.equal(mid.error, 'OUT_OF_MEMORY_RISK');
});
// Child processes under a small heap. Without the guards these shapes abort the process; the assertion is exit code 0 and a result or a clean refusal.
for (const [profile, rows, heap] of [['uniqueRowWide', 200000, 200], ['uniqueSkuWide', 200000, 180], ['manyMkts', 250000, 170], ['manyFindings', 250000, 170]]) {
  test(`B1 guard: ${profile} ${rows} rows at --max-old-space-size=${heap}: result or clean refusal, never an abort`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'b1g-')); const f = join(dir, 'f.tsv');
    try {
      const g = spawnSync('node', ['tools/b1/synth-file.mjs', String(rows), profile, '1', f], { cwd: root, encoding: 'utf8' }); assert.equal(g.status, 0, g.stderr);
      const r = spawnSync('node', ['--max-old-space-size=' + heap, 'tools/b1/bench-stream.mjs', f, 'stream-audit'], { cwd: root, encoding: 'utf8', timeout: 100000, env: { ...process.env, B1_NO_BUDGET: '1' } });
      assert.equal(r.status, 0, `${profile}: exit ${r.status} signal ${r.signal} ${(r.stderr || '').split('\n').find((l) => /heap|memory/i.test(l)) ?? ''}`);
      const o = JSON.parse(r.stdout.trim().split('\n').pop()); assert.ok(o.ok === true || ['TOO_MANY_ROWS', 'MEMORY_ESTIMATE_TOO_HIGH', 'MEMORY_EXHAUSTED', 'OUT_OF_MEMORY_RISK'].includes(o.error), JSON.stringify(o));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
