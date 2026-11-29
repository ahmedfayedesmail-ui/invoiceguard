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

import { packCitationLines as _pcl } from '../../src/report/citation.js';
import { reportMarkdown as _rm, caseText as _ct } from '../../src/report/index.js';
test('a pack citation is read from the finding: our boundary says ours, Amazon\'s date says Amazon\'s, a missing citation is normal', () => {
  const cite = (o) => ({ packId: 'p', sourceUrls: ['https://example.test/rate-card.pdf'], publishedOn: '2026-10-14', accessedOn: '2026-11-29', validFrom: '2026-01-01', validTo: null, periodEndDate: '2027-01-14', periodEndSource: 'ours', ...o });
  const ours = _pcl({ packCitation: cite({}) }).join('\n');
  assert.match(ours, /our own boundary/); assert.doesNotMatch(ours, /Amazon states that/);
  assert.match(ours, /https:\/\/example\.test\/rate-card\.pdf \(published 2026-10-14, read 2026-11-29\)/);
  const theirs = _pcl({ packCitation: cite({ periodEndSource: 'amazon_stated' }) }).join('\n');
  assert.match(theirs, /Amazon states that the peak period ends 2027-01-14/); assert.doesNotMatch(theirs, /our own boundary/);
  const unknown = _pcl({ packCitation: cite({ periodEndSource: 'something' }) }).join('\n');
  assert.match(unknown, /do not know whose date/); assert.doesNotMatch(unknown, /Amazon states|our own boundary/);
  assert.deepEqual(_pcl({}), []); assert.deepEqual(_pcl({ packCitation: null }), []);
  const bad = _pcl({ packCitation: cite({ sourceUrls: ['javascript:alert(1)', 'http://x.invalid', 'https://ok.test/a b'], periodEndDate: 'soon' }) }).join('\n');
  assert.ok(!/javascript|x\.invalid|ok\.test|soon/.test(bad), 'only https addresses and real dates print');
  const d9 = { id: 'D9:x', rule: 'D9', kind: 'tier_crossing', title: 't', currency: 'EUR', extraMoney: 3, claimState: 'estimate_only', claimable: false, refs: [], refsTotal: 0, assumptions: [], marketplace: 'UK', confidence: 'depends on your numbers', confidenceCode: 'own_numbers', formula: 'f', doesNotProve: 'x', packCitation: cite({}) };
  assert.match(_rm({ ok: true, findings: [d9] }, {}), /our own boundary/);
  assert.match(_ct({ ok: true, findings: [d9] }, d9, null, { rank: 1 }), /our own boundary/);
});
