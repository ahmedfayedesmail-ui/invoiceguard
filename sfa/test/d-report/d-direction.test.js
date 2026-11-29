// A credit and a charge are opposite actions: the sign survives in words, and a finding that shows an amount never
// also says it computes no money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMarkdown, caseText, reasonCodesOf, directionOf } from '../../src/report/index.js';

const f = (o) => ({ id: 'x', rule: 'D7', kind: 'unclassified_lines', title: '1 line total -42.50 EUR', formula: 'sum = -42.50 EUR', doesNotProve: 'limits', assumptions: [], refs: [], refsTotal: 0, claimState: 'needs_review', currency: 'EUR', money: 42.5, netAmount: -42.5, confidence: 'listing only', ...o });
const rep = (fs) => ({ schemaVersion: 2, ok: true, dataQuality: [], findings: fs, health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, params: {} });

test('direction is said in words, from the engine sign, in report.md and the case text', () => {
  assert.equal(directionOf(f({})), 'charged'); assert.equal(directionOf(f({ netAmount: 42.5 })), 'credited');
  assert.equal(directionOf(f({ rule: 'D3', netAmount: undefined, money: 5 })), null, 'no guess for a rule that does not say');
  const md = reportMarkdown(rep([f({})]), {});
  assert.match(md, /Money: 42\.50 EUR \(needs_review\), an amount charged to you; the lines net to -42\.50 EUR/);
  assert.match(reportMarkdown(rep([f({ netAmount: 42.5 })]), {}), /an amount credited to you; the lines net to 42\.50 EUR/);
  assert.match(caseText(rep([f({})]), f({}), null, { rank: 1 }), /42\.50 EUR, charged \(the lines net to -42\.50 EUR\)/);
});
test('a listing-only finding with an amount does not say it computes no money; one without an amount does', () => {
  assert.ok(!reasonCodesOf(f({})).some((r) => r.code === 'NO_MONEY_BY_DESIGN'));
  assert.ok(reasonCodesOf(f({ money: null, netAmount: undefined })).some((r) => r.code === 'NO_MONEY_BY_DESIGN'));
});
