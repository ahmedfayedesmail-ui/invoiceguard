import test from 'node:test';
import assert from 'node:assert/strict';
import { netExcess } from '../../src/engine/shared.js';

test('net excess cannot become negative when an amount-only credit exceeds the line excess', () => {
  assert.equal(netExcess({ q: 1, unit: 6, refAmtNoQty: 5 }, 4), 0);
  assert.equal(netExcess({ q: 2, unit: 6, refQty: 1, refAmtNoQty: 5 }, 4), 0);
  assert.equal(netExcess({ q: 1, unit: 6, refQty: 1, refAmtNoQty: 1 }, 4), 0);
});

test('the floor preserves the unreimbursed excess and does not consume another line', () => {
  assert.equal(netExcess({ q: 3, unit: 6, refQty: 1, refAmtNoQty: 1 }, 4), 3);
  const credited = netExcess({ q: 1, unit: 6, refAmtNoQty: 5 }, 4);
  const uncredited = netExcess({ q: 1, unit: 6 }, 4);
  assert.equal(credited + uncredited, 2);
});
