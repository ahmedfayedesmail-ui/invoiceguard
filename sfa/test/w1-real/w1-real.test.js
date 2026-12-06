// W1: formats mirrored from PUBLIC third-party material (see docs/w1/COVERAGE-MATRIX.md). Fixtures are built by build-fixtures.py from the
// public descriptions, not from this parser. None is a real Amazon file. Expected values are the intended rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSettlement, decodeBytes, describeSettlement } from '../../src/ingest/index.js';
import { runAudit } from '../../src/engine/index.js';
const D = new URL('./fixtures/', import.meta.url);
const load = (f) => { const d = decodeBytes(readFileSync(new URL(f, D))); return { d, r: parseSettlement(d.text, { decode: d }) }; };

const dataClaimable = (f) => f.claimState === 'claimable' || (f.claimState === 'needs_review' && f.claimHold?.length > 0 && !(f.holds ?? []).length); // without the Fee Preview a clean D1 reads needs review; its data holds are what these tests pin
test('f3 UK dotted dates + point decimals read; day is ISO', () => {
  const { r } = load('f3-uk-dotted-dates-point-decimal.tsv');
  assert.equal(r.ok, true); assert.deepEqual([...new Set(r.rows.map((x) => x.day))], ['2024-10-25']); assert.equal(r.rows[0].currency, 'GBP');
});
test('f4 DE decimal comma + thousands dot', () => {
  const { r } = load('f4-de-decimal-comma-thousands-dot.tsv');
  assert.equal(r.ok, true); assert.deepEqual(r.rows.map((x) => x.amount), [1250, -129.95]);
});
test('f7 INR', () => { const { r } = load('f7-in-inr.tsv'); assert.equal(r.rows[0].currency, 'INR'); });
test('f8 encodings: BOM, UTF-16LE, cp1252 give the same row; guessed encodings are disclosed', () => {
  for (const f of ['f8a-utf8-bom.tsv', 'f8b-utf16le-bom.tsv', 'f8c-windows1252.tsv']) { const { r } = load(f); assert.equal(r.ok, true, f); assert.equal(r.rows[0].amount, 10, f); }
});
test('f8d Shift-JIS is NOT decoded as such: read as windows-1252 and disclosed (known limit, not a fix)', () => {
  const { d } = load('f8d-shift-jis.tsv'); assert.equal(d.encoding, 'windows-1252');
});
test('f9 CRLF', () => { assert.equal(load('f9-crlf.tsv').r.rows[0].amount, 10); });
test('f6 two settlements, two currencies in one file read per row', () => {
  const { r } = load('f6-two-settlements-two-currencies.tsv'); assert.equal(r.ok, true); assert.deepEqual([...new Set(r.rows.map((x) => x.currency))].sort(), ['EUR', 'GBP']);
});
test('f2 currency on every row: detail money has a currency', () => {
  const { r } = load('f2-us-currency-every-row.tsv'); assert.ok(r.rows.every((x) => x.currency === 'USD'));
});
// Currency carry (design approved by the parent). Unverified whether real files look like f1.
test('f1 summary-row-only currency: blank detail rows take the settlement currency, counted and disclosed', () => {
  const { r } = load('f1-us-summary-currency-only.tsv');
  assert.ok(r.rows.every((x) => x.currency === 'USD')); assert.equal(r.stats.currencyCarriedRows, 7);
  assert.ok(describeSettlement(r).some((x) => x.code === 'CURRENCY_CARRIED_FROM_SETTLEMENT' && x.count === 7));
  const a = runAudit({ settlements: [decodeBytes(readFileSync(new URL('f1-us-summary-currency-only.tsv', D))).text] });
  assert.ok(a.findings.every((x) => x.currency === 'USD'));
});
const hdr = readFileSync(new URL('f2-us-currency-every-row.tsv', D), 'utf8').split('\n')[0].split('\t');
const mk = (rows) => hdr.join('\t') + '\n' + rows.map((o) => hdr.map((h) => o[h] ?? '').join('\t')).join('\n') + '\n';
const sum = (id, cur, tot) => ({ 'settlement-id': id, 'settlement-start-date': '2025-10-01 00:00:00 UTC', 'settlement-end-date': '2025-10-14 00:00:00 UTC', 'deposit-date': '2025-10-16 00:00:00 UTC', 'total-amount': tot, currency: cur });
const det = (id, cur, amt) => ({ 'settlement-id': id, currency: cur, 'transaction-type': 'Order', 'order-id': '111-0000001-0000001', 'marketplace-name': 'Amazon.com', 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount: amt, 'posted-date': '2025-10-03', 'posted-date-time': '2025-10-03 10:00:00 UTC', sku: 'S1', 'quantity-purchased': '1' });
test('carry conflict: two valid currencies in one settlement leave blank rows held', () => {
  const r = parseSettlement(mk([sum('7', 'USD', '-3.00'), det('7', '', '-1.00'), det('7', 'EUR', '-2.00')]), {});
  assert.equal(r.rows[0].currency, null); assert.equal(r.stats.currencyCarryConflictRows, 1); assert.equal(r.stats.currencyCarriedRows, 0);
  assert.ok(describeSettlement(r).some((x) => x.code === 'CURRENCY_CARRY_CONFLICT'));
});
test('no cross-settlement carry: settlement 8 has no currency anywhere, settlement 9 does', () => {
  const r = parseSettlement(mk([sum('9', 'GBP', '-1.00'), det('9', '', '-1.00'), det('8', '', '-5.00')]), {});
  assert.equal(r.rows.find((x) => x.settlementId === '9').currency, 'GBP'); assert.equal(r.rows.find((x) => x.settlementId === '8').currency, null); assert.equal(r.stats.currencyCarryNoSourceRows, 1);
});
test('no summary row: blank rows are carried only from sibling rows of the same settlement', () => {
  const r = parseSettlement(mk([det('5', 'USD', '-1.00'), det('5', '', '-2.00')]), {});
  assert.deepEqual(r.rows.map((x) => x.currency), ['USD', 'USD']);
  const r2 = parseSettlement(mk([det('6', '', '-2.00')]), {}); assert.equal(r2.rows[0].currency, null);
});
test('an unreadable (non-blank, not ABC) currency is never replaced by the carry', () => {
  const r = parseSettlement(mk([sum('4', 'USD', '-1.00'), det('4', 'usd1', '-1.00')]), {});
  assert.equal(r.rows[0].currency, null); assert.equal(r.stats.currencyCarriedRows, 0);
});
test('f5 identifier columns by type: FBAFees shipment id in order-id does not create an order finding', () => {
  const a = runAudit({ settlements: [decodeBytes(readFileSync(new URL('f5-identifier-columns-by-type.tsv', D))).text] });
  assert.equal(a.ok, true);
  assert.ok(!a.findings.some((x) => /FBA[0-9A-Z]{6,}/.test(JSON.stringify(x))), 'a shipment id must not be shown as an order');
});

