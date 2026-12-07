// The 300k-unique-SKU case, run in its own process because it needs more heap than a default Node process has.
// It prints ONE JSON line and exits 0; the test that spawns it reads that line. Nothing here asserts: the assertions live in
// d-bounds-300k.test.js, so this file only measures and reports what happened.
import v8 from 'node:v8';
import { runAudit } from '../../src/engine.js';
import * as R from '../../src/report/index.js';
import { uniqueSkuInput } from './d-bounds-helper.js';

const say = (o) => process.stdout.write(JSON.stringify(o) + '\n');
try {
  const { text, feePreview, declared } = uniqueSkuInput(300000);
  let peak = 0;
  const watch = setInterval(() => { peak = Math.max(peak, process.memoryUsage().heapUsed); }, 50);
  const r = runAudit({ settlements: [text], feePreview, declared });
  const heapLimitMb = Math.round(v8.getHeapStatistics().heap_size_limit / 1e6);
  // A pre-flight memory refusal is a product decision, not a crash: report it as such, with the numbers, so the test can tell a
  // small machine apart from a change in what the engine will read.
  if (r.ok === false) { say({ ok: false, refused: true, error: r.error ?? r.code ?? null, estimateMb: Math.round((r.estimateBytes ?? r.memoryEstimateBytes ?? 0) / 1e6), budgetMb: Math.round((r.budgetBytes ?? 0) / 1e6), message: String(r.message ?? r.reason ?? '').slice(0, 300), heapLimitMb }); process.exit(0); }
  const unchecked = r.unchecked?.length ?? 0;
  globalThis.gc?.();
  const h0 = process.memoryUsage().heapUsed;
  const b = await R.buildBundle(r, { book: new R.SourceBook([{ source: 'settlement', fileName: 'n0', text }]), generatedAt: '2026-11-29T05:00:00.000Z' });
  peak = Math.max(peak, process.memoryUsage().heapUsed);
  clearInterval(watch);
  const size = b.files.reduce((a, x) => a + x.bytes.length, 0);
  const json = JSON.parse(new TextDecoder().decode(b.files.find((x) => x.name === 'report.json').bytes));
  say({ ok: true, heapLimitMb, bytes: text.length, unchecked, bundleBytes: size, uncheckedSummaryTotal: json.uncheckedSummary.total, uncheckedByRuleSum: json.uncheckedSummary.byRule.reduce((a, x) => a + x.total, 0), bundleHeapDelta: process.memoryUsage().heapUsed - h0, peakHeap: peak });
} catch (e) {
  const alloc = e instanceof RangeError && /heap|Allocation|out of memory/i.test(String(e.message));
  say({ ok: false, allocation: alloc, name: e?.name, message: String(e?.message ?? e).slice(0, 300) });
  process.exit(alloc ? 0 : 1);
}
