// Platform stage 1: the office overview. Pure module, fictional data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOverview } from '../../src/server/overview.js';

const key = (f) => 'k-' + f.id;
const fnd = (id, claimState) => ({ id, claimState });
const cell = (minor, count) => ({ money: String(minor / 100), minor, count });
const rep = (findings, byCurrency) => ({ report: { findings, totals: { byCurrency } }, periodId: 'p1' });
const build = (clients, data, dec = {}) => buildOverview({ clients, dataFor: (id) => data[id] ?? null, decisionsFor: (id) => dec[id] ?? [], keyOf: key });

test('OV-1 each client is a row, the one with the most open work first, and a client with no check says so instead of looking clean', () => {
  const o = build([{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'Gamma' }], {
    a: rep([fnd('1', 'claimable')], { USD: { claimable: cell(1000, 1) } }),
    b: rep([fnd('2', 'needs_review'), fnd('3', 'claimable'), fnd('4', 'needs_review')], { USD: { claimable: cell(500, 1) } }),
  });
  assert.deepEqual(o.rows.map((r) => r.id), ['b', 'a', 'c']);
  const c = o.rows.find((r) => r.id === 'c');
  assert.equal(c.check, false); assert.equal(c.open, 0);
  assert.equal(o.noCheck, 1); assert.equal(o.withCheck, 2);
  assert.equal(o.open, 4);
});

test('OV-2 ready money adds within one currency and never across currencies', () => {
  const o = build([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], {
    a: rep([fnd('1', 'claimable')], { USD: { claimable: cell(1000, 1) }, EUR: { claimable: cell(700, 1) } }),
    b: rep([fnd('2', 'claimable')], { USD: { claimable: cell(250, 1) } }),
  });
  assert.deepEqual(o.ready.map((r) => [r.currency, r.minor, r.count]), [['EUR', 700, 1], ['USD', 1250, 2]]);
});

test('OV-3 a currency whose total cannot be held exactly is unavailable for the office, never rounded or zeroed', () => {
  const big = { money: null, minor: null, count: 1, unsafe: true };
  const o = build([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], {
    a: rep([fnd('1', 'claimable')], { USD: { claimable: big } }),
    b: rep([fnd('2', 'claimable')], { USD: { claimable: cell(250, 1) } }),
  });
  const usd = o.ready.find((r) => r.currency === 'USD');
  assert.equal(usd.unsafe, true); assert.equal(usd.minor, null); assert.equal(usd.money, null);
  assert.equal(o.rows.find((r) => r.id === 'a').ready[0].unsafe, true);
});

test('OV-4 accept, dismiss and filed-outside close a finding; defer and note leave it open', () => {
  const f = [fnd('1', 'claimable'), fnd('2', 'claimable'), fnd('3', 'needs_review'), fnd('4', 'needs_review')];
  const o = build([{ id: 'a', name: 'A' }], { a: rep(f, {}) }, { a: [
    { findingKey: 'k-1', action: 'accept', at: '2026-01-02T00:00:00Z' }, { findingKey: 'k-2', action: 'defer', at: '2026-01-03T00:00:00Z' },
    { findingKey: 'k-3', action: 'note', at: '2026-01-04T00:00:00Z' }, { findingKey: 'k-4', action: 'dismiss', at: '2026-01-05T00:00:00Z' }, { findingKey: 'k-4', action: 'defer', at: '2026-01-06T00:00:00Z' }] });
  const r = o.rows[0];
  assert.equal(r.decided, 1); assert.equal(r.open, 3); assert.equal(r.lastDecisionAt, '2026-01-06T00:00:00Z');
});

test('OV-5 an estimate is neither open work nor ready money', () => {
  const o = build([{ id: 'a', name: 'A' }], { a: rep([fnd('1', 'estimate_only')], { USD: { claimable: cell(0, 0) } }) });
  assert.equal(o.rows[0].open, 0); assert.equal(o.rows[0].estimates, 1); assert.deepEqual(o.ready, []);
});

test('OV-6 a report with claimable findings and no totals does not claim to know the money, and hostile currency keys are harmless', () => {
  const o = build([{ id: 'a', name: 'A' }], { a: { report: { findings: [fnd('1', 'claimable')] }, periodId: 'p1' } });
  assert.equal(o.rows[0].readyKnown, false); assert.deepEqual(o.ready, []);
  const hostile = JSON.parse('{"__proto__":{"claimable":{"minor":5,"count":1}},"constructor":{"claimable":{"minor":5,"count":1}},"USD":{"claimable":{"money":"1","minor":100,"count":1}}}');
  const h = build([{ id: 'a', name: 'A' }], { a: rep([fnd('1', 'claimable')], hostile) });
  assert.ok(h.ready.some((r) => r.currency === 'USD' && r.minor === 100));
  assert.equal(({}).claimable, undefined);
});

test('OV-7 a client with a check and nothing found is a check with zero findings, not a missing check', () => {
  const o = build([{ id: 'a', name: 'A' }], { a: rep([], {}) });
  assert.equal(o.rows[0].check, true); assert.equal(o.rows[0].findings, 0); assert.equal(o.noCheck, 0);
});
