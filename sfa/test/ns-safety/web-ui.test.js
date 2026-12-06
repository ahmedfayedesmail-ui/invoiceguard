// NS slice 4 red-first: the seller page (web/ui) never prints a rounded unsafe total, a blank, or 0.00
// for a total that cannot be held exactly. Synthetic Technical validation only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { summarise, moneyMap } from '../../web/ui/model.js';
import { cellsText, claimableLines, firstNumberText } from '../../web/ui/claim.js';
import { summaryOf } from '../../src/report/summary.js';
import { filingOf, partFigure } from '../../web/ui/filing.js';

const bigReport = () => ({
  schemaVersion: 2, ok: true, partial: false,
  findings: [
    { id: 'F1', rule: 'D1', claimState: 'claimable', money: 4.5e15, currency: 'JPY', marketplace: 'Amazon.com', confidence: 'consistent' },
    { id: 'F2', rule: 'D1', claimState: 'claimable', money: 4.6e15, currency: 'JPY', marketplace: 'Amazon.com', confidence: 'consistent' },
  ],
  totals: { byCurrency: { JPY: { claimable: { money: null, minor: null, count: 2, unsafe: true }, needsReview: { money: 0, minor: 0, count: 0 }, estimate: { money: 0, minor: 0, count: 0 } } }, heldNoCurrency: { count: 0 } },
});

test('NS4-1 model.summarise: an unsafe gate cell is unavailable, never a float to print', () => {
  const S = summarise(bigReport());
  assert.equal(S.tiers.confirmed.money.JPY ?? 'x', 'x', 'no money entry, or null, for the unsafe currency');
  assert.ok(S.tiers.confirmed.unsafe?.JPY === true, 'unsafe flag present');
  const txt = moneyMap(S.tiers.confirmed.money);
  assert.ok(txt === null || txt.includes(UNSAFE_TOTAL_TEXT), String(txt));
  assert.ok(!/0\.00/.test(String(txt)));
});

test('NS4-2 model.summarise: a persisted legacy rounded cell (unsafe minor, rounded money) is unavailable', () => {
  const r = bigReport();
  r.totals.byCurrency.JPY.claimable = { money: 9.1e15, minor: 9100000000000000, count: 2 };
  const S = summarise(r);
  const txt = String(moneyMap(S.tiers.confirmed.money));
  assert.ok(!txt.includes('9100000000000000') && !/0\.00/.test(txt), txt);
  assert.ok(S.tiers.confirmed.unsafe?.JPY === true || txt.includes(UNSAFE_TOTAL_TEXT), txt);
});

test('NS4-3 cellsText names an unavailable cell instead of dropping it', () => {
  const txt = cellsText({ JPY: { money: null, minor: null, count: 2, unsafe: true }, EUR: { money: 12.5, minor: 1250, count: 1 } });
  assert.match(txt, /Total unavailable: exceeds exact numeric range/);
  assert.match(txt, /JPY/);
  assert.match(txt, /12\.50 EUR/);
});

test('NS4-4 firstNumberText names the unavailable claimable total instead of "no amount"', () => {
  const txt = firstNumberText(bigReport(), bigReport().totals, 1);
  assert.match(txt, /Total unavailable: exceeds exact numeric range/);
  assert.doesNotMatch(txt, /no amount/);
});

test('NS4-5 claimableLines never prints a blank figure for an unsafe total cell', () => {
  const r = bigReport();
  r.totals.byCurrency.JPY.claimable = { total: { money: null, minor: null, count: 2, unsafe: true }, ready: { minor: 0, count: 0 }, blocked: { money: null, minor: null, count: 2, unsafe: true } };
  const lines = claimableLines(r);
  const jpy = lines.find((l) => l.startsWith('JPY'));
  assert.ok(jpy, JSON.stringify(lines));
  assert.match(jpy, /Total unavailable: exceeds exact numeric range/);
  assert.doesNotMatch(jpy, /JPY: :|: \./);
});

test('NS4-6 filing parts: an unsafe part carries the sentence, never 0.00', () => {
  const sm = summaryOf(bigReport(), { book: { all: () => [] } });
  const fil = filingOf(sm);
  const txt = JSON.stringify(fil) + JSON.stringify(partFigure(fil, 'noRoute')) + JSON.stringify(partFigure(fil, 'held'));
  assert.match(txt, /Total unavailable: exceeds exact numeric range/);
  assert.doesNotMatch(txt, /0\.00 JPY/);
});
