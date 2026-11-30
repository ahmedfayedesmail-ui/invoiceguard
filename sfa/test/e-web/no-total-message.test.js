// Round 2, item 1: a healthy file whose findings carry no money figure must not be told "the total written in the file could not be read" and "the findings are held". The message follows the file's own status (report.reliable, report.completenessChecked), not the absence of a totals entry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimableLines } from '../../web/ui/claim.js';
const rep = (extra) => ({ findings: [{ currency: 'EUR', claimState: 'listing_only' }, { currency: 'EUR', claimState: 'listing_only' }], totals: { byCurrency: {} }, ...extra });
test('healthy file, listed lines with no money: no "could not be read", no "held", still not a zero', () => {
  const t = claimableLines(rep({ reliable: true, completenessChecked: true })).join(' ');
  assert.match(t, /EUR/); assert.match(t, /not a zero/i);
  assert.doesNotMatch(t, /could not be read/i); assert.doesNotMatch(t, /\bheld\b/i);
});
test('a file that does not add up keeps the file-problem message', () => {
  const t = claimableLines(rep({ reliable: false, completenessChecked: true })).join(' ');
  assert.match(t, /could not be read/i); assert.match(t, /held/i);
});
test('a file whose completeness could not be checked keeps the file-problem message', () => {
  const t = claimableLines(rep({ reliable: true, completenessChecked: false })).join(' ');
  assert.match(t, /held/i);
});
test('a report that does not say anything about the file status is treated as a problem (fail closed)', () => {
  const t = claimableLines(rep({})).join(' ');
  assert.match(t, /held/i);
});
test('a missing field fails closed: completenessChecked true with reliable missing, and reliable true with completenessChecked missing, are both file problems', () => {
  for (const extra of [{ completenessChecked: true }, { reliable: true }]) assert.match(claimableLines(rep(extra)).join(' '), /held/i, JSON.stringify(extra));
});
// Security P1-1: listing findings that carry money, and partial files.
const repM = (extra, f0 = {}) => ({ findings: [{ currency: 'EUR', claimState: 'listing_only', extraMoney: 13.5, ...f0 }], totals: { byCurrency: {} }, reliable: true, completenessChecked: true, ...extra });
test('listing lines that carry an amount: never "no money figure"; says the amounts are on the cards, not in a total', () => {
  for (const f0 of [{ extraMoney: 13.5 }, { money: 13.5, extraMoney: undefined }]) {
    const t = claimableLines(repM({}, f0)).join(' ');
    assert.doesNotMatch(t, /no money figure/i, t); assert.match(t, /shown on their cards, not in any total/i, t); assert.match(t, /not a zero/i);
  }
});
test('a partial file (rows skipped) never says the file adds up with no problem', () => {
  const t = claimableLines({ ...repM({ partial: true }, { extraMoney: undefined }) }).join(' ');
  assert.doesNotMatch(t, /adds up and no file problem/i, t); assert.match(t, /not a zero/i);
});
