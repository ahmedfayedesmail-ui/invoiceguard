// Usage: node sim/equal.mjs FROM TO [chunkSize]
// Differential equality harness for the chunked reader (Round 6, B1).
// Runs the SAME generated case through the reference engine path and the candidate path
// (chunked when src/engine accepts it, otherwise the reference again) and requires the two
// AuditReports to be BYTE-IDENTICAL after canonicalization (keys sorted, numbers exact).
// The owner's acceptance rule: proof of equality vs full reference processing. A tolerance is not equality.
// Exit 1 and print the case id on the first divergence. SYNTHETIC ONLY.
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { sellerCase } from './fleet.mjs';
import { shuffleRows, otherStorePreview, agreesPreview, skuCaseSplit, dupFeeLines, truncateLast, badSummary } from './overlays.mjs';

const [from, to] = process.argv.slice(2).map(Number);

// Canonical form: plain JSON with every object key sorted, so key insertion order cannot hide a diff.
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = canon(v[k]);
    return o;
  }
  return v;
}

// The candidate runner. When B1 lands a chunked entry point it plugs in HERE, behind the same input shape;
// until then the reference audits twice, which also pins the engine's determinism invariant on every case.
async function candidate(input) {
  return runAudit(input);
}

function inputFor(id) {
  const c = sellerCase(id);
  let cfg = c.config; if (c.overlay === 'split') cfg = { ...cfg, periodDays: Math.max(7, Math.floor(cfg.periodDays / 2)) };
  const g = generate(cfg);
  let files = g.files, prev = g.feePreview;
  if (c.overlay === 'shuffle') files = shuffleRows(files, id); if (c.overlay === 'dupImport') files = [...files, ...files];
  if (c.overlay === 'noPreview') prev = undefined; if (c.overlay === 'previewOtherStore') prev = otherStorePreview(prev, c.profile.store); if (c.overlay === 'previewAgrees') prev = agreesPreview(prev);
  if (c.overlay === 'skuCaseSplit') files = skuCaseSplit(files); if (c.overlay === 'dupLinesInjected') files = dupFeeLines(files); if (c.overlay === 'truncatedTail') files = truncateLast(files); if (c.overlay === 'badSummary') files = badSummary(files);
  const sur = cfg.faults.find((f) => f.kind === 'surcharge');
  return { id, overlay: c.overlay, input: { settlements: files, feePreview: prev ?? undefined, declared: g.declared, surcharge: sur ? { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-01-01', source: 'synthetic input' } : undefined } };
}

let diverged = 0;
for (let id = from; id <= to; id++) {
  const { overlay, input } = inputFor(id);
  const a = canon(runAudit(structuredClone(input)));
  const b = canon(await candidate(structuredClone(input)));
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    console.log(`DIVERGENCE case ${id} overlay ${overlay}`);
    diverged++;
    break;
  }
  if ((id - from + 1) % 100 === 0) console.log(`${id - from + 1} cases identical`);
}
console.log(diverged ? 'FAILED: reports differ' : `OK: cases ${from}-${to} byte-identical`);
process.exit(diverged ? 1 : 0);