// Order-less lines (empty order-id, with SKU and date) in overlapping files. Requested by engine owner A. Fixtures g1a/g1b/g1c are written by
// the ingest owner from the layout only; the engine was not read to pick values. Whether Amazon repeats lines across settlement ids is UNVERIFIED.
// These tests pin what the engine does TODAY, including the gaps, so a change has to be deliberate.
const T = (f) => readFileSync(new URL(f, D), 'utf8');
const d7 = (a) => a.findings.find((x) => x.rule === 'D7');
test('g1 single file: 4 order-less lines, 6.75 in total', () => { const a = runAudit({ settlements: [T('g1a-orderless-base.tsv')] }); assert.equal(d7(a).extraMoney, 6.75); });
// UPDATED 5 December (owner's ruling, Decision 6): the tool never decides a duplicate alone and never hard-blocks a person. These three used to expect
// "refused as DUPLICATE_UPLOAD" for a partial repeat and notes worded "share N of M lines". The engine has held the pair with its evidence since the
// red-team pass; the only refusal left is the SAME BYTES twice. They failed in the a01f98d4 tarball itself, so this is not a regression from the rebuild.
// Every money assertion below is unchanged from the old version.
const pair = (a, files, shared, of) => a.health.overlaps.find((o) => o.files.join() === files.join() && o.shared === shared && o.of === of);
test('g1 full duplicate (the same bytes twice): the one refusal left, DUPLICATE_UPLOAD, and the note says the files hold exactly the same text', () => {
  const a = runAudit({ settlements: [T('g1a-orderless-base.tsv'), T('g1b-orderless-full-duplicate.tsv')] });
  assert.equal(a.ok, false); assert.equal(a.error, 'DUPLICATE_UPLOAD'); assert.ok(a.health.notes.some((n) => /files 1 and 2 hold exactly the same text/.test(n)));
  assert.deepEqual(a.findings ?? [], [], 'findings were run on a refused upload');
});
test('g1 partial repeat under a NEW settlement id, 2 of 3 lines repeated: held with its evidence, never refused, and nothing in it is claimable', () => {
  const a = runAudit({ settlements: [T('g1a-orderless-base.tsv'), T('g1c-orderless-partial-repeat-new-id.tsv')] });
  assert.equal(a.ok, true, 'a repeated pair is held, never refused'); assert.equal(a.error, undefined);
  const o = pair(a, [1, 2], 2, 3); assert.ok(o, 'the pair is named in health.overlaps with 2 of 3 shared: ' + JSON.stringify(a.health.overlaps.map((x) => [x.files, x.shared, x.of])));
  const d = a.findings.filter((x) => x.rule === 'D7'); assert.equal(d.length, 1);
  assert.equal(d[0].claimState, 'unverified_file'); assert.equal(d[0].claimable, false);
  assert.deepEqual(d[0].possibleRepeat, { lines: 2, amount: 3.75 });
  assert.ok(a.dataQuality.some((t) => /share 2 of 2 lines on the strongest key/.test(t)), 'the data-quality note carries the evidence');
  assert.ok(!a.dataQuality.some((t) => /counted in each file/.test(t)), 'the old counted-in-each-file sentence is gone');
});
// Expectations derived by hand from the fixture, not from the engine: g1a lists 6.75; g1d has 4 lines (-1.50 repeat of g1a SKU-2 on 07-03, three new -4.00), 1 of 4 shared = 25%.
test('g1 below-50% repeat (1 of 4): audited, D7 lists 20.25 in total and says 1 line / 1.50 may be counted twice; a data-quality note says so', () => {
  const a = runAudit({ settlements: [T('g1a-orderless-base.tsv'), T('g1d-orderless-one-repeat-new-id.tsv')] });
  assert.equal(a.ok, true);
  const d = a.findings.filter((x) => x.rule === 'D7');
  assert.equal(Math.round(d.reduce((n, x) => n + (x.extraMoney ?? x.money ?? 0), 0) * 100) / 100, 20.25);
  assert.deepEqual(d.map((x) => x.possibleRepeat).filter(Boolean), [{ lines: 1, amount: 1.5 }]);
  assert.ok(d.every((x) => x.claimable === false), 'a suspected-pair figure is never claimable');
  assert.ok(pair(a, [1, 2], 1, 3), 'the pair is named in health.overlaps');
  assert.ok(a.dataQuality.some((t) => /share 1 of 2 lines on the strongest key/.test(t)));
});

