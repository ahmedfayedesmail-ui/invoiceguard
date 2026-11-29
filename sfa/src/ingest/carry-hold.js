// A currency carried to a blank-currency row (settlement.js, W1) rests on an unverified assumption: one currency per settlement.
// Money that depends on such rows must not stay claimable. This marks the finding with the engine's existing derive-stage hold (f.holds), which the gate turns into
// needs_review with the text below, and adds a finding-level assumption line. Rows are matched by file and line, the same refs every rule already carries.
const TEXT = 'The currency of some lines behind this figure was not on the lines themselves. It was taken from the settlement\'s other lines or summary line, on the assumption that a settlement has one currency. That assumption is not confirmed against a real file, so the figure is held for review.';
export function applyCarryHolds(findings, rows) {
  const assumed = new Set(); for (const r of rows) if (r.currencyAssumed) assumed.add(r.file + ':' + r.line);
  if (!assumed.size) return 0; let n = 0;
  for (const f of findings) {
    if (!(f.refs ?? []).some((x) => assumed.has(x.file + ':' + x.line))) continue;
    (f.holds ??= []).push({ code: 'CURRENCY_ASSUMED', text: TEXT }); f.assumptions = [...(f.assumptions || []), 'Currency stated as assumed: taken from the settlement, not from these lines.']; n++;
  }
  return n;
}
