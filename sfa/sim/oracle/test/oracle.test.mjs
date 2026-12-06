import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runOracle, parseAmount, parseDay } from '../oracle.mjs';
const rd = (n) => ({ name: n, text: readFileSync(new URL('./data/' + n, import.meta.url), 'utf8') });

test('parseAmount hand cases', () => {
  const p = (s, c = 'EUR') => parseAmount(s, c);
  assert.equal(p('95,00').minor, 9500n);
  assert.equal(p('95.00').minor, 9500n);
  assert.equal(p('1.234,56').minor, 123456n);
  assert.equal(p('1,234.56').minor, 123456n);
  assert.equal(p('-0,5').minor, -50n);
  assert.equal(p('(3.00)').minor, -300n);
  assert.equal(p('1,234', 'JPY').minor, 1234n);
  assert.equal(p('1,234', 'JPY').ambiguous, true);
  assert.equal(p('1,234,567.89').minor, 123456789n);
  assert.ok(p('1.2.3').bad); assert.ok(p('12,345.678').bad); assert.ok(p('abc').bad);
  assert.ok(p('').empty);
  assert.equal(p('1.234', 'KWD').minor, 1234n);
});
test('parseDay', () => {
  assert.equal(parseDay('2026-01-05T10:00:00Z'), '2026-01-05');
  assert.equal(parseDay('05.01.2026 10:00:00 UTC'), '2026-01-05');
  assert.equal(parseDay('nope'), null);
});
test('A: US file, hand-computed (rows 12, step excess 240, dup excess 1000, reversal 150)', () => {
  const o = runOracle([rd('a-us.tsv')], rd('a-preview-old.tsv'));
  const S = o.currencies.USD.stores['Amazon.com'];
  assert.equal(S.rowCount, 12);
  assert.deepEqual(S.sums['ItemFees|FBAPerUnitFulfillmentFee'], { minor: '-2340', lines: 6 });
  assert.deepEqual(S.sums['ItemFees|Commission'], { minor: '0', lines: 2 });
  assert.deepEqual(S.sums['ItemPrice|Principal'], { minor: '4000', lines: 3 });
  assert.deepEqual(S.sums['|'], undefined);
  const x = S.skus.X; assert.equal(x.lines, 6); assert.equal(x.steps.length, 1);
  const st = x.steps[0];
  assert.equal(st.excessMinor, '240'); assert.deepEqual(st.excessExact, { num: '240', den: '1' });
  assert.equal(st.unitsNew, '4'); assert.equal(st.direction, 'up'); assert.equal(st.boundaryDayMixed, false);
  assert.equal(st.status, 'claimable'); assert.equal(st.claimableMinor, '240');
  assert.equal(S.claimableTotalMinor, '240'); assert.equal(S.needsReviewExcessMinor, '0');
  assert.equal(S.duplicateGroups.length, 1); assert.equal(S.duplicateGroups[0].excessMinor, '1000'); assert.equal(S.duplicateGroups[0].count, 2);
  assert.equal(S.refundReversals.length, 1); assert.equal(S.refundReversals[0].amountMinor, '150'); assert.equal(S.refundReversals[0].originalFeeFound, true);
  assert.equal(x.series.length, 6);
});
test('A: policy reasons', () => {
  const none = runOracle([rd('a-us.tsv')]).currencies.USD.stores['Amazon.com'];
  assert.equal(none.skus.X.steps[0].reason, 'NO_FEE_PREVIEW'); assert.equal(none.claimableTotalMinor, '0'); assert.equal(none.needsReviewExcessMinor, '240');
  const nw = runOracle([rd('a-us.tsv')], rd('a-preview-new.tsv')).currencies.USD.stores['Amazon.com'];
  assert.equal(nw.skus.X.steps[0].reason, 'PREVIEW_EXPECTS_CHARGED_LEVEL'); assert.equal(nw.claimableTotalMinor, '0');
});
test('B: EU decimal comma, dotted dates, 5% boundary, short side, under 5%', () => {
  const o = runOracle([rd('b-eu.tsv')]);
  const S = o.currencies.EUR.stores['Amazon.es'];
  assert.equal(S.rowCount, 18);
  assert.equal(S.sums['ItemPrice|Principal'].minor, '123456');
  assert.equal(S.sums['ItemFees|FBAPerUnitFulfillmentFee'].minor, String(-(3 * 200 + 3 * 210 + 3 * 300 + 3 * 314 + 3 * 200 + 2 * 400)));
  assert.equal(S.skus.Y.steps.length, 1); assert.equal(S.skus.Y.steps[0].excessMinor, '30');
  assert.equal(S.skus.Y.steps[0].status, 'needs_review'); assert.equal(S.skus.Y.steps[0].reason, 'NO_VERIFIED_ROUTE');
  assert.equal(S.skus.Z.steps.length, 0); assert.equal(S.skus.W.steps.length, 0);
  assert.equal(S.claimableTotalMinor, '0');
});
test('C: quoted comma file with CRLF, down step', () => {
  const o = runOracle([rd('c-quoted.csv')]);
  const S = o.currencies.USD.stores['Amazon.com'];
  assert.equal(o.files[0].delimiter, 'comma'); assert.equal(S.rowCount, 6);
  const st = S.skus.V.steps[0]; assert.equal(st.direction, 'down'); assert.equal(st.excessMinor, '-300'); assert.equal(st.reason, 'NO_FEE_PREVIEW');
  assert.equal(S.skus.V.stepExcessTotalMinor, '0');
});
test('multi-file: currencies separate, files counted, USD from A and C merge per store', () => {
  const o = runOracle([rd('a-us.tsv'), rd('b-eu.tsv'), rd('c-quoted.csv')]);
  assert.deepEqual(Object.keys(o.currencies).sort(), ['EUR', 'USD']);
  assert.equal(o.currencies.USD.stores['Amazon.com'].rowCount, 18);
  assert.deepEqual(o.files.map((f) => f.rows), [12, 18, 6]);
});
test('refused file: no amount column; and exact duplicates across files', () => {
  const o = runOracle([{ name: 'bad', text: 'a\tb\n1\t2\n' }, rd('a-us.tsv'), rd('a-us.tsv')]);
  assert.equal(o.files[0].refused, 'MISSING_AMOUNT_OR_CURRENCY_COLUMN');
  const S = o.currencies.USD.stores['Amazon.com'];
  assert.equal(S.rowCount, 24);
  assert.equal(S.duplicateGroups.length, 10); assert.equal(S.duplicateGroups.find((g) => g.order === "O7").excessMinor, "3000");
});

