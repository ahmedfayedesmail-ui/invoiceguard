// Auto-close PROPOSALS (B3b-3). A later reimbursement row that matches a finding by exact key makes a proposal. The office reads the rows and confirms; nothing closes without that.
// Matching is exact (order id when the finding names one, else SKU) plus same currency and a row dated after the finding's start day. A match is evidence to look at, not proof the row paid this item.
// INVARIANT: this file never writes claimState or money. A confirmation is an ordinary decision event (close_reimbursed) with the matched rows attached; claim state and amounts stay what the gate wrote.
import { sumMinor, toMinor } from '../report/money.js';
import { figureFor } from '../report/figure.js';
import { findingKey, indexFindings } from './findings.js';
import { dispositionOf } from './decisions.js';
import { recordDecision } from './store.js';

const REVIEWABLE = new Set(['claimable', 'needs_review']);
const SKIP = new Set(['dismissed', 'filed_outside', 'closed_reimbursed']); // already answered by the office
const DAYRE = /^\d{4}-\d{2}-\d{2}$/;
const MAX = 50;

function rowsFor(f, rows, anchor) {
  const byOrder = typeof f.orderId === 'string' && f.orderId !== ''; const cur = f.currency;
  if (!cur || (!byOrder && !(typeof f.sku === 'string' && f.sku !== ''))) return { basis: null, rows: [], refused: [] };
  const out = [];
  const refused = [];
  for (const r of rows) {
    if (r.currency !== cur) continue;
    if (byOrder ? r.orderId !== f.orderId : r.sku !== f.sku) continue;
    if (typeof r.approvalDay !== 'string' || !DAYRE.test(r.approvalDay) || !(r.approvalDay > anchor)) continue;
    const minor = r.amountTotal == null ? null : toMinor(r.amountTotal, cur); if (r.amountTotal != null && minor === null) { refused.push({ file: r.file, line: r.line }); continue; } // not exact in minor units: said out loud in `refused`, never counted and never silent
    if (minor === null || minor <= 0 || !Number.isSafeInteger(minor)) continue; // reversals and missing amounts are not proposals
    out.push({ file: r.file, line: r.line, reimbursementId: r.reimbursementId ?? '', caseId: r.caseId || null, approvalDay: r.approvalDay, amountMinor: minor, unit: cur });
  }
  out.sort((a, b) => a.file - b.file || a.line - b.line);
  return { basis: byOrder ? 'order' : 'sku', rows: out.slice(0, MAX), total: out.length, refused };
}
/** -> [{ findingKey, basis, matchedRows, matchedTotal, matchedMinor, findingValueMinor, text }]. Reads only. anchors: { [findingKey]: 'YYYY-MM-DD' }; afterDay is the fallback start day. */
export function proposeClosings({ run, decisions = [], reimbursements, anchors = {}, afterDay } = {}) {
  if (!reimbursements?.ok || !Array.isArray(reimbursements.rows)) return [];
  const { ambiguous } = indexFindings(run.report); const out = [];
  for (const f of run.report?.findings ?? []) {
    if (!REVIEWABLE.has(f.claimState)) continue; const key = findingKey(f); if (ambiguous.has(key)) continue;
    const disp = dispositionOf(decisions, f); if (SKIP.has(disp.state)) continue;
    const anchor = anchors[key] ?? afterDay; if (typeof anchor !== 'string' || !DAYRE.test(anchor)) continue;
    const m = rowsFor(f, reimbursements.rows, anchor);
    if (!m.rows.length && m.refused?.length) { // only refused rows: say so in words; never a closable proposal
      out.push({ findingKey: key, basis: m.basis, matchedRows: [], matchedTotal: 0, refusedRows: m.refused, refusedOnly: true, unit: f.currency, anchorDay: anchor, text: `${m.refused.length} reimbursement ${m.refused.length === 1 ? 'row' : 'rows'} in the loaded Reimbursements file match this item by ${m.basis === 'order' ? 'order id' : 'SKU'} after ${anchor}, but the ${m.refused.length === 1 ? 'amount is' : 'amounts are'} not exact in whole minor units, so ${m.refused.length === 1 ? 'it is' : 'they are'} refused rather than rounded. Read the file. Nothing can be closed from these rows.` });
      continue;
    }
    if (!m.rows.length) continue;
    // The item's value is figure.js's decision: a refused figure shows no number beside the matched rows, never a number the report refuses.
    const fgv = figureFor(f, f.claimState ?? null); const v = fgv.status === 'ok' && Number.isSafeInteger(fgv.minor) ? fgv.minor : null;
    // NS: the rows are summed by the one helper that owns money arithmetic. An unsafe sum is unavailable, never a rounded Number.
    const matchedMinor = sumMinor(m.rows.map((r) => r.amountMinor)); const matchedUnsafe = matchedMinor == null;
    out.push({ findingKey: key, basis: m.basis, matchedRows: m.rows, matchedTotal: m.total, ...(m.refused?.length ? { refusedRows: m.refused } : {}), matchedMinor, ...(matchedUnsafe ? { matchedUnsafe: true } : {}), unit: f.currency, findingValueMinor: Number.isSafeInteger(v) ? v : null, anchorDay: anchor,
      text: `Proposal: ${m.total} reimbursement ${m.total === 1 ? 'row' : 'rows'} in the loaded Reimbursements file match this item by ${m.basis === 'order' ? 'order id' : 'SKU'} and are dated after ${anchor}. Read the rows. Nothing is closed until the office confirms, and the amount and state of this item do not change.` });
  }
  return out;
}
/** Records the office's confirmation as a decision. Recomputes the proposal from the same inputs: no proposal, no close. */
export function confirmClosing(store, { clientId, periodId, run, reimbursements, anchors, afterDay, findingKey: key, reason, by, at, auth }) {
  const p = proposeClosings({ run, decisions: store.decisions?.[clientId] ?? [], reimbursements, anchors, afterDay }).find((x) => x.findingKey === key);
  if (p?.refusedOnly) throw new TypeError('closing: the only matching rows are not exact, so there is nothing to confirm');
  if (!p) throw new TypeError('closing: no matching rows for this item, so there is no proposal to confirm');
  return recordDecision(store, { clientId, periodId, run, input: { findingKey: key, action: 'close_reimbursed', reason, by, matchedRows: p.matchedRows }, at, auth });
}
