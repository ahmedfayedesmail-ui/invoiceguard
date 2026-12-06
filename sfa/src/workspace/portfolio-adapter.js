// Portfolio adapter: builds the office portfolio world from a re-opened .sfaws workspace.
//
// The workspace stores no parsed settlement rows (privacy: only the audit report, cited lines and the
// per-period line fingerprints leave the import). The cross-period duplicate check therefore compares the
// stored line fingerprints, which are pseudonymous, not anonymous: they are keyed hashes of the line
// identity under a per-client key, so the same client's periods can be compared while the line text itself
// is never stored. A period whose fingerprints are missing (saved before fingerprints existed), broken,
// keyed differently, or discarded by retention is reported as not checkable, with the reason, and is never
// silently skipped.
//
// Pure read path: nothing here writes to the workspace, recomputes money, or touches the network.

import { saltCheckOf } from './line-fingerprint.js';

/**
 * re: a workspace opened with openWorkspace (the read side of src/workspace/workspace.js).
 * -> { clients: [{ clientId, label, periods }], decisions: {} } in the shape buildPortfolioQueue consumes:
 *    each period carries either lineFingerprints (checked against the client's key first) or a
 *    fingerprintStatus of missing_legacy | error | salt_mismatch | pruned, plus the stored report so the
 *    money lanes keep working. An unreadable client raises the read error; it is never silently omitted.
 */
export async function portfolioWorldFromWorkspace(re) {
  const clients = [];
  for (const rec of re.list()) {
    let data;
    data = await re.client(rec.id);
    const salt = data?.client?.fingerprintSalt ?? null;
    const expected = salt == null ? null : await saltCheckOf(salt);
    const summaries = await re.periods(rec.id);
    const periods = [];
    for (const [i, sum] of summaries.entries()) {
      const order = Number.isFinite(sum.seq) ? sum.seq : i;
      const base = { periodId: sum.id, label: sum.label, order };
      if (sum.snapshot === 'pruned') { periods.push({ ...base, fingerprintStatus: 'pruned' }); continue; }
      const full = await re.period(rec.id, sum.id);
      const snap = full.snapshot ?? {};
      const common = { ...base, runId: String(snap.runSeq ?? i), ruleVersion: snap.toolVersion ?? null, snapshot: 'full', report: snap.report };
      if (snap.lineFingerprints) {
        if (expected != null && snap.lineFingerprints.saltCheck !== expected) {
          periods.push({ ...common, fingerprintStatus: 'salt_mismatch' });
        } else {
          periods.push({ ...common, lineFingerprints: snap.lineFingerprints });
        }
      } else if (snap.lineFingerprintsError) {
        periods.push({ ...common, fingerprintStatus: 'error', fingerprintNote: snap.lineFingerprintsError });
      } else {
        periods.push({ ...common, fingerprintStatus: 'missing_legacy' });
      }
    }
    clients.push({ clientId: rec.id, label: rec.label, periods });
  }
  return { clients, decisions: {} };
}
