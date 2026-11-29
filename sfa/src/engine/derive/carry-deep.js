// A finding's money can rest on lines that are not in its main refs: the earlier-level lines (baselineRefs) and the reversal and refund lines it netted off.
// The ingest hold (applyCarryHolds) looks at refs only, so this wrapper hands it every line a finding rests on, then copies the hold and the assumption line back.
import { applyCarryHolds } from '../../ingest/carry-hold.js';
import { RESTS_ON_CARRIED } from '../shared.js';
export function applyCarryHoldsDeep(findings, rows) {
  // A list handed out by refList/reversalRefs/refundRefs is remembered when a carried line sat in the full list, even past the cap; such a finding gets a stand-in ref that is one of the carried lines.
  const probe = rows.find((r) => r.currencyAssumed);
  const past = (f) => probe && [f.refs, f.baselineRefs, f.reversalRows, f.refundRows].some((l) => l && RESTS_ON_CARRIED.has(l)) ? [{ file: probe.file, line: probe.line }] : [];
  const shadows = findings.map((f) => ({ refs: [...(f.refs ?? []), ...(f.baselineRefs ?? []), ...(f.reversalRows ?? []), ...(f.refundRows ?? []), ...past(f)], holds: [...(f.holds ?? [])], assumptions: [...(f.assumptions ?? [])] }));
  const n = applyCarryHolds(shadows, rows);
  if (n) findings.forEach((f, i) => { if (shadows[i].holds.length !== (f.holds ?? []).length) { f.holds = shadows[i].holds; f.assumptions = shadows[i].assumptions; } });
  return n;
}
