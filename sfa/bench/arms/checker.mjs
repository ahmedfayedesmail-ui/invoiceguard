// Arm: "ylishi-style checker", executed from a WRITTEN HUMAN PROTOCOL (bench/docs/CHECKER-PROTOCOL.md).
// We could not obtain or run the real ylishi tool in this sandbox, so this arm is our reading of the brief:
// recompute each FBA per-unit fee from a fee table (the US-table style recompute; the Fee Preview file is the table here)
// and flag any row more than 0.10 per unit above the table. It covers FBA per-unit fees only. It imports nothing from src/.
import { readTsv, num, isoDay, emptyResult, methodCsv, METHOD_COLMAP } from '../lib/common.mjs';

export const meta = { id: 'checker', title: 'ylishi-style checker (written protocol, scripted)', kind: 'method' };
const TOL = 0.10;

export async function analyze(unit) {
  const out = emptyResult();
  if (!unit.feePreview) { out.notes.push('protocol needs a fee table; none supplied, so nothing could be recomputed'); return out; }
  const pv = readTsv(unit.feePreview); const table = new Map();
  for (const r of pv.rows) { const v = num(r['expected-domestic-fulfilment-fee-per-unit']); if (Number.isFinite(v)) table.set(r.sku, v); }
  const ord = new Map(); const rows = [];
  unit.files.forEach((text, fi) => { for (const r of readTsv(text).rows) { r.file = fi; rows.push(r); if (r['transaction-type'] === 'Order' && r['amount-description'] === 'Principal') ord.set(r['order-id'] + '|' + r.sku, num(r['quantity-purchased'])); } });
  const by = new Map();
  for (const r of rows) {
    if (r['transaction-type'] !== 'Order' || r['amount-description'] !== 'FBAPerUnitFulfillmentFee') continue;
    const exp = table.get(r.sku); const q = num(r['quantity-purchased']) || ord.get(r['order-id'] + '|' + r.sku); const a = num(r.amount);
    if (exp == null || !q || !Number.isFinite(a)) continue;
    const unit = -a / q; if (unit - exp < TOL - 1e-9) continue;
    if (!by.has(r.sku)) by.set(r.sku, []); by.get(r.sku).push({ r, q, over: (unit - exp) * q, exp });
  }
  for (const [sku, hit] of by) {
    const days = hit.map((x) => isoDay(x.r['posted-date'] || x.r['posted-date-time'])).filter(Boolean).sort();
    out.findings.push({ class: 'unit_fee_step', sku, firstDay: days[0] ?? null, money: Math.round(hit.reduce((a, x) => a + x.over, 0) * 100) / 100, currency: null, state: 'asserted', refs: hit.map((x) => ({ file: x.r.file, line: x.r.line })), formula: `sum of units x (charged per-unit fee - table fee ${hit[0].exp.toFixed(2)}) over ${hit.length} rows more than ${TOL.toFixed(2)} per unit above the table` });
  }
  return out;
}

/** T7: the table this method hands over. */
export async function exportCsv(unit, opts = {}, cur) { const r = await analyze(unit, opts); return { csv: methodCsv(r.findings, cur), colmap: METHOD_COLMAP }; }
