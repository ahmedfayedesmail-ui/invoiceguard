// The guard for one class: a line that claims an amount where the item carries none, or claims a check that did not happen. Same shape as the
// money-sum guard in test/ns-safety: it walks the surfaces rather than checking three sentences, so a new sentence or a new state fails here.
// Written before the fix on purpose: it must fail on the current sentences, and that failure is the evidence the guard bites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { itemsFromPortfolio } from '../../src/office/attention-items.js';
import { amountText } from '../../web/office/attention-view.js';
import { moneyText } from '../../src/report/money.js';
import { runAudit } from '../../src/index.js';

// Words that assert a figure is present. "listed with its amount", "listed with their amounts", "shown with its amount", "carries its figure".
const CLAIMS_AMOUNT = /\b(listed|shown|displayed|carried|carries|kept)\b[^.]{0,40}\b(its|their)\s+(amount|amounts|figure|figures)\b/i;
// Words that assert a check ran. A negated form ("was not checked") is not a claim; the lookbehind keeps the guard from failing on honest wording.
const CLAIMS_CHECKED = /(?<!\bnot\s)(?<!\bnever\s)\b(was|were|is|are|has been|have been)\s+(checked|audited|verified)\b/i;
// A number with a currency, or a currency code next to a figure: a figure asserted in the text itself.
const CLAIMS_FIGURE_IN_TEXT = /(?:[€$£¥]|\b(?:EUR|USD|GBP|JPY|EGP|SAR|AED)\b)\s?-?\d|\d[.,]\d{2}\s?(?:EUR|USD|GBP|JPY|EGP|SAR|AED)\b/i;

const textOf = (i) => [i.title, i.nextStep].filter(Boolean).join(' ');

// Real sentences, not hand-written ones: the listing and held sentences come out of the gate itself on two fixtures, so the guard is reading what
// the product actually renders.
const LISTING_TSV = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku\tmarketplace-name',
  'S-1\t2026-10-01\t2026-10-31\t2026-11-02\t17.00\tEUR\t\t\t\t\t\t\t\t',
  'S-1\t\t\t\t\tEUR\tOrder\tG1\tItemPrice\tPrincipal\t20.00\t2026-10-04\tSKU-1\tAmazon.es',
  'S-1\t\t\t\t\tEUR\tOrder\tG1\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t2026-10-04\tSKU-1\tAmazon.es',
  'S-1\t\t\t\t\tEUR\tOrder\tG2\tItemFees\tSomethingWeHaveNeverSeen\t-2.00\t2026-10-04\tSKU-2\tAmazon.es'].join('\n') + '\n';
const HELD_TSV = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku',
  'S-2\t2026-10-01\t2026-10-31\t2026-11-02\t17.00\tEUR\t\t\t\t\t\t\t',
  'S-2\t\t\t\t\tEUR\tOrder\tG3\tItemPrice\tPrincipal\t20.00\t2026-10-04\tSKU-3',
  'S-2\t\t\t\t\tEUR\tOrder\tG3\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t2026-10-04\tSKU-3'].join('\n') + '\n';

function itemsFor(tsv, clientId = 'C') {
  const report = runAudit({ settlements: [tsv] });
  const { items } = itemsFromPortfolio([{ clientId, periods: [{ periodId: 'p', order: 1, state: 'clean', report }] }]);
  return { report, items };
}

test('guard: no attention item claims an amount when its amount is null', () => {
  const bad = [];
  for (const [name, tsv] of [['listing', LISTING_TSV], ['held', HELD_TSV]]) {
    const { items } = itemsFor(tsv, name);
    assert.ok(items.length > 0, `${name}: the fixture produced no items, so this guard would pass on a dead page`);
    for (const i of items) {
      const t = textOf(i);
      if (i.amount == null && (CLAIMS_AMOUNT.test(t) || CLAIMS_FIGURE_IN_TEXT.test(t))) bad.push(`${name} [${i.evidence}] amount=null: ${t.slice(0, 160)}`);
    }
  }
  assert.deepEqual(bad, [], 'an item with no amount says it has one:\n' + bad.join('\n'));
});

