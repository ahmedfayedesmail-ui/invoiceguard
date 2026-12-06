// Arm: scripted "Excel pivot" method. Documented step by step in bench/docs/EXCEL-METHOD.md.
// This is a script that performs what a competent spreadsheet user would do with helper columns, COUNTIFS and a
// pivot. It is NOT real Excel and NOT a measure of a person's speed or error rate. It imports nothing from src/.
import { readTsv, num, isoDay, emptyResult, methodCsv, METHOD_COLMAP } from '../lib/common.mjs';

export const meta = { id: 'excel', title: 'Scripted Excel-pivot method (basic: no integrity check)', kind: 'method' };
const FBA = 'FBAPerUnitFulfillmentFee';
const UNIT_TOL = 0.10;   // flag a fee row when the per-unit fee is this much above the SKU's first posted per-unit fee
const RATE_TOL = 1.0;    // percentage points

/** unit = { files:[text], feePreview } ; opts.diligent: also compare each settlement's lines with its own total */
export async function analyze(unit, opts = {}) {
  const out = emptyResult(); const all = []; const tables = [];
  unit.files.forEach((text, fi) => { const t = readTsv(text); tables.push(t); for (const r of t.rows) { r.file = fi; all.push(r); } });
  // helper: per order, quantity and principal from the ItemPrice row (the fee rows may not carry a quantity)
  const ord = new Map();
  for (const r of all) if (r['transaction-type'] === 'Order' && r['amount-description'] === 'Principal') ord.set(r['order-id'] + '|' + r['sku'], { qty: num(r['quantity-purchased']), price: num(r.amount) });
  // helper: orders whose FBA fee was refunded in a Refund row (SUMIFS by order id); their excess is netted out
  const refundedFee = new Set(all.filter((r) => r['transaction-type'] === 'Refund' && r['amount-description'] === FBA).map((r) => r['order-id']));
  const day = (r) => isoDay(r['posted-date'] || r['posted-date-time']) ?? '9999';
  const items = all.filter((r) => r['transaction-type'] === 'Order').sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : a.file - b.file || a.line - b.line));
  const bySku = (pred, fn) => { const m = new Map(); for (const r of items) if (pred(r)) { const o = fn(r); if (o) { if (!m.has(r.sku)) m.set(r.sku, []); m.get(r.sku).push(o); } } return m; };

  // 1) per-unit FBA fee: pivot sku x posted order; baseline = first posted row of the SKU
  const fee = bySku((r) => r['amount-description'] === FBA, (r) => { const o = ord.get(r['order-id'] + '|' + r.sku); const q = num(r['quantity-purchased']) || o?.qty; const a = num(r.amount); if (!q || !Number.isFinite(a)) return null; return { r, q, unit: -a / q }; });
  for (const [sku, rows] of fee) {
    const base = rows[0].unit; const hit = rows.filter((x) => x.unit - base >= UNIT_TOL - 1e-9 && !refundedFee.has(x.r['order-id']));
    if (!hit.length) continue;
    const money = hit.reduce((a, x) => a + (x.unit - base) * x.q, 0);
    out.findings.push({ class: 'unit_fee_step', sku, firstDay: day(hit[0].r), money: Math.round(money * 100) / 100, currency: null, state: 'asserted', refs: hit.map((x) => ({ file: x.r.file, line: x.r.line })), formula: `sum over ${hit.length} fee rows of units x (per-unit fee - first posted per-unit fee ${base.toFixed(2)}), rows with an increase of at least ${UNIT_TOL.toFixed(2)}` });
  }
  // 2) referral rate: commission / principal by SKU; baseline = first posted row; flag increases of RATE_TOL points
  const ref = bySku((r) => r['amount-description'] === 'Commission', (r) => { const o = ord.get(r['order-id'] + '|' + r.sku); const a = num(r.amount); if (!o || !o.price || !Number.isFinite(a)) return null; return { r, rate: -a / o.price * 100, extra: -a - o.price * 0 }; });
  for (const [sku, rows] of ref) {
    const base = rows[0].rate; const hit = rows.filter((x) => x.rate - base >= RATE_TOL);
    if (!hit.length) continue;
    const money = hit.reduce((a, x) => { const o = ord.get(x.r['order-id'] + '|' + x.r.sku); return a + (-num(x.r.amount) - o.price * base / 100); }, 0);
    out.findings.push({ class: 'referral_rate', sku, firstDay: day(hit[0].r), money: Math.round(money * 100) / 100, currency: null, state: 'asserted', refs: hit.map((x) => ({ file: x.r.file, line: x.r.line })), formula: `sum over ${hit.length} commission rows of (commission - principal x first posted rate ${base.toFixed(2)} %), rows at least ${RATE_TOL} points above that rate` });
  }
  // 3) duplicates: COUNTIFS on type|order|item|description|amount|day
  const seen = new Map(); const dups = new Map();
  for (const r of items) { const k = [r['transaction-type'], r['order-id'], r['order-item-code'], r['amount-description'], r.amount, day(r)].join('|'); if (seen.has(k)) { const sk = r.sku; if (!dups.has(sk)) dups.set(sk, []); dups.get(sk).push(r); } else seen.set(k, r); }
  for (const [sku, rows] of dups) {
    const money = rows.reduce((a, r) => a + Math.abs(num(r.amount) || 0), 0);
    out.findings.push({ class: 'duplicate', sku, firstDay: day(rows[0]), money: Math.round(money * 100) / 100, currency: null, state: 'asserted', refs: rows.map((r) => ({ file: r.file, line: r.line })), formula: 'amount of each line that repeats an earlier line with the same type, order, item, description, amount and day' });
  }
  // 4) other-transaction rows
  for (const r of all.filter((x) => x['transaction-type'] === 'other-transaction')) { const a = num(r.amount); if (!(a < 0)) continue; out.findings.push({ class: 'unexplained_charge', sku: null, firstDay: isoDay(r['posted-date'] || r['posted-date-time']) ?? null, money: -a, currency: null, state: 'asserted', refs: [{ file: r.file, line: r.line }], formula: 'amount of a line whose transaction type is not an order or refund' }); }
  if (opts.diligent) {
    tables.forEach((t, fi) => {
      const sum = t.rows.filter((r) => r['transaction-type']).reduce((a, r) => a + (num(r.amount) || 0), 0); const head = t.rows.find((r) => !r['transaction-type'] && r['total-amount']);
      const bad = t.rows.filter((r) => r['transaction-type'] && !Number.isFinite(num(r.amount))).length;
      if (!head || !Number.isFinite(num(head['total-amount'])) || Math.abs(sum - num(head['total-amount'])) > 0.01 || bad > 0) { out.integrityFlag = true; out.warnings.push(`file ${fi}: lines do not add to the file's own total, or an amount is unreadable`); }
    });
  }
  return out;
}

/** T7: the table this method hands over. */
export async function exportCsv(unit, opts = {}, cur) { const r = await analyze(unit, opts); return { csv: methodCsv(r.findings, cur), colmap: METHOD_COLMAP }; }
