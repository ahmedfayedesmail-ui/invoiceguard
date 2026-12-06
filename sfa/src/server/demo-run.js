// The bounded "Run the check" a person can press in the app.
//
// What it is: the engine, run end to end on a file this server generates itself from gen/generate.js. Nothing is read from disk, no
// seller's export is involved, and the result is never written into a client's record. What it is for: showing that the check runs
// inside the app, with the same engine and the same rule pack, instead of asking a person to take that on trust.
//
// What it is not: evidence about any real file. A synthetic file has no messy header, no mis-encoded characters, no missing period,
// and no seller behind it. Every answer that leaves here carries SYNTHETIC_LABEL, and the page shows it above the numbers.
import { generate } from '../../gen/generate.js';
import { runAudit } from '../engine.js';

export const SYNTHETIC_LABEL = 'Synthetic demo run: this file was generated inside the app, not a seller\'s own export. It shows the check runs end to end and says nothing about a real file.';

// Fixed and the same every time: eight weeks of rows with one fee step on the second SKU half way through, which the engine finds
// twice (the step itself and its effect on the level check). A demo that found nothing would prove less and would read as "no problem
// here"; one with a fault that only lands in "not checked" reads worse.
const DEMO_OPTS = Object.freeze({ seed: 7, days: 56, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }] });

export function runSyntheticCheck() {
  const g = generate(DEMO_OPTS);
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview });
  const findings = Array.isArray(r.findings) ? r.findings : [];
  const notChecked = Array.isArray(r.unchecked) ? r.unchecked : [];
  return {
    synthetic: true,
    label: SYNTHETIC_LABEL,
    ok: r.ok !== false,
    files: g.files.length,
    findings: findings.length,
    notChecked: notChecked.length,
    ruleVersion: r.ruleVersion ?? r.rulePack?.version ?? null,
    rulesRun: Array.isArray(r.health?.rulesRun) ? r.health.rulesRun.length : null,
    firstFinding: findings.length ? { rule: String(findings[0].rule ?? ''), sku: String(findings[0].sku ?? '') } : null,
    // Round 8 UX H1: the page showed a count that disappeared on reload, so the demo proved nothing a person could look at. The list
    // is capped and the page says how many of the total it is showing. It is the server's own synthetic run, so it holds no client data.
    findingsList: findings.slice(0, 10).map((f) => ({ rule: String(f.rule ?? ''), title: String(f.title ?? ''), claimState: String(f.claimState ?? '') })),
    findingsShown: Math.min(findings.length, 10),
  };
}
