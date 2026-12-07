// Workstream D: evidence replay. For every finding whose figure can be rebuilt from its own evidence CSV,
// rebuild it using only the cells in that file and the inputs the finding states, in integer cents, and
// require the stated figure. A failure names the cited rows and both amounts, so the wrong number is
// visible without re-deriving anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, evidenceBlocks } from './d-helpers.js';
import { evidenceCsv, refsOf, toMinor, numOrNull } from '../../src/report/index.js';

const cents = (x, cur) => toMinor(x, cur);
const rowsText = (blk, header) => blk.rows.map((r, i) => `${blk.roles[i]} ${r[1]}:${r[2]} amount ${r[3 + header.indexOf('amount')]}`).join('; ');

/** Rebuilds one finding from its own evidence rows and asserts the stated figure. */
function replayOne(f, book) {
  const refs = refsOf(f, book);
  const blk = evidenceBlocks(evidenceCsv(f, book, { refs }))[0];
  const header = blk.header.slice(3);
  const at = (row, n) => row[3 + header.indexOf(n)];
  const cited = blk.rows.filter((_, i) => blk.roles[i] === 'cited');
  const shown = `${f.rule} ${f.id}: rows [${rowsText(blk, header)}]`;
  const cur = f.currency;
  let rebuilt;
  if (f.rule === 'D1') {
    rebuilt = 0;
    for (const row of cited) {
  const q = numOrNull(at(row, 'quantity-purchased')); const a = numOrNull(at(row, 'amount'));
  assert.ok(q > 0 && a != null, `${shown}: cited row ${row[1]}:${row[2]} has no quantity or amount to replay`);
  // units x (per-unit charged - earlier per-unit), in cents: charged per unit = -amount / q
  rebuilt += Math.round(cents(-a, cur) - q * cents(f.baselinePerUnit, cur));
    }
    const stated = cents(f.grossMoney ?? f.money, cur);
    assert.ok(Math.abs(rebuilt - stated) <= cited.length, `${shown}: rebuilt ${rebuilt} cents from the cited rows, finding states ${stated} cents`);
    const deducted = stated - cents(f.money, cur);
    const reversals = blk.rows.filter((_, i) => blk.roles[i] === 'reversal').reduce((s, r) => s + Math.abs(cents(numOrNull(at(r, 'amount')) ?? 0, cur)), 0);
    assert.ok(deducted >= 0, `${shown}: money ${f.money} is above the gross ${f.grossMoney}`);
    assert.ok(deducted <= reversals + cited.length, `${shown}: ${deducted} cents were deducted but the evidence shows only ${reversals} cents of reversal rows`);
    if (!reversals) assert.ok(deducted <= cited.length, `${shown}: a deduction of ${deducted} cents with no reversal row in the evidence`);
  } else if (f.rule === 'D7') {
    // The engine states a signed netAmount (a credit is negative) and may leave money null: replay the signed figure.
    const sum = cited.reduce((s, r) => s + cents(numOrNull(at(r, 'amount')), cur), 0);
    if (typeof f.netAmount === 'number') {
      assert.equal(sum, cents(f.netAmount, cur), `${shown}: cited rows add to ${sum} cents, finding states netAmount ${cents(f.netAmount, cur)} cents`);
    } else {
      rebuilt = -sum;
      assert.equal(rebuilt, cents(f.money, cur), `${shown}: rebuilt ${rebuilt} cents, finding states ${cents(f.money, cur)} cents`);
    }
  } else {
    const a = cents(numOrNull(at(cited[0], 'amount')), cur);
    // The engine states the repeats as a signed netAmount (a charge is negative) and may leave money null.
    if (typeof f.netAmount === 'number') {
      rebuilt = a * (f.refsTotal - 1);
      assert.equal(rebuilt, cents(f.netAmount, cur), `${shown}: rebuilt ${rebuilt} cents (one line x ${f.refsTotal - 1} repeats), finding states netAmount ${cents(f.netAmount, cur)} cents`);
    } else {
      rebuilt = -a * (f.refsTotal - 1);
      assert.equal(rebuilt, cents(f.money, cur), `${shown}: rebuilt ${rebuilt} cents (one line x ${f.refsTotal - 1} repeats), finding states ${cents(f.money, cur)} cents`);
    }
  }
}

for (const [label, opts] of [['seed 41', {}], ['seed 7', { seed: 7 }], ['seed 99', { seed: 99 }]]) {
  test(`every rebuildable figure comes back from its own evidence rows (${label})`, () => {
    const { report, book } = fixture(opts);
    let replayed = 0;
    for (const f of report.findings) {
      if (!['D1', 'D7', 'D8'].includes(f.rule) || typeof f.money !== 'number' && typeof f.netAmount !== 'number') continue;
      replayOne(f, book);
      replayed++;
    }
    assert.ok(replayed >= 2, `only ${replayed} findings were replayed: the check would be vacuous`);
  });
}


test('a finding whose stated figure is one cent off is caught, naming the rows and both amounts', () => {
  const { report, book } = fixture();
  let checked = 0;
  for (const rule of ['D7', 'D8']) {
    const f = report.findings.find((x) => x.rule === rule);
    const key = typeof f.netAmount === 'number' ? 'netAmount' : typeof f.money === 'number' ? 'money' : null;
    if (!key) continue; // the engine states no figure for this finding: nothing to replay
    replayOne(f, book); // the true figure passes
    checked++;
    assert.throws(() => replayOne({ ...f, [key]: Math.round((f[key] + 0.01) * 100) / 100 }, book), (e) => /\d+ cents/.test(e.message) && /finding states[^,]* -?\d+ cents/.test(e.message) && /cited \S+:\d+ amount/.test(e.message), `${rule}: the failure must name rows and both amounts`);
  }
  assert.ok(checked >= 1, 'no D7 or D8 finding carried a figure: the check would be vacuous');
});
