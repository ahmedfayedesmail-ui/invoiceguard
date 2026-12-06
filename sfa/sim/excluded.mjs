// Counts the ground-truth faults that the main scorer leaves out as "not eligible" (below the product's documented thresholds), and whether the product reported them anyway. Nothing is hidden: run.mjs scores the eligible ones, this reports the rest. Usage: node sim/excluded.mjs FROM TO
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { eligible } from '../tools/eval.mjs';
import { sellerCase } from './fleet.mjs';
const [from, to] = [Number(process.argv[2]), Number(process.argv[3])]; const T = {};
const reason = (l, g) => l.kind === 'fee_step' ? (l.pct < 5 ? 'step_under_5pct' : l.rowCount < 3 ? 'fewer_than_3_rows' : 'abs_under_0.10') : l.kind === 'referral_step' ? (l.rowCount < 3 ? 'fewer_than_3_rows' : 'rate_under_1pt') : l.kind === 'dim_inflate' ? (l.factor < 1.1 ? 'factor_under_1.1' : 'preview_not_fresh') : 'other';
for (let id = from; id <= to; id++) {
  const c = sellerCase(id); if (c.overlay !== 'none') continue; const g = generate(c.config); const sur = c.config.faults.find((f) => f.kind === 'surcharge');
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, surcharge: sur ? { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-01-01', source: 'synthetic input' } : undefined });
  for (const l of g.ledger) {
    const el = eligible(l, g); const k = `${l.kind}|${el ? 'eligible' : reason(l, g)}`; T[k] ??= { n: 0, found: 0 }; T[k].n++;
    const rules = { fee_step: ['D1', 'D4'], referral_step: ['D5'], dim_inflate: ['D3'], surcharge: ['D6'], other_lump: ['D7'], dup_line: ['D8'] }[l.kind] ?? [];
    if (r.findings.some((f) => rules.includes(f.rule) && (l.kind === 'other_lump' || l.kind === 'dup_line' ? true : f.sku === l.sku && (l.kind === 'dim_inflate' || f.firstDay === l.firstDay)))) T[k].found++;
  }
}
console.log(JSON.stringify(T, null, 1));
