// Claim holds: a finding whose filing still needs a report this run does not hold is held for review.
// It reads "needs review", its money is in no total of ready money, and it gets no filing file. The hold reason stays on the finding as data,
// with the sentence that says what unlocks it (HELD_UNTIL in report/state.js), so a consumer never has to guess.
//
// This lives in the engine because the gate is the one owner of the state: deciding the hold in the report layer instead would leave the
// gate's totals counting money the report had already withheld. The checklist data and the window data are read, never copied.
//
// A Fee Preview releases the hold for a finding only when it was PARSED and has a row for that finding's SKU (one candidate, not ambiguous)
// whose store and currency, when the row names them, agree with the finding, and that carries both the dimensions and the weight with a
// recognised unit, every value finite and above zero. A file that is empty, header-only, not a Fee Preview, or about other SKUs releases nothing. The Fee Preview is a snapshot with
// no period column, so it cannot be matched to the settlement period: the hold text says what it does and does not show.
import { claimHoldReasons } from '../../report/claim-checklist.js';
import { marketCode } from '../market.js';
import { r4 } from '../shared.js';

/** Does the parsed Fee Preview carry this finding's own SKU with the measurements the claim asks for? */
export function previewCoversFinding(preview, f) {
  if (!preview?.ok || !Array.isArray(preview.rows) || !f?.sku) return false;
  const sku = String(f.sku);
  const rows = preview.rows.filter((r) => r.sku === sku);
  if (!rows.length) return false;
  if (Array.isArray(preview.ambiguousKeys) && preview.ambiguousKeys.some((a) => String(a?.[1] ?? '') === sku)) return false;
  const mk = marketCode(f.marketplace), cur = String(f.currency ?? '');
  // A store the row names must map to the SAME market code as the finding (exact equality, one table); a blank or unreadable store releases nothing (the row must name the store).
  const ok = rows.filter((r) => (mk != null && marketCode(r.store) === mk) && (!r.currency || !cur || String(r.currency) === cur));
  if (ok.length !== 1) return false; // none agree, or several rows could be the one: never pick
  const r = ok[0], pos = (v) => Number.isFinite(v) && v > 0;
  return r.hasDims === true && r.hasWeight === true && pos(r.longest) && pos(r.median) && pos(r.shortest) && pos(r.weight);
}

/** The Fee Preview row that covers this finding (same SKU, same store, same currency), or null when none or several could be it. */
function coveringRow(preview, f) {
  if (!preview?.ok || !Array.isArray(preview.rows) || !f?.sku) return null;
  const mk = marketCode(f.marketplace), cur = String(f.currency ?? '');
  const ok = preview.rows.filter((r) => r.sku === String(f.sku) && mk != null && marketCode(r.store) === mk && (!r.currency || !cur || String(r.currency) === cur));
  return ok.length === 1 ? ok[0] : null;
}
/** A per-unit fulfilment fee step whose new level the current Fee Preview already expects (the gap is below the Fee Preview tolerance). The Fee Preview is a snapshot with no period, so it cannot show the step was an error; it shows the opposite possibility. */
export function previewAgreesWithStep(preview, f, p) {
  if (f?.rule !== 'D1' || !/perunit/i.test(String(f.feeLine ?? '').replace(/[^a-z]/gi, ''))) return false;
  const r = coveringRow(preview, f); if (!r || !Number.isFinite(r.expectedFee) || !Number.isFinite(f.newPerUnit)) return false;
  return f.newPerUnit - r.expectedFee < Math.max(p?.previewTolAbs ?? 0, r.expectedFee * (p?.previewTolPct ?? 0) / 100);
}

/** 'column' when the Fee Preview has no expected-fee column at all, 'cell' when the covering row's value cannot be read, else false. Either way the agreement check cannot be made, so it fails closed. */
export function previewFeeUnreadable(preview, f) {
  if (f?.rule !== 'D1' || !/perunit/i.test(String(f.feeLine ?? '').replace(/[^a-z]/gi, ''))) return false;
  const r = coveringRow(preview, f); if (!r) return false;
  const cols = preview?.columnsPresent ?? []; if (!cols.includes('expected-fulfillment-fee-per-unit') && !cols.includes('expected-domestic-fulfilment-fee-per-unit')) return 'column';
  return Number.isFinite(r.expectedFee) ? false : 'cell';
}

export function deriveClaimHolds(c) {
  let withheld = 0;
  for (const f of c.findings) {
    const provided = new Set(previewCoversFinding(c.preview, f) ? ['fee_preview'] : []);
    if (previewAgreesWithStep(c.preview, f, c.p)) f.previewAgrees = r4(c.preview.rows.find((r) => r.sku === String(f.sku) && marketCode(r.store) === marketCode(f.marketplace)).expectedFee);
    { const u = previewFeeUnreadable(c.preview, f); if (u) f.previewUnreadable = u; }
    f.claimHold = claimHoldReasons(f, { marketplace: f.marketplace, provided });
    if (c.input?.feePreview && f.claimHold.some((h) => h.code === 'HELD_CLAIM_REPORT_MISSING')) withheld++;
  }
  if (withheld) c.health.dataQuality.push(`A Fee Preview was provided, but it does not give the dimensions and weight for ${withheld} of the findings (no row for that SKU, a row for another store or currency, or no measurements). Those stay in needs review.`);
  return {};
}
