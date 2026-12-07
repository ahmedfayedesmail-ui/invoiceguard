// Workstream D: the 300k-unique-SKU case (a 54.7 MB input, just under the input budget). Before the bounds the bundle step was killed for
// memory; now the whole bundle is small and every cut is disclosed with the exact count. Set SFA_SKIP_HEAVY=1 to skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import * as R from '../../src/report/index.js';
import { uniqueSkuInput } from './d-bounds-helper.js';

test('300k unique SKUs (54.7 MB): the bundle is small, built in bounded heap, and the counts are exact', { timeout: 180000, skip: process.env.SFA_SKIP_HEAVY === '1' && 'SFA_SKIP_HEAVY=1' }, async () => {
  const { text, feePreview, declared } = uniqueSkuInput(300000);
  assert.ok(text.length > 50_000_000, `vacuous: the input is ${text.length} bytes`);
  const r = runAudit({ settlements: [text], feePreview, declared });
  assert.ok(r.unchecked.length > 500_000, `vacuous: only ${r.unchecked.length} held`);
  globalThis.gc?.(); const h0 = process.memoryUsage().heapUsed;
  const b = await R.buildBundle(r, { book: new R.SourceBook([{ source: 'settlement', fileName: 'n0', text }]), generatedAt: '2026-11-29T05:00:00.000Z' });
  const size = b.files.reduce((a, x) => a + x.bytes.length, 0);
  assert.ok(size < 2_000_000, `bundle is ${size} bytes`);
  const json = JSON.parse(new TextDecoder().decode(b.files.find((x) => x.name === 'report.json').bytes));
  assert.equal(json.uncheckedSummary.total, r.unchecked.length);
  assert.equal(json.uncheckedSummary.byRule.reduce((a, x) => a + x.total, 0), r.unchecked.length);
  assert.ok(process.memoryUsage().heapUsed - h0 < 400_000_000, 'the bundle step kept more than 400 MB');
});
