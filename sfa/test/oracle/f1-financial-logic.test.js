// F1 financial-logic verifier regression tests. Level: Financial Logic (SYNTHETIC data only). Independent integer oracle in tools/f1/oracle.mjs (no src import).
// Written red-first: each test below failed on commit 27b288b before the fix in the same patch series.
import test from 'node:test';
import assert from 'node:assert/strict';
import { file, order, resetN } from '../../tools/f1/mini.mjs';
import { runAudit } from '../../src/index.js';
import { parseSettlement, feeRows, excess4, toCents } from '../../tools/f1/oracle.mjs';

const day = (i) => '2026-01-' + String(1 + (i % 28)).padStart(2, '0');
const f2 = (c) => (c / 100).toFixed(2);
const audit = (rows) => runAudit({ settlements: [file(rows.flat())] });
const d1 = (rep) => rep.findings.find((f) => f.rule === 'D1');

test('F1-1 partial refund: only the refunded units are netted off a D1 excess (2 units, 1 refunded)', () => {
  resetN(); const rows = [];
  for (let i = 0; i < 6; i++) rows.push(order({ day: day(i), price: '30.00', comm: '-4.50', fba: '-3.10' }));
  const steps = [];
  for (let i = 6; i < 12; i++) steps.push(order({ day: day(i), price: '60.00', comm: '-9.00', fba: '-7.20', qty: 2 }));
  rows.push(...steps);
  const o = steps[0][2]; // the first step order's fee line: refund of ONE unit (3.60)
  rows.push([{ order: o.order, sku: o.sku, type: 'Refund', atype: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: '3.60', day: day(13), qty: '' }]);
  const f = d1(audit(rows));
  assert.ok(f, 'a D1 finding is expected');
  // six lines x 2 units x (3.60 - 3.10) = 6.00; one refunded unit removes its 0.50 -> 5.50 (the old rule removed the whole 3.60 credit from that line: 5.00)
  assert.equal(f.grossMoney, 6);
  assert.equal(f.money ?? f.extraMoney, 5.5);
});

test('F1-2 full refund still removes the whole line excess (unchanged behaviour)', () => {
  resetN(); const rows = [];
  for (let i = 0; i < 6; i++) rows.push(order({ day: day(i), price: '30.00', comm: '-4.50', fba: '-3.10' }));
  const steps = []; for (let i = 6; i < 12; i++) steps.push(order({ day: day(i), price: '60.00', comm: '-9.00', fba: '-7.20', qty: 2 }));
  rows.push(...steps); const o = steps[0][2];
  rows.push([{ order: o.order, sku: o.sku, type: 'Refund', atype: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: '7.20', day: day(13), qty: '' }]);
  assert.equal(d1(audit(rows)).money ?? d1(audit(rows)).extraMoney, 5);
});

test('F1-3 a credit that is not a whole number of unit fees is still deducted by its amount (documented rule kept)', () => {
  resetN(); const rows = [];
  for (let i = 0; i < 6; i++) rows.push(order({ day: day(i), price: '30.00', comm: '-4.50', fba: '-3.10' }));
  const steps = []; for (let i = 6; i < 12; i++) steps.push(order({ day: day(i), price: '60.00', comm: '-9.00', fba: '-7.20', qty: 2 }));
  rows.push(...steps); const o = steps[0][2];
  rows.push([{ order: o.order, sku: o.sku, type: 'Refund', atype: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: '1.00', day: day(13), qty: '' }]);
  const f = d1(audit(rows)); assert.equal(f.money ?? f.extraMoney, 5);
});

test('F1-4 D1/D5 money equals the exact-integer oracle on 150 seeded random series (half-cent sums must round half up)', () => {
  let s = 7 >>> 0; const R = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const ri = (a, b) => a + Math.floor(R() * (b - a + 1)); const bad = [];
  for (let t = 0; t < 150; t++) {
    resetN(); const rows = []; const base = ri(250, 900), nb = ri(4, 8), ns = ri(4, 12), step = ri(15, 200);
    for (let i = 0; i < nb + ns; i++) { const q = ri(1, 3); const unit = i < nb ? base + ri(-1, 1) : base + step + ri(-1, 1); const price = ri(300, 9000); rows.push(order({ day: day(i), price: f2(price * q), comm: '-' + f2(Math.round(price * 0.15) * q), fba: '-' + f2(Math.round(unit * q)), qty: q })); }
    const text = file(rows.flat()); const rep = runAudit({ settlements: [text] });
    const fee = feeRows([parseSettlement(text)]); const at = new Map(fee.map((x) => [x.file + ':' + x.line, x]));
    for (const f of rep.findings.filter((x) => x.rule === 'D1')) { const rs = f.refs.map((r) => at.get(r.file + ':' + r.line)); const oc = toCents(excess4(rs, Math.round(f.baselinePerUnit * 10000))); if (oc !== Math.round((f.money ?? f.extraMoney) * 100)) bad.push({ t, product: f.money ?? f.extraMoney, oracle: oc / 100 }); }
  }
  assert.deepEqual(bad, []);
});

test('F1-5 the formula text states the earlier level with enough digits to reproduce the money figure', () => {
  resetN(); const rows = [];
  for (let i = 0; i < 6; i++) rows.push(order({ day: day(i), price: '30.00', comm: '-4.50', fba: i % 2 ? '-3.11' : '-3.10' })); // level 3.105
  for (let i = 6; i < 16; i++) rows.push(order({ day: day(i), price: '30.00', comm: '-4.50', fba: '-3.50' }));
  const f = d1(audit(rows)); assert.ok(f);
  const m = /earlier per-unit fee (\d+\.\d+)/.exec(f.formula); assert.ok(m);
  const fl = parseSettlement(file(rows.flat())); const fee = feeRows([fl]); const rs = f.refs.map((r) => fee.find((x) => x.line === r.line));
  assert.equal(toCents(excess4(rs, Math.round(Number(m[1]) * 10000))), Math.round((f.money ?? f.extraMoney) * 100), 'printed baseline ' + m[1] + ' must reproduce ' + (f.money ?? f.extraMoney));
});
