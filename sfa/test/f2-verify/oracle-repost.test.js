// F2 independent oracle for B4b crossPeriodReposts. No import from src/ for the oracle itself (src is only the subject).
// Exact integer arithmetic via BigInt over decimal strings. Validation level: Financial Logic, synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crossPeriodReposts } from '../../src/office/repost.js';

const EXP = { JPY: 0, KRW: 0, BHD: 3, KWD: 3 };
const exp = (c) => EXP[c] ?? 2;
// amounts in tests are generated as exact (integer minor, currency) and rendered to Number; oracle reads minor directly.
const major = (minor, c) => Number(minor) / 10 ** exp(c);

function oracle(periods) {
  // identity as a JSON array: field boundaries can never merge
  const map = new Map(); let nonOrder = 0, unusable = 0, zeroMoney = 0;
  for (const p of periods) for (const r of p.rows) {
    if (!r.orderId) { nonOrder++; continue; }
    if (r._minor === undefined) { unusable++; continue; }
    if (BigInt(r._minor) === 0n) { zeroMoney++; continue; } // a 0.00 line is never a possible duplicate (architect ruling, R1 D4)
    const k = JSON.stringify([r.type ?? '', r.orderId, r.orderItemCode ?? '', r.shipmentId ?? '', r.marketplace ?? '', r.sku ?? '', r.amountType ?? '', r.desc ?? '', String(r._minor), String(r.qty ?? ''), r.currency]);
    if (!map.has(k)) map.set(k, { minor: BigInt(r._minor), cur: r.currency, occ: [] });
    map.get(k).occ.push(p.periodId);
  }
  const tot = {}; const groups = new Map();
  for (const [k, e] of map) {
    const ps = [...new Set(e.occ)]; if (ps.length < 2) continue;
    const first = ps[0]; const rep = BigInt(e.occ.filter((x) => x !== first).length);
    const abs = e.minor < 0n ? -e.minor : e.minor;
    groups.set(k, rep * abs);
    const t = (tot[e.cur] ??= { m: 0n, g: 0 }); t.m += rep * abs; t.g++;
  }
  return { groups, tot, nonOrder, unusable, zeroMoney };
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const CURS = ['EUR', 'EUR', 'GBP', 'JPY', 'KWD', 'USD'];
const AMTS = [0, 1, -1, 5, -5, 199, -199, 12345, -12345, 99999999, -99999999, 1000000007];

function world(seed) {
  const r = rng(seed); const periods = [];
  const pool = [];
  const nP = 2 + Math.floor(r() * 4);
  for (let p = 0; p < nP; p++) {
    const rows = []; const n = Math.floor(r() * 25);
    for (let i = 0; i < n; i++) {
      let row;
      if (pool.length && r() < 0.4) row = { ...pick(r, pool), line: i + 2, day: `2026-0${p + 1}-0${1 + Math.floor(r() * 8)}` };
      else {
        const currency = pick(r, CURS); const minor = pick(r, AMTS);
        row = { type: pick(r, ['Order', 'Refund', 'Adj']), orderId: r() < 0.08 ? '' : `O-${Math.floor(r() * 6)}`, orderItemCode: String(Math.floor(r() * 3)), shipmentId: 'S' + Math.floor(r() * 2), marketplace: 'M', sku: 'K' + Math.floor(r() * 3), amountType: 'ItemFees', desc: 'D' + Math.floor(r() * 2), currency, _minor: minor, amount: major(minor, currency), qty: r() < 0.5 ? undefined : Math.floor(r() * 4), file: 0, line: i + 2, day: `2026-0${p + 1}-01` };
        pool.push(row);
      }
      rows.push(row);
    }
    periods.push({ periodId: `P${p}`, rows });
  }
  return periods;
}

test('F2 repost: fuzz 400 workspaces, groups and per-currency possibleExcessMinor equal the exact oracle', () => {
  const bad = [];
  for (let seed = 1; seed <= 400; seed++) {
    const ps = world(seed); const o = oracle(ps); const res = crossPeriodReposts(ps);
    const got = {}; for (const [c, t] of Object.entries(res.totalsByCurrency)) got[c] = { m: String(t.possibleExcessMinor), g: t.groups };
    const want = {}; for (const [c, t] of Object.entries(o.tot)) want[c] = { m: String(t.m), g: t.g };
    try { assert.deepEqual(got, want); assert.equal(res.groups.length, o.groups.size); assert.equal(res.nonOrderRows, o.nonOrder); assert.equal(res.zeroMoneyRows, o.zeroMoney); assert.equal(res.ambiguous.length, 0, 'generated rows always carry shipment id and item code'); } catch (e) { bad.push(seed); }
    for (const g of res.groups) { assert.equal(g.class, 'estimate_only'); assert.equal(g.label, 'possible_duplicate'); assert.ok(g.possibleExcessMinor >= 0); }
  }
  assert.deepEqual(bad, [], 'seeds that disagree with the oracle');
});

test('F2 repost: identity is field-bounded (amount 1 qty 25 must not equal amount 12 qty 5)', () => {
  const base = { type: 'Order', orderId: 'O-1', orderItemCode: '1', shipmentId: 'S', marketplace: 'M', sku: 'K', amountType: 'ItemFees', desc: 'D', currency: 'EUR', file: 0 };
  const res = crossPeriodReposts([
    { periodId: 'P0', rows: [{ ...base, amount: 1, qty: 25, line: 2 }] },
    { periodId: 'P1', rows: [{ ...base, amount: 12, qty: 5, line: 2 }] },
  ]);
  assert.equal(res.groups.length, 0);
});

test('F2 repost: shifting text between adjacent fields is not the same line', () => {
  const base = { type: 'Order', orderId: 'O-1', shipmentId: 'S', marketplace: 'M', amountType: 'ItemFees', currency: 'EUR', amount: 3, file: 0 };
  const res = crossPeriodReposts([
    { periodId: 'P0', rows: [{ ...base, orderItemCode: '1', sku: '23', desc: 'D', line: 2 }] },
    { periodId: 'P1', rows: [{ ...base, orderItemCode: '12', sku: '3', desc: 'D', line: 2 }] },
  ]);
  assert.equal(res.groups.length, 0);
});

test('F2 repost: result does not depend on the order periods are passed in (totals under shuffle)', () => {
  // stable identity (shipment id + item code present): the total is shuffle-invariant
  const rows = (d) => [{ type: 'Order', orderId: 'O-1', orderItemCode: 'I-1', shipmentId: 'S-1', sku: 'K', amountType: 'F', desc: 'D', currency: 'EUR', amount: 2, file: 0, line: 2, day: d }];
  const a = { periodId: 'P0', order: 0, rows: [...rows('2026-01-01'), ...rows('2026-01-02')] };
  const b = { periodId: 'P1', order: 1, rows: rows('2026-02-01') };
  const x = crossPeriodReposts([a, b]).totalsByCurrency.EUR.possibleExcessMinor;
  const y = crossPeriodReposts([b, a]).totalsByCurrency.EUR.possibleExcessMinor;
  assert.equal(x, y);
  // blank shipment id AND blank item code: under the ruling the match is ambiguous (no figure) in both orders
  const bare = (d) => [{ type: 'Order', orderId: 'O-1', sku: 'K', amountType: 'F', desc: 'D', currency: 'EUR', amount: 2, file: 0, line: 2, day: d }];
  const c = { periodId: 'P0', order: 0, rows: [...bare('2026-01-01'), ...bare('2026-01-02')] };
  const d2 = { periodId: 'P1', order: 1, rows: bare('2026-02-01') };
  for (const res of [crossPeriodReposts([c, d2]), crossPeriodReposts([d2, c])]) {
    assert.equal(res.groups.length, 0, 'insufficient identity never reaches the primary lane');
    assert.equal(res.ambiguous.length, 1, 'the match is listed apart, as ambiguous');
    assert.ok(!('possibleExcessMinor' in res.ambiguous[0]), 'no figure of any kind');
    assert.deepEqual(res.totalsByCurrency, {}, 'ambiguous matches add to no total');
  }
});

test('F2 repost: huge amount beyond safe integer is unusable, never summed inexactly', () => {
  const row = { type: 'Order', orderId: 'O-1', sku: 'K', amountType: 'F', desc: 'D', currency: 'EUR', amount: 1e17, file: 0, line: 2 };
  const res = crossPeriodReposts([{ periodId: 'P0', rows: [row] }, { periodId: 'P1', rows: [{ ...row }] }]);
  assert.equal(res.groups.length, 0);
  assert.equal(res.unusableRows, 2);
});

test('F2 repost: totals contain only estimate_only class and zero-amount lines never group (R1 D4)', () => {
  const row = { type: 'Order', orderId: 'O-1', orderItemCode: 'I-1', shipmentId: 'S-1', sku: 'K', amountType: 'F', desc: 'D', currency: 'EUR', amount: 0, file: 0, line: 2 };
  const res = crossPeriodReposts([{ periodId: 'P0', rows: [row] }, { periodId: 'P1', rows: [{ ...row }] }]);
  assert.equal(res.groups.length, 0, 'a 0.00 line is never a possible duplicate');
  assert.equal(res.ambiguous.length, 0, 'and is not listed as ambiguous either: it carries no money at all');
  assert.equal(res.zeroMoneyRows, 2, 'both zero lines are counted');
  assert.deepEqual(res.totalsByCurrency, {}, 'zero-amount lines add nothing to any total');
});
