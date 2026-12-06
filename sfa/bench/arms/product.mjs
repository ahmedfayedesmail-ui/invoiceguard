// Arm: our product (sfa/src) at the pinned SHA, driven through its public API only (src/index.js).
import { runAudit, findingsCsv, reportMarkdown, evidencePack } from '../../src/index.js';
import { emptyResult } from '../lib/common.mjs';

export const meta = { id: 'product', title: 'Settlement Fee Auditor (this repo, pinned SHA)', kind: 'software' };
const CLASS = { D1: 'unit_fee_step', D2: 'unit_fee_step', D5: 'referral_rate', D8: 'duplicate', D7: 'unexplained_charge', D4: 'unit_fee_step', D3: 'other', D6: 'other', D9: 'other', D10: 'other' };
const STATE = { claimable: 'asserted', needs_review: 'review', estimate_only: 'estimate', listing_only: 'listing', unreliable_file: 'held', unverified_file: 'held' };

/** unit = { files:[text], feePreview:text|null } */
export async function analyze(unit, opts = {}) {
  const out = emptyResult();
  const rep = runAudit({ settlements: unit.files, feePreview: unit.feePreview ?? undefined });
  return fillFromReport(out, rep);
}

/** Shared report mapping for the product arms (string path and stream path). */
export function fillFromReport(out, rep) {
  out.raw = rep;
  for (const f of rep.findings) {
    out.findings.push({
      class: CLASS[f.rule] ?? 'other', rule: f.rule, sku: f.sku ?? null, firstDay: f.firstDay ?? null,
      money: typeof f.money === 'number' ? f.money : null, extraMoney: typeof f.extraMoney === 'number' ? f.extraMoney : null,
      currency: f.currency ?? null, state: STATE[f.claimState] ?? ('unmapped:' + f.claimState),
      refs: (f.refs ?? []).map((r) => ({ file: r.file, line: r.line })), formula: f.formula ?? null, doesNotProve: f.doesNotProve ?? f.notProve ?? null,
    });
  }
  // Integrity warning = any signal the product itself raises about the files: not reliable, partial, not ok, a data-quality note,
  // a rejected or unread file, skipped rows, or a settlement whose lines do not reconcile to its own total (status other than 'ok').
  // Not tuned per case: the same rule is applied to the clean control and the benign cases, where it must stay silent.
  out.reliable = rep.reliable !== false;
  const recon = (rep.health?.files ?? []).flatMap((f) => f.reconcile ?? []).some((x) => x.status !== 'ok');
  out.integrityFlag = !out.reliable || rep.partial === true || rep.ok === false || (rep.dataQuality ?? []).length > 0 || (rep.health?.rejected ?? []).length > 0 || (rep.filesNotRead ?? []).length > 0 || (rep.rowsSkipped ?? 0) > 0 || recon;
  for (const q of rep.dataQuality ?? []) out.warnings.push(String(q));
  if (rep.ok === false) { out.integrityFlag = true; out.warnings.push('run not ok: ' + JSON.stringify(rep.error ?? rep.code ?? '')); }
  return out;
}
export { findingsCsv, reportMarkdown, evidencePack };

/** T7: the product's own findings CSV for one unit. Column names are the product's own. */
export function exportCsv(unit) {
  const rep = runAudit({ settlements: unit.files, feePreview: unit.feePreview ?? undefined });
  return { csv: findingsCsv(rep), colmap: { findingCol: 'rule', sku: 'sku', firstDay: 'first_posted_date', currency: 'currency', amount: 'money', state: 'claim_state', rowsCited: 'rows_cited', formula: 'formula', limit: 'what_this_does_not_prove' } };
}
