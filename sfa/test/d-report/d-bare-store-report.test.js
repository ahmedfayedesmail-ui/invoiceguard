// The report layer reads the store the same way the gate does: only the file's own store name counts. A bare "US" gets no route files,
// and an unreadable store gets its own plain hold sentence (a Fee Preview for "the same store" could never release it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasRouteFiles, marketOf, claimHoldReasons } from '../../src/report/claim-checklist.js';

const f = (marketplace) => ({ id: 'D3:S', rule: 'D3', kind: 'dimension_mismatch', sku: 'S', money: 5, currency: 'USD', marketplace, claimState: 'needs_review', refs: [] });

test('a bare US is not a store: no route files', () => {
  assert.equal(hasRouteFiles(f('US')), false);
  assert.equal(hasRouteFiles(f('us')), false);
  assert.equal(hasRouteFiles(f('Amazon.com')), true);
});
test('an unreadable store gets no "same store" Fee Preview request; a readable one does', () => {
  for (const m of ['US', '', null, 'Amazon.com (junk)']) {
    const t = claimHoldReasons(f(m), {}).map((r) => r.text).join(' ');
    assert.doesNotMatch(t, /for the same store/, JSON.stringify(m));
  }
  assert.match(claimHoldReasons(f('Amazon.com'), {}).map((r) => r.text).join(' '), /for the same store/);
});
test('marketOf reads a bare US as no store', () => { assert.equal(marketOf(f('US')), null); });
