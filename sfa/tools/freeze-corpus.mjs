// Freezes a regression corpus: synthetic inputs plus the expected findings. Run only on purpose; commit the diff.
import { makeConfig, eligible } from './eval.mjs';
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { score } from './eval-lib.js';
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync(new URL('../corpus/', import.meta.url), { recursive: true });
const cases = [];
for (let seed = 1001; seed <= 1012; seed++) {
  const cfg = { ...makeConfig(seed), skus: 4, days: 42, periodDays: 21 }; cfg.faults = cfg.faults.filter((f) => !f.sku || Number(f.sku.slice(-3)) <= 4);
  const g = generate(cfg); const sur = cfg.faults.find((f) => f.kind === 'surcharge');
  const input = { settlements: g.files, feePreview: g.feePreview, declared: g.declared, surcharge: sur ? { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-01-01', source: 'synthetic input' } : undefined };
  const r = runAudit(input); const s = score(r, { ...g, ledger: g.ledger.filter((l) => eligible(l, g)) });
  if (Object.keys(s.fp).length || Object.keys(s.fn).length) { console.error('seed', seed, 'does not match its ledger, not freezing', s.fpList, s.fnList); continue; }
  cases.push({ seed, synthetic: true, input, ledger: g.ledger.map(({ id, kind, sku, money, firstDay, detectableBy }) => ({ id, kind, sku, money, firstDay, detectableBy })), expected: r.findings.map((f) => ({ id: f.id, rule: f.rule, money: f.money ?? f.extraMoney ?? null, units: f.units, firstDay: f.firstDay, refsTotal: f.refsTotal })) });
}
writeFileSync(new URL('../corpus/regression-v1.json', import.meta.url), JSON.stringify({ note: 'SYNTHETIC data only. Expected results were checked against the generator ledger at freeze time.', cases }));
console.log('frozen', cases.length, 'cases');
