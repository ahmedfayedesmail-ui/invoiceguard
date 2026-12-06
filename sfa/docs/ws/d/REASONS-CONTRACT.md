# finding.reasons: the shape D consumes (workstream D, for A and Main)

`finding.reasons` is an array of `{ code, text?, beforeMinor?, afterMinor?, currency? }`.

- `code` (string, required). Upper snake case. Shown verbatim in report.json, findings.csv (`reason_codes`), report.md and the case text.
- `text` (string, optional). The seller-facing sentence. If it is missing, D shows its own sentence for the codes it knows (state.js `KNOWN_REASON_CODES`). For any other code D shows a generic sentence ("The audit gave a reason this report has no wording for...") plus the raw code. A reason is never dropped.
- `beforeMinor`, `afterMinor` (integers, minor units of `currency`, default the finding's currency). Required when the reason explains why a figure moved. Both ends are printed ("changed the amount from X to Y"). If only one is given, D says the other end is missing.
- D reads reasons only. It never derives `claimState`, `submitState` or a reason itself when `finding.reasons` is non-empty. When the gate sends none, D falls back to the reason codes it can name from fields the engine already sets (see `reasonCodesOf`).

Wording is the gate's. D never edits `text`; it only passes it through the sanitiser.