const H2 = 'settlement-id\ttransaction-type\torder-id\tmarketplace-name\tamount-type\tamount-description\tamount\tposted-date\torder-item-code\tsku\tquantity-purchased\tcurrency';
const fr = (o, amt, day, q, tt = 'Order') => ['S', tt, o, 'Amazon.com', 'ItemFees', 'FBAPerUnitFulfillmentFee', amt, day, 'I' + o, 'N', q, 'USD'].join('\t');
test('same level with different quantities is ONE level (no false mixed day)', () => {
  const t = [H2, fr('A1', '-3.00', '2026-01-01', '1'), fr('A2', '-3.00', '2026-01-02', '1'), fr('A3', '-3.00', '2026-01-03', '1'),
    fr('B1', '-8.00', '2026-01-04', '2'), fr('B2', '-4.00', '2026-01-04', '1'), fr('B3', '-4.00', '2026-01-05', '1')].join('\n');
  const st = runOracle([{ name: 'm', text: t }]).currencies.USD.stores['Amazon.com'].skus.N.steps[0];
  assert.equal(st.boundaryDayMixed, false); assert.equal(st.excessMinor, '400'); assert.equal(st.unitsNew, '4');
});
test('a genuinely mixed boundary day is flagged', () => {
  const t = [H2, fr('A1', '-3.00', '2026-01-01', '1'), fr('A2', '-3.00', '2026-01-02', '1'), fr('A3', '-3.00', '2026-01-04', '1'),
    fr('B1', '-4.00', '2026-01-04', '1'), fr('B2', '-4.00', '2026-01-05', '1'), fr('B3', '-4.00', '2026-01-06', '1')].join('\n');
  assert.equal(runOracle([{ name: 'm', text: t }]).currencies.USD.stores['Amazon.com'].skus.N.steps[0].boundaryDayMixed, true);
});
test('R5b refund netting: refunded new-level unit leaves the excess (gross 300, net 200)', () => {
  const t = [H2, fr('A1', '-3.00', '2026-01-01', '1'), fr('A2', '-3.00', '2026-01-02', '1'), fr('A3', '-3.00', '2026-01-03', '1'),
    fr('B1', '-4.00', '2026-01-04', '1'), fr('B2', '-4.00', '2026-01-05', '1'), fr('B3', '-4.00', '2026-01-06', '1'), fr('B1', '4.00', '2026-01-09', '1', 'Refund')].join('\n');
  const st = runOracle([{ name: 'm', text: t }]).currencies.USD.stores['Amazon.com'].skus.N.steps[0];
  assert.equal(st.excessGrossMinor, '300'); assert.equal(st.excessMinor, '200'); assert.equal(st.refundReversedFeeMinor, '400');
});
