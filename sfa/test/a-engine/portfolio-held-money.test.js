// DECISION 6: a figure enters a portfolio lane only from a finding the gate can stand behind. A held finding's amount is shown next to the
// finding, never summed into a trend, a persistence chain or a repeat-problem total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientTrend, persistence, repeatProblems } from '../../src/office/portfolio.js';

const held = (id, money) => ({ id, rule: 'D7', claimState: 'unverified_file', money, currency: 'GBP', sku: 'SKU-' + id, marketplace: 'UK', title: 'held ' + id });
const claimable = (id, money) => ({ id, rule: 'D7', claimState: 'claimable', money, currency: 'GBP', sku: 'SKU-' + id, marketplace: 'UK', title: 'claimable ' + id });
const client = (periods) => ({ clientId: 'c1', periods });

test('a held finding\'s money never reaches a client trend total', () => {
  const c = client([{ periodId: 'p1', order: '1', state: 'clean', findings: [held('h1', 12.5), claimable('k1', 10)] }, { periodId: 'p2', order: '2', state: 'clean', findings: [held('h2', 12.5)] }]);
  const s = JSON.stringify(clientTrend(c));
  assert.ok(s.includes('1000'), 'the claimable figure is missing from the trend: ' + s);
  assert.ok(!s.includes('1250') && !s.includes('2250'), 'held money reached the trend: ' + s);
});

test('a held finding\'s money never reaches a persistence chain or a repeat-problem total', () => {
  const c = client([{ periodId: 'p1', order: '1', state: 'clean', findings: [held('h1', 12.5)] }, { periodId: 'p2', order: '2', state: 'clean', findings: [held('h1', 12.5)] }]);
  for (const [name, out] of [['persistence', persistence(c)], ['repeatProblems', repeatProblems([c])]]) {
    const s = JSON.stringify(out);
    assert.ok(!s.includes('1250') && !s.includes('2500'), `${name} carried held money: ${s}`);
  }
});
