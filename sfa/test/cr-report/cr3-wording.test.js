// CR3: wording. No sentence accuses Amazon, and no sentence says Amazon owes money for
// unproven (needs-review or estimate) items. Contract point 3. RED until the adapter is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientReport, textOf } from './adapter.js';
import { canonicalInput, BUCKETS } from './fixture.js';
import { renderingsOf, figureRe, sentencesOf } from './helpers.js';

// Amazon-directed accusation is banned anywhere in the document, for any figure.
const ACCUSE_RES = [
  { re: /\bamazon owes\b/i, why: 'says Amazon owes' },
  { re: /\bamazon must (pay|refund|reimburse|compensate)\b/i, why: 'says Amazon must pay' },
  { re: /\bamazon has to (pay|refund|reimburse)\b/i, why: 'says Amazon has to pay' },
  { re: /\bamazon (is|was|has been) liable\b/i, why: 'says Amazon is liable' },
  { re: /\bamazon (stole|cheated|took your money)\b/i, why: 'accuses Amazon of theft' },
  { re: /\bamazon broke the (law|rules)\b/i, why: 'accuses Amazon of breaking the law' },
  { re: /\billegally charged\b/i, why: 'says the charges were illegal' },
];

// Owes-style wording banned in any sentence carrying an unproven figure.
const OWES_RES = [
  { re: /\bowes?\b/i, why: 'owes' },
  { re: /\bliable\b/i, why: 'liable' },
  { re: /\bmust (pay|refund|reimburse)\b/i, why: 'must pay' },
  { re: /\byou are owed\b/i, why: 'you are owed' },
];

const UNPROVEN = Object.entries(BUCKETS).flatMap(([cur, b]) => [
  ...(b.needsReview.minor || b.needsReview.count ? [{ currency: cur, minor: b.needsReview.minor, bucket: 'needs-review' }] : []),
  ...(b.estimate.minor || b.estimate.count ? [{ currency: cur, minor: b.estimate.minor, bucket: 'estimate' }] : []),
]);

test('CR3 no sentence anywhere accuses Amazon', async () => {
  const doc = await buildClientReport(canonicalInput());
  for (const s of sentencesOf(textOf(doc))) {
    for (const { re, why } of ACCUSE_RES) {
      assert.ok(!re.test(s), `wording breach (${why}): "${s.slice(0, 200)}"`);
    }
  }
});

test('CR3 no sentence ties an unproven figure to money Amazon owes', async () => {
  const doc = await buildClientReport(canonicalInput());
  for (const s of sentencesOf(textOf(doc))) {
    const unproven = UNPROVEN.filter(({ currency, minor }) => renderingsOf(minor, currency).some((r) => figureRe(r).test(s)));
    if (!unproven.length) continue;
    for (const { re, why } of OWES_RES) {
      assert.ok(!re.test(s),
        `sentence with an unproven figure (${unproven.map((u) => u.bucket).join(',')}) says "${why}": "${s.slice(0, 200)}"`);
    }
  }
});
