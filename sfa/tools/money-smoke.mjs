import { fileURLToPath } from "node:url";
const root = process.argv[2] || fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "");
const { cases } = await import(root + '/test/integration/golden-cases.js');
const { runAudit } = await import(root + '/src/engine.js');
let bad = [], n = 0, shapes = new Set();
for (const c of cases()) {
  const r = runAudit(c.input); if (!r.ok) continue; n++;
  const bc = r.totals && r.totals.byCurrency;
  if (!bc) { bad.push(c.name + ': no totals.byCurrency'); continue; }
  const sum = {};
  for (const f of r.findings) {
    if (f.claimState === undefined) { bad.push(c.name + ': finding without claimState ' + f.id); continue; }
    if (f.claimState === 'claimable') { const cur = f.currency || (f.id.split(':').pop().split('|')[0]); (sum[cur] ||= 0); sum[cur] += Math.round(Math.abs(Number(f.money || 0)) * 100); }
    else if (f.claimable === true) bad.push(c.name + ': claimable flag true on non-claimable ' + f.id + ' ' + f.claimState);
  }
  for (const [cur, v] of Object.entries(bc)) {
    for (const k of ['claimable', 'needsReview', 'estimate']) if (!(k in v)) bad.push(c.name + ' ' + cur + ': missing ' + k);
    shapes.add(Object.keys(v.claimable || {}).sort().join(','));
    const m = v.claimable && v.claimable.minor;
    if (m !== undefined && sum[cur] !== undefined && Math.abs(m) !== sum[cur]) bad.push(`${c.name} ${cur}: claimable.minor ${m} != sum of claimable findings ${sum[cur]}`);
  }
}
console.log(JSON.stringify({ cases: n, shapes: [...shapes], bad }));
process.exit(bad.length ? 1 : 0);
