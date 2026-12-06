// The string path (what the browser uses) gets the same memory budget as the chunked path (parent ruling, 3:31 AM). A tab that dies without a
// message is worse than a clear refusal. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../src/parse.js';
import { STREAM_LIMITS, estimateHeapBytes } from '../../src/index.js';

const H = ['settlement-id', 'transaction-type', 'order-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'posted-date', 'order-item-code', 'sku', 'quantity-purchased', 'currency'];
const wideFile = (rows, skuPad) => {
  const line = (i) => ['9000000001', 'Order', '404-' + String(i).padStart(10, '0') + '-' + 'Z'.repeat(12) + i, 'Amazon.es', 'ItemFees', 'FBAPerUnitFulfillmentFee', '-1,00', '2026-01-01', String(i), 'SKU-U' + i + '-' + 'Q'.repeat(skuPad), '1', 'EUR'].join('\t');
  const parts = [H.join('\t')]; for (let i = 0; i < rows; i++) parts.push(line(i)); return parts.join('\n');
};

test('SB-1 a small file is read as before: the budget does not touch ordinary files', () => {
  const r = parseSettlement(wideFile(50, 4));
  assert.equal(r.ok, true, 'a 50-row file is read');
});

test('SB-2 the 53 MB wide shape measured at 1007 MB is refused in words before its rows are built, never left to die', () => {
  // Measured on a 2 GB box, default heap: 300,000 wide unique rows / 53 MB peaked at 1007 MB through the chunked path. The estimate for this
  // file is over the 1021 MB budget Node reports, so the string path refuses it. The message states both numbers, says nothing was cut off, and
  // offers the split. It never blames the person.
  const text = wideFile(300000, 40);
  assert.ok(text.length > 53e6, 'the fixture really is the 53 MB shape: ' + Math.round(text.length / 1e6) + ' MB');
  // The budget is stated so the test does not depend on how much memory this box happens to have free: 1021 MB is the default heap measured
  // on the 2 GB machine class, and this file estimates 1022 MB against it.
  const r = parseSettlement(text, { memoryBytes: 1021e6 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MEMORY_ESTIMATE_TOO_HIGH'); // split from TOO_MANY_ROWS: the row cap is a different defect with a different fix
  assert.match(r.message, /MB of memory/, 'the message states the estimate');
  assert.match(r.message, /MB is available here/, 'the message states the budget');
  assert.match(r.message, /Nothing was checked, and nothing was cut off silently/, 'the message says nothing was cut off');
  assert.match(r.message, /Split the report into smaller date ranges/, 'the message offers a way forward');
  assert.ok(!/you (uploaded|tried|sent)|your fault|too big for you/i.test(r.message), 'the message never blames the person: ' + r.message);
});

test('SB-3 the budget is a bound, not a guess: with a small stated budget the refusal states both numbers', () => {
  const text = wideFile(20000, 4);
  const est = estimateHeapBytes(20000, text.length);
  const r = parseSettlement(text, { memoryBytes: Math.max(1, Math.floor(est / 2)) });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'MEMORY_ESTIMATE_TOO_HIGH');
  assert.match(r.message, new RegExp(String(Math.round(est / 1e6)) + ' MB of memory'));
  // And the same file is read when the stated budget is enough.
  assert.equal(parseSettlement(text, { memoryBytes: est * 2 }).ok, true);
});

test('SB-4 the fallback budget is the documented bound, not a number invented here', () => {
  // When the runtime cannot report its heap (no v8, no performance.memory) the budget is STREAM_LIMITS.unknownHeapBytes: a bound chosen for a
  // typical browser tab, not a measurement of any real browser. This pins the value so it cannot drift silently.
  assert.equal(STREAM_LIMITS.unknownHeapBytes, 400e6);
});
