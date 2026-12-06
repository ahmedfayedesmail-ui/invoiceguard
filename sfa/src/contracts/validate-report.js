// Structural and honesty-invariant check of an AuditReport. Returns an array of problems (empty = valid).
// strict:true additionally requires the v2 fields (schemaVersion 2, claimState on every finding).
import { CLAIM_STATES } from './errors.js';
import { toMinor } from './currency.js';
export function validateReport(r, { strict = false } = {}) {
  const bad = []; const need = (c, m) => { if (!c) bad.push(m); };
  need(r && typeof r === 'object', 'report is not an object'); if (bad.length) return bad;
  need(typeof r.ok === 'boolean', 'ok missing');
  for (const k of ['findings', 'explained', 'unchecked']) need(Array.isArray(r[k]), `${k} is not an array`);
  need(r.health && typeof r.health === 'object', 'health missing');
  if (strict) need(r.schemaVersion === 2, 'schemaVersion is not 2');
  if (!r.ok) { need(typeof r.message === 'string' && r.message, 'a refused run needs a message'); need(r.findings?.length === 0, 'a refused run must have no findings'); return bad; }
  const sums = {}; const refused = new Set();
  for (const f of r.findings ?? []) {
    need(typeof f.id === 'string' && f.id, 'finding without id'); need(typeof f.rule === 'string', `${f.id}: rule missing`);
    need(typeof f.doesNotProve === 'string' && f.doesNotProve.length > 0, `${f.id}: no does-not-prove line`);
    need(typeof f.formula === 'string' && f.formula.length > 0, `${f.id}: no formula`);
    need(Array.isArray(f.refs), `${f.id}: refs missing`);
    need(typeof f.claimable === 'boolean', `${f.id}: claimable is not boolean`);
    if (f.claimable) { need(f.money == null || Number.isFinite(f.money), `${f.id}: claimable money not finite`); need(f.unreliable !== true, `${f.id}: claimable but unreliable`); }
    if (f.rule === 'D9') need(f.claimable === false && f.money == null, `${f.id}: an estimate must not be claimable or carry money`);
    if (f.claimState !== undefined) { need(CLAIM_STATES.includes(f.claimState), `${f.id}: unknown claimState`); need(f.claimable === (f.claimState === 'claimable'), `${f.id}: claimable disagrees with claimState`); }
    else if (strict) bad.push(`${f.id}: claimState missing`);
    if (f.claimable && f.money) { const m = toMinor(f.money, f.currency); if (m == null) { refused.add(f.currency); bad.push(`${f.id}: claimable money is not exact in minor units, so it is refused and the total for ${f.currency} cannot be checked`); } else sums[f.currency] = (sums[f.currency] ?? 0) + m; }
  }
  const tot = r.totalsByCurrency ?? {};
  for (const c of new Set([...Object.keys(sums), ...Object.keys(tot)])) if (!refused.has(c) && Number.isSafeInteger(sums[c] ?? 0) && Number.isSafeInteger(toMinor(tot[c] ?? 0, c))) need(Math.abs((sums[c] ?? 0) - toMinor(tot[c] ?? 0, c)) <= 1, `totals for ${c} differ from the sum of claimable findings`);
  return bad;
}
