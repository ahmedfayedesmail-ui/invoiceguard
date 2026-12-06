// Delivery 10, item 4. A confirmation's free-text reason is a person's own words and it is echoed where a client can read it, so it is capped at a
// stated length and stored as plain text (every renderer escapes it). The summary line count is written in words that agree with the number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { append, REASON_CAP } from '../../src/office/confirmations.js';
import { describeSettlement } from '../../src/ingest/summary.js';

const by = { accountId: 'acct-reviewer-1', displayName: 'reviewer-1' };
const at = '2026-12-05T00:00:00.000Z';
const files = [{ index: 0, sha256: 'a'.repeat(64) }, { index: 1, sha256: 'b'.repeat(64) }];

test('REASON-1 a long confirmation reason is cut to the stated cap, not stored whole', () => {
  assert.equal(REASON_CAP, 280, 'the cap is stated as 280 characters');
  const long = 'x'.repeat(5000);
  const out = append([], { settlementId: '9001', action: 'confirm', files, reason: long, by, at });
  assert.equal(out.ok, true);
  assert.equal(out.list.at(-1).reason.length, REASON_CAP, 'the stored reason is the cap, not the pasted text');
});

test('REASON-2 the reason is stored as plain text: markup stays characters, and the cap keeps it from flooding a page', () => {
  const typed = '<script>alert(1)</script> what I checked and why';
  const out = append([], { settlementId: '9001', action: 'confirm', files, reason: typed, by, at });
  assert.equal(out.ok, true);
  assert.equal(out.list.at(-1).reason, typed, 'the stored value is what was typed, as characters, not markup the store acted on');
  const flood = append([], { settlementId: '9001', action: 'confirm', files, reason: '<b>' + 'y'.repeat(9000), by, at });
  assert.equal(flood.list.at(-1).reason.length, REASON_CAP);
  assert.ok(!flood.list.at(-1).reason.includes('</b>'), 'a truncated reason never carries an unclosed tag of its own making');
});

test('REASON-3 one summary line reads as one line, not "1 line(s) were used"', () => {
  const base = { shiftedLines: [], unknownPairs: [], unknownTransactionTypes: [], missingColumns: [], legacyColumnsIgnored: [], encodingIssueCodes: [] };
  const stats = { ...base, summaryRows: 1 };
  const one = describeSettlement({ ok: true, stats, gaps: [] }, 'The file').find((x) => x.code === 'SUMMARY_ROWS');
  assert.ok(one, 'the summary-line item is reported');
  assert.match(one.text, /^1 settlement summary line was used/, 'the singular reads as one line was used: ' + one.text);
  assert.ok(!/line\(s\)/.test(one.text), 'no parenthesised plural: ' + one.text);
  const three = describeSettlement({ ok: true, stats: { ...base, summaryRows: 3 }, gaps: [] }, 'The file').find((x) => x.code === 'SUMMARY_ROWS');
  assert.match(three.text, /^3 settlement summary lines were used/, 'the plural still reads as lines were used: ' + three.text);
});
