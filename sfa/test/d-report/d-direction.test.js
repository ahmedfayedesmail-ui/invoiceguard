// A credit and a charge are opposite actions: the sign survives in words, and a finding that shows an amount never
// also says it computes no money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMarkdown, caseText, reasonCodesOf, directionOf } from '../../src/report/index.js';

const f = (o) => ({ id: 'x', rule: 'D7', kind: 'unclassified_lines', title: '1 line total -42.50 EUR', formula: 'sum = -42.50 EUR', doesNotProve: 'limits', assumptions: [], refs: [], refsTotal: 0, claimState: 'needs_review', currency: 'EUR', money: 42.5, netAmount: -42.5, confidence: 'listing only', confidenceCode: 'listing_only', ...o });
const rep = (fs) => ({ schemaVersion: 2, ok: true, dataQuality: [], findings: fs, health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, params: {} });

test('direction is said in words, from the engine sign, in report.md and the case text', () => {
  assert.equal(directionOf(f({})), 'charged'); assert.equal(directionOf(f({ netAmount: 42.5 })), 'credited');
  assert.equal(directionOf(f({ netDirection: 'credit', netAmount: -1 })), 'credited', 'the engine\'s netDirection wins');
  assert.equal(directionOf(f({ netDirection: 'not_stated', netAmount: undefined })), null, 'not_stated is not guessed');
  assert.ok(!/Money:[^\n]*-42\.50/.test(reportMarkdown(rep([f({})]), {})), 'a minus sign in the money line reads as a loss');
  assert.equal(directionOf(f({ rule: 'D3', netAmount: undefined, money: 5 })), null, 'no guess for a rule that does not say');
  const md = reportMarkdown(rep([f({})]), {});
  assert.match(md, /Money: 42\.50 EUR \(needs_review\), an amount charged to you; in your file these lines add up to charges of 42\.50 EUR in total/);
  assert.match(reportMarkdown(rep([f({ netAmount: 42.5 })]), {}), /an amount credited to you; in your file these lines add up to credits of 42\.50 EUR in total/);
  assert.match(caseText(rep([f({})]), f({}), null, { rank: 1 }), /42\.50 EUR, an amount charged to you; in your file these lines add up to charges of 42\.50 EUR in total/);
});
test('a listing-only finding with an amount does not say it computes no money; one without an amount does', () => {
  assert.ok(!reasonCodesOf(f({})).some((r) => r.code === 'NO_MONEY_BY_DESIGN'));
  assert.ok(reasonCodesOf(f({ money: null, netAmount: undefined })).some((r) => r.code === 'NO_MONEY_BY_DESIGN'));
});

test('confidence is read from the engine code: an unknown or missing code reads as the least sure, never as sure; the label text decides nothing', () => {
  const low = (o) => reasonCodesOf(f(o)).some((r) => r.code === 'LOW_CONFIDENCE');
  assert.ok(!low({ confidence: 'anything', confidenceCode: 'pattern' }));
  assert.ok(low({ confidence: 'listing only', confidenceCode: 'unspecified' }), 'unspecified is least sure');
  assert.ok(low({ confidence: 'listing only', confidenceCode: undefined }), 'a missing code is least sure');
  assert.ok(low({ confidenceCode: 'made_up_code' }), 'an unknown code is least sure');
  assert.ok(low({ confidence: 'sure', confidenceCode: 'limited' }), 'limited is read from the code');
  assert.ok(!low({ confidence: 'limited', confidenceCode: 'consistent' }), 'the label text decides nothing');
  assert.ok(!low({ confidenceCode: 'verify_baseline' }));
  // the old label no longer decides listing-only: the code does
  assert.ok(reasonCodesOf(f({ money: null, netAmount: undefined, confidence: 'something else', confidenceCode: 'listing_only' })).some((r) => r.code === 'NO_MONEY_BY_DESIGN'));
  assert.ok(!reasonCodesOf(f({ money: null, netAmount: undefined, confidence: 'listing only', confidenceCode: 'pattern', claimState: 'needs_review' })).some((r) => r.code === 'NO_MONEY_BY_DESIGN'));
});