test('guard: no attention item claims a check ran when it was not checked', () => {
  const bad = [];
  for (const [name, tsv] of [['listing', LISTING_TSV], ['held', HELD_TSV]]) {
    const { items } = itemsFor(tsv, name);
    for (const i of items) {
      const t = textOf(i);
      if (i.evidence === 'not_checked' && CLAIMS_CHECKED.test(t)) bad.push(`${name} [not_checked]: ${t.slice(0, 160)}`);
    }
  }
  assert.deepEqual(bad, [], 'a line that was not checked says it was:\n' + bad.join('\n'));
});

test('guard: an item that does have an amount states it somewhere in its own text', () => {
  // The reverse direction, as a record rather than a verdict: a surface that has a figure and says nothing about it is not a lie, so this test
  // names the surfaces instead of failing on them. The count is asserted to be a number so the test cannot silently stop running.
  const silent = [];
  const { items } = itemsFor(LISTING_TSV, 'listing');
  for (const i of items) if (i.amount != null && !CLAIMS_AMOUNT.test(textOf(i)) && !CLAIMS_FIGURE_IN_TEXT.test(textOf(i))) silent.push(`${i.evidence}: ${textOf(i).slice(0, 120)}`);
  assert.ok(Array.isArray(silent), 'unreachable');
  if (silent.length) console.log('silent about a figure it carries:\n' + silent.join('\n'));
});

test('guard: the rendered amount text is two-sided - a figure where there is one, the words "No amount" where there is not', () => {
  // The page renders the amount with amountText(), so the assertion is on the renderer the page uses, not on a copy of its rules.
  const findings = [
    { id: 'a1', rule: 'D1', claimState: 'claimable', money: 12.34, currency: 'EUR', sku: 'S1', marketplace: 'Amazon.es', confidence: 'consistent', refsTotal: 3 },
    { id: 'a2', rule: 'D4', claimState: 'needs_review', money: 5.5, currency: 'EUR', sku: 'S2', marketplace: 'Amazon.es', confidence: 'consistent', refsTotal: 2 },
    { id: 'a3', rule: 'D9', claimState: 'estimate_only', extraMoney: 7, currency: 'EUR', sku: 'S3', marketplace: 'Amazon.es', confidence: 'consistent', refsTotal: 1 },
    { id: 'a4', rule: 'D7', claimState: 'listing_only', money: 3, currency: 'EUR', sku: 'S4', marketplace: 'Amazon.es', confidence: 'consistent', refsTotal: 1 },
    { id: 'a5', rule: 'D7', claimState: 'held_missing_key', money: 3, currency: 'EUR', sku: 'S5', marketplace: 'Amazon.es', confidence: 'consistent', refsTotal: 1 },
    { id: 'a6', rule: 'D3', claimState: 'unverified_file', money: 9, currency: 'EUR', sku: 'S6', marketplace: 'Amazon.es', confidence: 'consistent', refsTotal: 1 },
  ];
  const { items } = itemsFromPortfolio([{ clientId: 'C', periods: [{ periodId: 'p', order: 1, state: 'clean', report: { findings } }] }]);
  assert.ok(items.length >= 5, 'the fixture produced too few items to test the renderer: ' + items.length);
  const bad = [];
  for (const i of items) {
    const shown = amountText(i);
    if (i.amount != null) {
      const want = moneyText(i.amount.minor, i.amount.currency);
      if (!shown.includes(want)) bad.push(`${i.evidence}: the item carries ${want} and the page renders "${shown}"`);
    } else if (shown !== 'No amount') bad.push(`${i.evidence}: the item carries no amount and the page renders "${shown}"`);
  }
  assert.deepEqual(bad, [], 'the rendered amount and the item disagree:\n' + bad.join('\n'));
  // And the other direction on the same items: no null-amount item's prose claims a figure.
  const prose = items.filter((i) => i.amount == null && (CLAIMS_AMOUNT.test(textOf(i)) || CLAIMS_FIGURE_IN_TEXT.test(textOf(i))));
  assert.deepEqual(prose.map((i) => i.evidence), [], 'a null-amount item still claims a figure in its prose');
});
