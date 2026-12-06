import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STREAM_LIMITS, estimateHeapBytes } from '../../src/index.js';
test('B1 limits: declared stream limits equal what docs/b1/MEASUREMENTS.md states, and the doc names the failed 2M audit', () => {
  const doc = readFileSync(new URL('../../docs/b1/MEASUREMENTS.md', import.meta.url), 'utf8');
  assert.equal(STREAM_LIMITS.maxRows, 1_000_000); assert.match(doc, /1,000,000 data rows per file/); assert.match(doc, /NOT RUN TO END/);
});

test('B1 memory model: the per-row estimate is fitted to the measured wide-row peaks, and the 540k wide shape is over any 1 GB budget', () => {
  // Measured on a 2 GB box with the default heap (heap_size_limit 1021 MB), probe test/c1-reader-red-team/mem-probe.mjs <rows> unique audit.
  // Before the refit the estimate was 195, 381 and 576 MB for these three points: about half of what the process really used, which is how a
  // shape could pass the static check and then run out of memory inside the engine (parent defect report, 11:36 PM).
  const MEASURED = [[100000, 18e6, 406], [200000, 35e6, 740], [300000, 53e6, 1007]];
  for (const [rows, bytes, peakMB] of MEASURED) {
    const est = estimateHeapBytes(rows, bytes) / 1e6;
    assert.ok(est >= 0.8 * peakMB, `${rows} rows: estimate ${Math.round(est)} MB is under 80 per cent of the measured ${peakMB} MB`);
    assert.ok(est <= 1.1 * peakMB, `${rows} rows: estimate ${Math.round(est)} MB is over the measured ${peakMB} MB, so a shape that fits would be refused`);
  }
  // The shape that used to abort the process: 540,000 wide unique rows, 96 MB of text.
  assert.ok(estimateHeapBytes(540000, 96e6) > 1021e6, 'the 540k wide shape must be refused by the estimate, before a row is built');
});
