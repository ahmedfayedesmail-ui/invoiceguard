// Read-only identity and fingerprint of a gate finding. The office layer never writes a finding: these functions only read.
import { canonical, hashText } from './canon.js';
import { findingKey as crossPeriodKey } from './finding-key.js';
/** Cross-run identity. The canonical key is B4's date-free cross-period key (finding-key.js): the engine id embeds a
 *  window-dependent day (measured: one D4 finding, three ids across windows), so keying on id shows one problem as
 *  removed plus added. Money, rows and state are NOT part of the key: they are what a re-run may change, and that
 *  change is what makes a decision stale. */
const keyCache = new WeakMap(), fpCache = new WeakMap(); // findings are never mutated by this layer, so a per-object cache is safe and keeps a 10k-finding queue cheap
const memo = (cache, f, fn) => { if (f === null || typeof f !== 'object') return fn(f); let v = cache.get(f); if (v === undefined) { v = fn(f); cache.set(f, v); } return v; };
export const findingKey = (f) => memo(keyCache, f, () => crossPeriodKey(f).key);
/** What a decision was made on. If any of this changes in a re-run, the decision no longer applies to the new numbers. */
export const fingerprint = (f) => memo(fpCache, f, computeFingerprint);
function computeFingerprint(f) {
  return hashText(canonical({
    money: f?.money ?? null, extraMoney: f?.extraMoney ?? null, units: f?.units ?? null, currency: f?.currency ?? null,
    claimState: f?.claimState ?? null, refs: (f?.refs ?? []).map((r) => [r.file, r.line]), refsTotal: f?.refsTotal ?? (f?.refs?.length ?? 0),
    reasons: (f?.reasons ?? []).map((r) => r.code),
  }));
}
/** Map key -> finding. A duplicated id is an engine fault: both findings are set aside as ambiguous, never silently picked. */
export function indexFindings(report) {
  const byKey = new Map(); const ambiguous = new Set(); const seen = new Map();
  for (const f of report?.findings ?? []) { const k = findingKey(f); seen.set(k, (seen.get(k) ?? 0) + 1); byKey.set(k, f); }
  for (const [k, n] of seen) if (n > 1) { ambiguous.add(k); byKey.delete(k); }
  return { byKey, ambiguous };
}
