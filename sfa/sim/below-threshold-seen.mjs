// For planted fee steps under the 5% default: is the series counted in the report's "below the step threshold" line? node sim/below-threshold-seen.mjs FILESDIR TRUTHDIR (synthetic)
import { readdirSync, readFileSync } from 'node:fs';
import { runAudit } from '../src/engine.js';
const [dir, tdir] = process.argv.slice(2); let planted = 0, casesWith = 0, seen = 0, none = [];
for (const c of readdirSync(dir).filter((x) => x.startsWith('case-')).sort()) {
  const t = JSON.parse(readFileSync(`${tdir}/${c}.json`, 'utf8')); const n = t.ledger.filter((l) => l.kind === 'fee_step' && l.pct < 5 && l.rowCount >= 3).length; if (!n) continue; planted += n; casesWith++;
  const p = `${dir}/${c}`; const fs = readdirSync(p).filter((f) => /^settlement-\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11))).map((f) => readFileSync(`${p}/${f}`, 'utf8'));
  const inp = JSON.parse(readFileSync(`${p}/inputs.json`, 'utf8')); const r = runAudit({ settlements: fs, declared: inp.declared });
  const b = r.health.coverage.belowThreshold; const s = Object.values(b.byCurrency).reduce((a, x) => a + x.series, 0) + (b.unknownCurrencySeries || 0); if (s > 0) seen++; else none.push(c);
}
console.log(JSON.stringify({ plantedUnder5With3Rows: planted, casesWithOne: casesWith, casesWhereReportCountsABelowThresholdSeries: seen, casesWithNoCount: none.slice(0, 8) }));
