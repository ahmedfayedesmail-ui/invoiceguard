// Evaluates a scenario's declarative expectations against an engine report. Shared by the fixture test and the fixture generator.
import { findingsCsv } from '../../../src/export.js';
const near = (a, b) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.01);
export function ledgerMoney(g, rule, sku) { const kinds = { D1: 'fee_step', D5: 'referral_step', D6: 'surcharge' }; return (g?.ledger ?? []).filter((l) => l.kind === kinds[rule] && (l.sku === sku || sku == null || l.sku == null)).reduce((a, l) => a + (l.money ?? 0), 0); }
/** Returns a list of failure strings. */
export function evaluate(expect, report, built) {
  const bad = []; const g = built.g; const F = report.findings ?? [];
  if (expect.ok !== undefined && report.ok !== expect.ok) bad.push(`ok=${report.ok}, expected ${expect.ok} (${report.error ?? ''})`);
  if (expect.error && report.error !== expect.error) bad.push(`error=${report.error}, expected ${expect.error}`);
  if (expect.reliable !== undefined && report.reliable !== expect.reliable) bad.push(`reliable=${report.reliable}, expected ${expect.reliable}`);
  for (const e of expect.findings ?? []) {
    const f = F.find((x) => x.rule === e.rule && (e.sku === undefined || x.sku === e.sku));
    if (!f) { bad.push(`missing finding ${e.rule} ${e.sku ?? ''}`); continue; }
    if (e.claimable !== undefined && Boolean(f.claimable) !== e.claimable) bad.push(`${f.id} claimable=${f.claimable}, expected ${e.claimable}`);
    if (e.money === null && f.money !== null) bad.push(`${f.id} money=${f.money}, expected null`);
    if (e.money === 'ledger-sum') continue; // checked through sumRule (D6 is one finding per SKU)
    if (e.money === 'ledger') { const L = ledgerMoney(g, e.rule, e.rule === 'D6' ? null : e.sku); if (!(typeof f.money === 'number' && near(f.money, L))) bad.push(`${f.id} money=${f.money}, ledger says ${L}`); }
    if (e.maxMoney === 'ledger') { const L = ledgerMoney(g, e.rule, e.sku); if (!(f.money <= L + 0.02)) bad.push(`${f.id} money=${f.money} is above the ledger's ${L}`); }
    if (typeof e.money === 'number' && f.money !== e.money) bad.push(`${f.id} money=${f.money}, expected ${e.money}`);
    // extraMoney is the figure the gate moves out of money when a finding must not look claimable (estimate, listing, advisory).
    // Asserting it is how a scenario proves the amount was preserved rather than lost.
    if (e.extraMoney === null && f.extraMoney != null) bad.push(`${f.id} extraMoney=${f.extraMoney}, expected null`);
    if (typeof e.extraMoney === 'number' && f.extraMoney !== e.extraMoney) bad.push(`${f.id} extraMoney=${f.extraMoney}, expected ${e.extraMoney}`);
    if (typeof e.netAmount === 'number' && f.netAmount !== e.netAmount) bad.push(`${f.id} netAmount=${f.netAmount}, expected ${e.netAmount}`);
  }
  // A seller-entered rate is an estimate (D6 ruling): the surcharge difference must still be FOUND, so its full amount sits in extraMoney of estimate_only findings and none of it is claimable.
  if (expect.estimateRule) { const r = expect.estimateRule.rule; const est = F.filter((x) => x.rule === r && x.claimState === 'estimate_only'); const L = ledgerMoney(g, r, null);
    if (!est.length) bad.push(`no estimate_only ${r} finding: the difference was not found as an estimate`);
    const sum = est.reduce((a, x) => a + (x.extraMoney ?? 0), 0); if (!near(sum, L)) bad.push(`estimate sum of ${r} extraMoney ${sum.toFixed(2)}, ledger says ${L.toFixed(2)}`);
    const cl = F.filter((x) => x.rule === r && (x.claimable || x.money != null)); if (cl.length) bad.push(`${r} carries claimable money: ${cl.map((x) => x.id).join(', ')}`); }
  if (expect.sumRule) { const sum = F.filter((x) => x.rule === expect.sumRule.rule && x.claimable).reduce((a, x) => a + x.money, 0); const L = ledgerMoney(g, expect.sumRule.rule, null); if (!near(sum, L)) bad.push(`sum of ${expect.sumRule.rule} money ${sum.toFixed(2)}, ledger says ${L.toFixed(2)}`); }
  for (const a of expect.absent ?? []) { const hit = F.find((x) => x.rule === a.rule && (a.sku === undefined || x.sku === a.sku) && (a.claimable === undefined || Boolean(x.claimable) === a.claimable)); if (hit) bad.push(`unexpected finding ${hit.id} (claimable ${hit.claimable})`); }
  if (expect.noClaimable) { const c = F.filter((x) => x.claimable); if (c.length) bad.push(`claimable findings present: ${c.map((x) => x.id).join(', ')}`); if (Object.keys(report.totalsByCurrency ?? {}).length) bad.push('totals present: ' + JSON.stringify(report.totalsByCurrency)); }
  if (expect.totalsEUR === null && report.totalsByCurrency?.EUR) bad.push(`EUR total ${report.totalsByCurrency.EUR}, expected none`);
  // A held or listed finding may carry a figure, but no currency's claimable total may include it. This is weaker than
  // noClaimable (which also forbids any total key) and stronger than nothing: a zero claimable total is allowed, a non-zero one is not.
  if (expect.noClaimableMoney) for (const [cur, t] of Object.entries(report.totals?.byCurrency ?? {})) {
    const sum = (t.claimable?.ready?.money ?? 0) + (t.claimable?.blocked?.money ?? 0);
    if (sum !== 0) bad.push(`claimable total in ${cur} is ${sum}, expected 0`);
  }
  if (expect.totalsEUR === 'noneFromBadFile') for (const f of F) if (f.claimable && (f.refsFiles ?? []).some((i) => report.health.files.find((x) => x.file === i)?.reconcile?.some((c) => c.status === 'mismatch'))) bad.push(`${f.id} claimable from a file that does not add up`);
  for (const re of expect.dq ?? []) if (!(report.dataQuality ?? []).some((x) => re.test(x)) && !(report.health?.notes ?? []).some((x) => re.test(x))) bad.push(`no data-quality note matching ${re}`);
  for (const re of expect.notRun ?? []) { const all = [...(report.health?.rulesNotRun ?? []).map((n) => `${n.rules.join(',')} ${n.reason}`), ...(report.unchecked ?? []).map((u) => `${u.rule} ${u.reason}`)]; if (!all.some((x) => re.test(x))) bad.push(`no "not run" reason matching ${re}`); }
  // The currency check reads a bucket per currency, claimable or not: a store with no verified route has money in needs review only.
  if (expect.currencies) { const have = Object.keys(report.totals?.byCurrency ?? {}); for (const c of expect.currencies) if (!have.includes(c)) bad.push(`no total for ${c}`); for (const f of F) if (f.claimable && !expect.currencies.includes(f.currency)) bad.push(`finding in unexpected currency ${f.currency}`); }
  if (expect.csvNoFormula) { const csv = findingsCsv(report); for (const line of csv.split('\n')) for (const cell of line.split(',')) if (/^["]?[=+@]/.test(cell.trim()) && !/^"?'/.test(cell.trim())) bad.push('CSV cell starts with a formula character: ' + cell.slice(0, 30)); }
  return bad;
}
