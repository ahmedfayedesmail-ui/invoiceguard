// Compare bench/run.mjs outputs case-by-case, without reading truth into the detector.
import { readFileSync } from 'node:fs';
const [basePath, candidatePath] = process.argv.slice(2);
const base = JSON.parse(readFileSync(basePath)), candidate = JSON.parse(readFileSync(candidatePath));
const key = (x) => [x.client, x.market, x.period].join('|');
const minimal = (f) => ({ rule: f.rule, sku: f.sku, firstDay: f.firstDay, money: f.money, state: f.state });
const changes = {};
for (const mode of ['T1', 'T3']) {
  const byKey = new Map(candidate[mode].map((x) => [key(x), x]));
  changes[mode] = [];
  for (const unit of base[mode]) {
    const a = unit.findings.filter((x) => x.rule === 'D5').map(minimal);
    const b = byKey.get(key(unit)).findings.filter((x) => x.rule === 'D5').map(minimal);
    if (JSON.stringify(a) !== JSON.stringify(b)) changes[mode].push({ unit: key(unit), before: a, after: b });
  }
}
console.log(JSON.stringify({ basePin: base.pin, candidatePin: candidate.pin, changes }, null, 2));
