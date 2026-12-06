# Multi-client workspace (Round 6, workstream B2): acceptance contract

Status: acceptance contract, Integration Lead, round 6. The design is `docs/ACCOUNTING-WORKFLOW.md` (team 3, round 4); this file is what the build is judged against. Mode A only: a `.sfaws` store-only ZIP saved with the browser's normal download and re-opened with a file picker. Mode B (File System Access write-back) and Mode C (IndexedDB) stay out unless the owner accepts the security review; `SECURITY.md` T2/S2.2 is unchanged by this work.

## 1. Acceptance criteria

1. Round trip: a workspace with 200 synthetic clients, 12 periods each, saves and re-opens with every client, period snapshot, excerpt, decision and log entry intact. Opening reads only `MANIFEST.json`, `workspace.json` and the client index (lazy per-client reads after that).
2. Integrity: every entry's SHA-256 in the manifest is verified on open. A corrupted, truncated or tampered entry is named and refused; the rest of the workspace is not silently loaded around it.
3. Duplicate import: a file whose SHA-256 is already in the workspace is flagged "already imported for <client>/<period>", never silently merged. A re-drop for a full-grade package is verified against the snapshot SHA-256 and refused on mismatch.
4. No silent loss: retention pruning replaces an old period's snapshot with an explicit "snapshot pruned" marker; pruned periods keep summary and decisions, and the UI says comparison is no longer line-by-line for them.
5. Unsaved state: the persistent footer shows "Saved: <time>" or "NOT SAVED"; closing or navigating away with unsaved changes shows the banner. The page itself keeps nothing between sessions.
6. The office layer never changes claimState or money. No decision turns a held item or an estimate into claimable money (challenged by C3 with a failing-test-first proof).
7. Size: the workspace file for the reference office (200 clients, 12 periods retained in full) is measured and the declared limit derived from the measurement, per the design's size model. Asserted numbers without measurement are not accepted.
8. The page states at save time that the workspace file is client-confidential data. No cloud or share control exists. The file name is never read for logic.

## 2. Evidence required

- Red-first tests for each criterion, in the existing per-directory gate layout.
- A synthetic reference office generator (seeded, in `gen/` or `sim/`) so criterion 1 and 7 are reproducible and tied to a commit.
- The no-network and no-persistence tests (S2.2 family) still green without modification.

## 3. Explicit non-goals this round

Encryption/passphrase scheme, Mode B/C, any login or identity for `by` labels (typed free-text labels per the design, section 8), any real client data.
