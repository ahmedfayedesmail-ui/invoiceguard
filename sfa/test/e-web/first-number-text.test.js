// Round 2, item 6 security fixes: the first-number line names every currency that has claimable money (never one by key order),
// does not lead with "You can point to" when the run was partial, and says some of it may be held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstNumberText } from '../../web/ui/claim.js';
const cell = (minor, count = 1) => ({ minor, count, money: minor / 100 });
const by = (o) => Object.fromEntries(Object.entries(o).map(([c, m]) => [c, { claimable: cell(m), needsReview: cell(0, 0), estimate: cell(0, 0) }]));
const rep = (o, extra = {}) => ({ partial: false, findings: [{ currency: 'EUR', claimState: 'claimable', filingState: 'ready' }], ...extra, totals: { byCurrency: by(o) } });
const T = (r, n = 2) => firstNumberText(r, r.totals, n);
test('two currencies: both are named, neither silently dropped, and not added', () => {
  const t = T(rep({ EUR: 450, GBP: 900 }));
  assert.match(t, /4\.50/); assert.match(t, /9\.00/); assert.match(t, /EUR/); assert.match(t, /GBP/);
  assert.doesNotMatch(t, /13\.50/);
  assert.match(t, /separate|not added/i);
});
test('the text does not depend on the order the currencies arrive in', () => { assert.equal(T(rep({ EUR: 450, GBP: 900 })), T(rep({ GBP: 900, EUR: 450 }))); });
test('one currency keeps the plain line', () => { assert.match(T(rep({ EUR: 450 })), /^You can point to .*4\.50/); });
test('a partial run does not lead with "You can point to" and says part of the file was not read', () => {
  for (const partial of [true, undefined]) { const r = rep({ EUR: 450 }, { partial }); if (partial === undefined) delete r.partial; const t = T(r); assert.doesNotMatch(t, /^You can point to/); assert.match(t, /not (a )?full|could not be read|skipped|partial/i, String(partial)); assert.match(t, /4\.50/); }
});
test('some of it may be held: the line says so when a claimable finding is not ready to file', () => {
  const r = rep({ EUR: 450 }, { findings: [{ currency: 'EUR', claimState: 'claimable', filingState: 'held' }] });
  assert.match(T(r), /some may be held, see below/);
  assert.doesNotMatch(T(rep({ EUR: 450 })), /may be held/);
});
test('no claimable money keeps the count line', () => { assert.match(T({ partial: false, findings: [{}, {}], totals: { byCurrency: {} } }), /^2 findings in 2 files/); });
