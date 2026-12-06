import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
// UPDATED to the owner's 5 December ruling that the tool never hard-blocks and never decides a duplicate alone. The four tests marked UPDATED used to expect a
// DUPLICATE_UPLOAD refusal (ok false, "share 6 of 6 lines") and the order-less sentences ("N lines with no order id also appear in another file", "counted in
// each file"). A suspected pair is now held for a person: ok is true, the pair is listed in health.overlaps, nothing from either file is counted, and the pair's
// own held sentence replaces the order-less sentences (load.js clears the order-less repeat counts when a pair is held). Every money assertion is unchanged.
// Lines with an empty order-id (reversals, fee lines on shipment-level rows) have no order identity, so the cross-file overlap check used to skip them:
// the same lines in two files were counted twice, and a doubled fee step was claimable.
const COLS = 'settlement-id,settlement-start-date,settlement-end-date,deposit-date,total-amount,currency,transaction-type,order-id,merchant-order-id,adjustment-id,shipment-id,marketplace-name,amount-type,amount-description,amount,fulfillment-id,posted-date,posted-date-time,order-item-code,merchant-order-item-id,merchant-adjustment-item-id,sku,quantity-purchased,promotion-id'.split(',');
const row = (o) => COLS.map((c) => o[c] ?? '').join('\t');
const line = (i, amount = '-9.00') => ({ currency: 'EUR', 'transaction-type': 'FBAFees', 'order-id': '', 'marketplace-name': 'Amazon.es (SYNTHETIC)', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount, 'fulfillment-id': 'AFN', 'posted-date': '2026-11-' + String(1 + i).padStart(2, '0'), 'posted-date-time': '2026-11-' + String(1 + i).padStart(2, '0') + 'T10:00:00+00:00', sku: 'SYN-SKU-002', 'quantity-purchased': '1' });
const file = (rows, id) => COLS.join('\t') + '\n' + row({ 'settlement-id': id, 'settlement-start-date': '2026-11-01', 'settlement-end-date': '2026-11-30', 'total-amount': rows.reduce((a, r) => a + Number(r.amount), 0).toFixed(2), currency: 'EUR' }) + '\n' + rows.map((r) => row({ ...r, 'settlement-id': id })).join('\n') + '\n';
const base = generate({ seed: 3, refundRate: 0 }).files;
const six = [0, 1, 2, 3, 4, 5].map((i) => line(i));
const claimable = (r) => (r.findings ?? []).filter((f) => f.claimState === 'claimable' || (f.claimState === 'needs_review' && (f.claimHold ?? []).some((h) => h.code === 'HELD_NO_ROUTE'))).reduce((a, f) => a + f.money, 0);
const heldPair = (r, files) => (r.health.overlaps ?? []).some((o) => o.files.join(',') === files.join(','));
const HELD_SENTENCE = /a question about them is still open/;
test('A the same order-less lines in two files are not both counted: a full duplicate upload is held for a person (UPDATED)', () => {
  const once = runAudit({ settlements: [...base, file(six, 'SYN-SET-900001')] });
  assert.equal(once.ok, true); assert.ok(Math.abs(claimable(once) - 30.3) < 0.005, 'one copy is claimable once');
  const twice = runAudit({ settlements: [...base, file(six, 'SYN-SET-900001'), file(six, 'SYN-SET-900002')] });
  assert.ok(claimable(twice) < 31, 'never 60.60 claimable');
  assert.equal(twice.ok, true, 'a repeated pair is held, never refused');
  assert.ok(heldPair(twice, [5, 6]), 'the pair is listed in health.overlaps: ' + JSON.stringify((twice.health.overlaps ?? []).map((o) => o.files)));
  assert.ok(twice.health.dataQuality.some((t) => /share 6 of 6 lines/.test(t)), 'the held sentence says how many lines match');
  assert.ok(twice.health.dataQuality.some((t) => HELD_SENTENCE.test(t)), 'the held sentence says a question is open');
  assert.equal(twice.findings.filter((f) => f.sku === 'SYN-SKU-002' && f.claimState === 'claimable').length, 0, 'nothing from either file is claimable');
});
test('A a partial repeat of order-less lines is not claimable: it is held for review with a reason (UPDATED)', () => {
  const more = [6, 7, 8, 9, 10, 11].map((i) => line(i));
  const r = runAudit({ settlements: [...base, file(six, 'SYN-SET-900001'), file([...six.slice(0, 2), ...more], 'SYN-SET-900002')] });
  assert.equal(r.ok, true);
  const d1 = r.findings.filter((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002');
  assert.ok(d1.length > 0); for (const f of d1) { assert.notEqual(f.claimState, 'claimable'); assert.ok(f.reasons.length > 0 && f.reasons.every((x) => String(x.text ?? '').length > 0), 'a held figure carries its reason'); }
  assert.ok(heldPair(r, [5, 6]), 'the pair is listed in health.overlaps');
  assert.ok(r.health.dataQuality.some((t) => HELD_SENTENCE.test(t)), 'the held sentence says a question is open');
  assert.ok(r.health.dataQuality.some((t) => /order id, amount and day 2 of 6/.test(t)), 'the held sentence says how many of the lines match');
});
// Independent fixture shape (formats workstream g1a/g1c): ServiceFee storage lines, no order id, USD, unclassified description, so D7 lists them.
const st = (sku, day, amount) => ({ currency: 'USD', 'transaction-type': 'ServiceFee', 'amount-type': 'FBA Inventory Fee', 'amount-description': 'FBA Long-Term Storage Fee', amount, 'posted-date': day, sku });
const fileUsd = (rows, id) => COLS.join('\t') + '\n' + row({ 'settlement-id': id, 'total-amount': rows.reduce((a, r) => a + Number(r.amount), 0).toFixed(2), currency: 'USD' }) + '\n' + rows.map((r) => row({ ...r, 'settlement-id': id })).join('\n') + '\n';
const A = [st('SKU-1', '2026-07-03', '-1.50'), st('SKU-2', '2026-07-03', '-1.50'), st('SKU-3', '2026-07-04', '-2.25'), st('SKU-1', '2026-07-10', '-1.50')];
test('A D7 lists order-less lines and says how many may be counted twice when another file repeats them (listing, field possibleRepeat) (UPDATED)', () => {
  const C = [st('SKU-2', '2026-07-03', '-1.50'), st('SKU-9', '2026-07-12', '-4.00'), st('SKU-8', '2026-07-13', '-4.00'), st('SKU-7', '2026-07-14', '-4.00')];
  const r = runAudit({ settlements: [fileUsd(A, '96100000001'), fileUsd(C, '96100000002')] });
  assert.equal(r.ok, true);
  const d7 = r.findings.find((f) => f.rule === 'D7');
  assert.deepEqual(d7.possibleRepeat, { lines: 1, amount: 1.5 });
  assert.ok(d7.assumptions.some((t) => /1 of these lines have no order id and also appear in another file/.test(t)));
  assert.ok(heldPair(r, [1, 2]), 'the pair is listed in health.overlaps');
  assert.ok(r.health.dataQuality.some((t) => HELD_SENTENCE.test(t)), 'the held sentence says a question is open');
  const none = runAudit({ settlements: [fileUsd(A, '96100000001')] });
  assert.equal(none.findings.find((f) => f.rule === 'D7').possibleRepeat, undefined);
});
test('A a held duplicate upload does not also say its lines were counted in each file (UPDATED)', () => {
  const C = [st('SKU-2', '2026-07-03', '-1.50'), st('SKU-3', '2026-07-04', '-2.25'), st('SKU-9', '2026-07-12', '-4.00')];
  const r = runAudit({ settlements: [fileUsd(A, '96100000001'), fileUsd(C, '96100000002')] });
  assert.equal(r.ok, true, 'a repeated pair is held, never refused'); assert.equal(r.error, undefined);
  assert.ok(heldPair(r, [1, 2]), 'the pair is listed in health.overlaps');
  assert.equal(r.findings.filter((f) => f.claimState === 'claimable').length, 0, 'nothing from either file is claimable');
  assert.ok(!r.health.dataQuality.some((t) => /counted in each file/.test(t)));
});
// Currency carried onto the EARLIER-LEVEL lines of a D1 step (not among the lines that carry the excess): the money still rests on the assumed currency.
import fs from 'node:fs';
test('A a D1 step whose earlier-level lines carry an assumed currency is held for review, not claimable', () => {
  const L = fs.readFileSync(new URL('../w1-real/fixtures/h2-d1-step-summary-currency-only.tsv', import.meta.url), 'utf8').split('\n').filter(Boolean);
  const h = L[0].split('\t'), I = (n) => h.indexOf(n), sum = L[1].split('\t'), det = L.slice(2).map((l) => l.split('\t'));
  const mk = (rows, id, cur) => { const s = [...sum]; s[I('settlement-id')] = id; s[I('total-amount')] = rows.reduce((a, c) => a + Number(c[I('amount')]), 0).toFixed(2); return [L[0], s.join('\t'), ...rows.map((c) => { const d = [...c]; d[I('settlement-id')] = id; d[I('currency')] = cur; return d.join('\t'); })].join('\n') + '\n'; };
  const early = det.filter((c) => c[I('posted-date')] <= '2026-07-12'), late = det.filter((c) => c[I('posted-date')] > '2026-07-12');
  const d1 = (ca) => runAudit({ settlements: [mk(early, '97100000011', ca), mk(late, '97100000012', 'USD')] }).findings.find((f) => f.rule === 'D1');
  assert.ok(!d1('USD').holds?.some((x) => x.code === 'CURRENCY_ASSUMED'), 'currency on every row: no currency hold');
  const f = d1('');
  assert.equal(f.claimState, 'needs_review'); assert.ok(f.holds.some((x) => x.code === 'CURRENCY_ASSUMED')); assert.equal(f.money, 2.72);
});
// The cap on refs (maxRefs 2000) must not hide a carried-currency line: the check runs on the full line list.
function bigFile(counts, carriedIndex, credits = false) {
  const L = fs.readFileSync(new URL('../w1-real/fixtures/h2-d1-step-summary-currency-only.tsv', import.meta.url), 'utf8').split('\n').filter(Boolean);
  const h = L[0].split('\t'), I = (n) => h.indexOf(n), tpl = L[2].split('\t'), tplFee = L[3].split('\t'), sum = L[1].split('\t');
  const rows = []; let n = 0, total = 0;
  counts.forEach(([c, fee]) => { for (let k = 0; k < c; k++, n++) { const day = new Date(Date.UTC(2025, 0, 1) + Math.floor(n / 10) * 864e5).toISOString().slice(0, 10); const oid = '111-' + String(n).padStart(7, '0') + '-0000001';
    for (const t of [tpl, tplFee]) { const d = [...t]; d[I('settlement-id')] = '97100000099'; d[I('order-id')] = oid; d[I('posted-date')] = day; d[I('posted-date-time')] = day + ' 12:00:00 UTC'; d[I('order-item-code')] = String(7000000 + n); d[I('currency')] = n === carriedIndex ? '' : 'USD'; if (t === tplFee) d[I('amount')] = String(-fee); total += Number(d[I('amount')]); rows.push(d.join('\t')); }
    if (credits && fee === 10) { const d = [...tplFee]; d[I('settlement-id')] = '97100000099'; d[I('order-id')] = oid; d[I('transaction-type')] = 'Refund'; d[I('posted-date')] = day; d[I('posted-date-time')] = day + ' 12:00:00 UTC'; d[I('order-item-code')] = String(7000000 + n); d[I('amount')] = '0.01'; d[I('currency')] = n === credits ? '' : 'USD'; total += 0.01; rows.push(d.join('\t')); } } });
  sum[I('settlement-start-date')] = '2025-01-01 00:00:00 UTC'; sum[I('settlement-end-date')] = '2025-12-31 23:59:59 UTC'; sum[I('deposit-date')] = '2026-01-02 00:00:00 UTC'; // the period covers every generated line
  sum[I('settlement-id')] = '97100000099'; sum[I('total-amount')] = total.toFixed(2);
  return [L[0], sum.join('\t'), ...rows].join('\n') + '\n';
}
const d1of = (f) => runAudit({ settlements: [f] }).findings.find((x) => x.rule === 'D1');
test('A cap: the only carried line is the LAST earlier-level order, past 2000 earlier-level lines: still held', () => {
  const plain = d1of(bigFile([[2100, 9], [40, 10]], -1)); assert.ok(!plain.holds?.some((x) => x.code === 'CURRENCY_ASSUMED')); assert.equal(plain.baselineRefsTruncated, true);
  const f = d1of(bigFile([[2100, 9], [40, 10]], 2099)); assert.equal(f.claimState, 'needs_review'); assert.ok(f.holds.some((x) => x.code === 'CURRENCY_ASSUMED'));
});
test('A cap: the only carried line is the LAST step order, past 2000 step lines: still held', () => {
  const plain = d1of(bigFile([[60, 9], [2100, 10]], -1)); assert.ok(!plain.holds?.some((x) => x.code === 'CURRENCY_ASSUMED')); assert.equal(plain.refsTruncated, true);
  const f = d1of(bigFile([[60, 9], [2100, 10]], 2159)); assert.equal(f.claimState, 'needs_review'); assert.ok(f.holds.some((x) => x.code === 'CURRENCY_ASSUMED'));
});
test('A cap: the only carried line is the LAST fee reversal, past 2000 reversal lines: still held', () => {
  const plain = d1of(bigFile([[60, 9], [2100, 10]], -1, -1)); assert.ok(!plain.holds?.some((x) => x.code === 'CURRENCY_ASSUMED')); assert.equal(plain.reversalRowsTruncated, true);
  const f = d1of(bigFile([[60, 9], [2100, 10]], -1, 2159)); assert.equal(f.claimState, 'needs_review'); assert.ok(f.holds.some((x) => x.code === 'CURRENCY_ASSUMED'));
});
test('A account-level lines with no order id and no SKU (a monthly subscription fee) repeated in two files are marked, not silent', () => {
  const sub = (day, amt) => ({ currency: 'USD', 'transaction-type': 'ServiceFee', 'amount-type': 'FBA Inventory Fee', 'amount-description': 'Subscription Fee', amount: amt, 'posted-date': day });
  const Af = [sub('2026-07-01', '-39.99'), st('SKU-1', '2026-07-03', '-1.50'), st('SKU-2', '2026-07-04', '-2.00')];
  const Cf = [sub('2026-07-01', '-39.99'), sub('2026-08-01', '-39.99'), st('SKU-7', '2026-08-03', '-3.00'), st('SKU-8', '2026-08-04', '-3.00')];
  const subD7 = (r) => r.findings.find((f) => f.rule === 'D7' && /^D7:Subscription Fee/.test(f.id));
  const r = runAudit({ settlements: [fileUsd(Af, '96200000001'), fileUsd(Cf, '96200000002')] });
  assert.equal(r.ok, true);
  assert.deepEqual(subD7(r).possibleRepeat, { lines: 1, amount: 39.99 });
  assert.ok(r.health.dataQuality.some((t) => /1 line with no order id and no SKU also appears in another file/.test(t)));
  const apart = runAudit({ settlements: [fileUsd(Af, '96200000001'), fileUsd(Cf.filter((x) => x['posted-date'] !== '2026-07-01'), '96200000002')] });
  assert.ok(typeof subD7(apart) === 'object' && subD7(apart) !== null, 'shape: subD7(apart) is a real object, so a missing key is a missing key'); assert.equal(subD7(apart).possibleRepeat, undefined, 'a different month is not a repeat');
});
