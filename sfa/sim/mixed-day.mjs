// Mixed-fee-day cases (SYNTHETIC, with ground truth): both fee levels on the day the change starts. node sim/mixed-day.mjs
// Truth = units at the new level x (new - old) per unit. The file is edited after generation, so the product never sees the plan.
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
const SKU = 'SYN-SKU-002', OLD = 3.95, NEW = 8.0; const out = [];
for (const seed of [7, 11, 23, 31]) for (const mode of ['pure', 'alternate-first-day', 'old-after-new-same-day', 'last-new-day-has-old']) {
  const g = generate({ seed, refundRate: 0, faults: [{ kind: 'fee_step', sku: SKU, day: 20, newFee: 800 }] });
  const files = g.files.map((t) => t.split('\n'));
  const idx = []; files.forEach((f, fi) => f.forEach((ln, li) => { if (ln.includes(SKU) && ln.includes('FBAPerUnitFulfillmentFee')) { const c = ln.split('\t'); idx.push({ fi, li, c, day: c[16], units: +c[c.length - 1] || +c[c.findIndex((x) => x === SKU) + 1] }); } }));
  const days = [...new Set(idx.filter((x) => Math.abs(+x.c[14]) > 5 * x.units).map((x) => x.day))].sort(); const first = days[0], last = days[days.length - 1];
  const delta = {}; const set = (x, v) => { delta[x.fi] = (delta[x.fi] ?? 0) + v - +x.c[14]; x.c[14] = v.toFixed(2); }; let k = 0; for (const x of idx) { const col = x.c.findIndex((v) => v === SKU) + 1; const u = +x.c[col]; const isNew = Math.abs(+x.c[14]) > OLD * u * 1.5;
    if (mode === 'alternate-first-day' && x.day === first && isNew && k++ % 2 === 0) set(x, -OLD * u);
    if (mode === 'old-after-new-same-day' && x.day === first && isNew && k++ % 3 === 2) set(x, -OLD * u);
    if (mode === 'last-new-day-has-old' && x.day === last && isNew && k++ % 2 === 0) set(x, -OLD * u);
    files[x.fi][x.li] = x.c.join('\t'); }
  for (const [fi, d] of Object.entries(delta)) { const li = files[fi].findIndex((ln) => /^SYN-SET-\d+\t[^\t]*\t[^\t]*\t[^\t]*\t-?\d/.test(ln)); const c = files[fi][li].split('\t'); c[4] = (+c[4] + d).toFixed(2); files[fi][li] = c.join('\t'); }
  let truth = 0; for (const x of idx) { const col = x.c.findIndex((v) => v === SKU) + 1; const u = +x.c[col]; if (Math.abs(+x.c[14]) > OLD * u * 1.5) truth += (Math.abs(+x.c[14]) / u - OLD) * u; }
  const r = runAudit({ settlements: files.map((f) => f.join('\n')) }); const f = r.findings.find((q) => q.sku === SKU && (q.rule === 'D1' || q.rule === 'D4'));
    out.push({ seed, mode, truth: +truth.toFixed(2), found: !!f, rule: f?.rule, money: f?.money ?? f?.extraMoney, claimable: !!f?.claimable, state: f?.state ?? f?.claimState });
}
console.table(out);
