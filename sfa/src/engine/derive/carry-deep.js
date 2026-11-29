// A finding's money can rest on lines that are not in its main refs: the earlier-level lines (baselineRefs) and the reversal and refund lines it netted off.
// The ingest hold (applyCarryHolds) looks at refs only, so this wrapper hands it every line a finding rests on, then copies the hold and the assumption line back.
import { applyCarryHolds } from '../../ingest/carry-hold.js';
export function applyCarryHoldsDeep(findings, rows) {
  const shadows = findings.map((f) => ({ refs: [...(f.refs ?? []), ...(f.baselineRefs ?? []), ...(f.reversalRows ?? []), ...(f.refundRows ?? [])], holds: [...(f.holds ?? [])], assumptions: [...(f.assumptions ?? [])] }));
  const n = applyCarryHolds(shadows, rows);
  if (n) findings.forEach((f, i) => { if (shadows[i].holds.length !== (f.holds ?? []).length) { f.holds = shadows[i].holds; f.assumptions = shadows[i].assumptions; } });
  return n;
}
