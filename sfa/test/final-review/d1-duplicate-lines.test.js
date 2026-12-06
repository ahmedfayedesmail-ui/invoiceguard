// Final review finding 1 (HIGH, money): byte-identical repeated rows were counted by D1 as separate excess while D8 flagged them as duplicates.
// 5 orders at 6.20, then 5 orders at 9.00 whose rows appear twice. The honest excess is 5 x 2.80 = 14.00. Counting the repeats gave 28.00.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

const audit = (lines) => runAudit({ settlements: [tsv(lines, { mk: 'Amazon.de' })] });
const base = () => run(rep(6.2, 5), 'S1', 0, 1);
const d1 = (r) => r.findings.find((f) => f.rule === 'D1');

test('control: five fee lines once give exactly 14.00', () => {
  const f = d1(audit([...base(), ...run(rep(9, 5), 'S1', 100, 10)]));
  assert.equal(f.money, 14);
});

test('exact repeated fee rows are never counted as separate excess: the finding is held, not claimable, and its money is not in the claimable total', () => {
  const r = audit([...base(), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 10)]);
  assert.ok(r.findings.some((f) => f.rule === 'D8'), 'D8 sees the duplicates');
  const f = d1(r);
  assert.notEqual(f.claimState, 'claimable');
  assert.equal(f.claimable, false);
  assert.ok((f.holds ?? []).some((h) => /identical lines/i.test(h.text)), 'a hold says why');
  assert.equal(r.claimable?.minor ?? 0, 0, 'nothing from this file is claimable');
});

test('no duplicates, no hold: the control stays claimable-or-as-before', () => {
  const f = d1(audit([...base(), ...run(rep(9, 5), 'S1', 100, 10)]));
  assert.ok(!(f.holds ?? []).some((h) => /identical lines/i.test(h.text)));
});

// QA A: rows with a blank order id are skipped by D8, so exact repeats inside one file gave 42.00 claimable with no hold.
const noOrder = (lines) => lines.map((l) => ({ ...l, 'order-id': '' }));
test('exact repeated rows with a blank order id are held too', () => {
  const lines = [...noOrder(base()), ...noOrder(run(rep(9, 5), 'S1', 100, 10)), ...noOrder(run(rep(9, 5), 'S1', 100, 10))];
  const f = d1(audit(lines));
  if (!f) return assert.ok(true); // no D1 finding at all is also safe
  assert.notEqual(f.claimState, 'claimable'); assert.equal(f.claimable, false);
  assert.ok((f.holds ?? []).some((h) => /identical lines/i.test(h.text)));
});

// QA D1/D4: the hold is scoped by SKU and currency, and its code is NEEDS_REVIEW.
test('the hold code is NEEDS_REVIEW', () => {
  const f = d1(audit([...base(), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 10)]));
  assert.ok((f.holds ?? []).some((h) => h.code === 'NEEDS_REVIEW' && /identical lines/i.test(h.text)));
});
test('a duplicate in one currency does not hold the other currency, and the reverse', () => {
  const eur = [...base(), ...run(rep(9, 5), 'S1', 100, 10)];
  const usdBase = () => run(rep(6.2, 5), 'S1', 50, 1); // other order ids than the EUR file, so the files do not overlap
  const usd = (dupe) => tsv([...usdBase(), ...run(rep(9, 5), 'S1', 150, 10), ...(dupe ? run(rep(9, 5), 'S1', 150, 10) : [])], { cur: 'USD', mk: 'Amazon.com', sid: '9002' });
  const eurFile = tsv(eur, { mk: 'Amazon.de' });
  for (const [dupUsd, label] of [[true, 'USD duplicated, EUR clean'], [false, 'both clean']]) {
    const r = runAudit({ settlements: [eurFile, usd(dupUsd)] });
    const e = r.findings.find((f) => f.rule === 'D1' && f.currency === 'EUR'), u = r.findings.find((f) => f.rule === 'D1' && f.currency === 'USD');
    assert.ok(e && u, label);
    assert.ok(!(e.holds ?? []).some((h) => /identical lines/i.test(h.text)), label + ': EUR must not be held');
    assert.equal((u.holds ?? []).some((h) => /identical lines/i.test(h.text)), dupUsd, label + ': USD hold');
  }
  const eurDup = tsv([...eur, ...run(rep(9, 5), 'S1', 100, 10)], { mk: 'Amazon.de' });
  const r2 = runAudit({ settlements: [eurDup, usd(false)] });
  const e2 = r2.findings.find((f) => f.rule === 'D1' && f.currency === 'EUR'), u2 = r2.findings.find((f) => f.rule === 'D1' && f.currency === 'USD');
  assert.ok((e2.holds ?? []).some((h) => /identical lines/i.test(h.text)), 'EUR duplicated is held');
  assert.ok(!(u2.holds ?? []).some((h) => /identical lines/i.test(h.text)), 'USD clean is not held');
});

// QA B, closed in round 2: near-duplicates (same order, item, amount and quantity, another posting day) can be real separate charges, so they are never claimed silently: the finding is held for review, with no claimable figure.
test('near-duplicate fee rows that differ only in the posting day hold the finding for review (not claimable)', () => {
  const f = d1(audit([...base(), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 11)]));
  assert.notEqual(f.claimState, 'claimable');
  assert.equal(f.claimable, false);
  assert.ok((f.holds ?? []).some((h) => h.nearDupLines), 'a hold names the near-duplicate lines');
  assert.ok((f.holds ?? []).every((h) => h.code), 'every hold carries a code');
});
