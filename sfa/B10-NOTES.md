# B10 working notes (round 6) — detection thresholds and honesty
Base: local/sfa-round4 @ 9e375ce. Scope from architect via main:
1. Fix D4 wrong reason text when the EARLIER fee level is the short one.
2. Add D5 not-checked note for runs shorter than minBase (silent referral miss).
3. List 1-2 line later-level changes as 'unconfirmed change' (never money, never a finding) + surface in report.
4. stepPct 5->4, refStepPts 1.0->0.5, justified by re-measured FP cost; minBase/minRun unchanged.
Not in scope: refund netting (architect owns).
Log:
- cloned bundle, branch b10/detection-honesty created.
- Red tests test/a-engine/b10-detection-honesty.test.js (6), all red at 9e375ce, green after implementation (commit 3839dc2).
- Implementation: D4 reason names the short side; D1 note for short earlier level with no Fee Preview (ADDITION beyond assignment, flagged);
  D5 notes for short earlier level and trailing 1-(minRun-1) line changes ('unconfirmed change'); stepPct 5->4, refStepPts 1.0->0.5.
- Measurements at 9e375ce and at HEAD: FP panels (clean+decoy, other SKUs, T1, 200 noisy clean) all zero FP before AND after; TP 53/55 both.
  Shared bench identical: T1 76/89, T3 87/89, hardFP 0, T8 clean 0/30 decoy 0/20.
- Golden: 26 cases, 25 only threshold-echo text, corpus-1001 gains the intended 4.5% D1 finding (1.26 EUR needs_review). Committed 18351a6 with per-case diff.
- Oracle: D1-N1 moved to 3.3% (no-step), D1-EDGE added at exactly 4% (step). Committed.
- Suites green: a-engine 223, b-ingest 123, b1-chunked 24, contracts 36, d-report 349, oracle 15, i-package 29, h-deadlines 61,
  c-runtime 60, office 59, h-oversize 44, w1 21, w2 12, w3 18, h-redteam 12, final-review 85, integration 36.
  c1-reader-red-team 182 pass, 1 pre-existing env-conditional skip (needs C1_ADAPTER/B1 patch, unrelated).
- BLOCKER for architect: eval.test.js + regression.test.js encode old thresholds in tools/eval.mjs eligible() and the frozen corpus.
  With stepPct 4 / refStepPts 0.5: 4-5% fee steps are caught by D1 but NOT by D4 (previewTolPct still 5), and 0.5pt referral steps
  are caught ~73% (below any 100% guarantee). Honest regeneration needs a policy decision (see report). Not run to green:
  eval.test.js, regression.test.js (blocked), g-quality, f-safety, e-web, b7-office, b2-workspace, c2-workspace (time).