// Money that rests on a carried currency is held (QA decision, fail-closed). h1/h2 are the same step in a fee; only where the currency sits differs.
test('h1 currency on every row: the D1 step is claimable', () => {
  const d1 = runAudit({ settlements: [T('h1-d1-step-currency-every-row.tsv')] }).findings.find((x) => x.rule === 'D1');
  assert.ok(dataClaimable(d1), 'no data hold on the step'); assert.equal(d1.currency, 'USD');
});
test('h2 currency only on the summary row: the same D1 step is needs_review, currency stated as assumed, kept out of the claimable total', () => {
  const a = runAudit({ settlements: [T('h2-d1-step-summary-currency-only.tsv')] }); const d1 = a.findings.find((x) => x.rule === 'D1');
  assert.equal(d1.claimState, 'needs_review'); assert.equal(d1.claimable, false); assert.equal(d1.currency, 'USD'); assert.equal(d1.money, 2.72);
  assert.ok(d1.reasons.some((x) => x.code === 'NEEDS_REVIEW' && /one currency/.test(x.text)));
  assert.ok(d1.assumptions.some((x) => /Currency stated as assumed/.test(x)));
});

// Monthly fee with no order id and no SKU posted in two settlement files. Expectations by hand: one file lists 39.99 (subscription) and 1.50 (storage).
// Two files list 79.98 (the fee twice, 2 lines) and 3.50, and the engine counts 1 repeated line worth 39.99. Whether a real fee repeats across files is unverified.
test('g2 SKU-less monthly fee repeated in two files: counted in each, disclosed as possibleRepeat 1 line / 39.99, never silently merged', () => {
  const one = runAudit({ settlements: [T('g2a-monthly-fee-file1.tsv')] });
  assert.deepEqual(one.findings.map((x) => x.extraMoney).sort((a, b) => a - b), [1.5, 39.99]); // Round 2, item 3 note: this fixture's SKU-less monthly fee sits in a type/description pair our list does not
  // know, so the limit-of-list note fires on it now. That note is a limit of our list, not a problem with the file,
  // so this keeps the property the line was written for: no problem is reported for one file. The possibleRepeat
  // disclosure the test is really about is asserted below, unchanged.
  assert.deepEqual(one.dataQuality.filter((t) => !/not seen in other sellers' reports.*limit of our list/.test(t)), []);
  const two = runAudit({ settlements: [T('g2a-monthly-fee-file1.tsv'), T('g2b-monthly-fee-file2-repeat.tsv')] });
  assert.equal(two.ok, true); assert.deepEqual(two.findings.map((x) => x.extraMoney).sort((a, b) => a - b), [3.5, 79.98]);
  assert.deepEqual(two.findings.map((x) => x.possibleRepeat).filter(Boolean), [{ lines: 1, amount: 39.99 }]);
  assert.ok(two.dataQuality.some((t) => /1 line with no order id and no SKU also appears in another file/.test(t)));
});
