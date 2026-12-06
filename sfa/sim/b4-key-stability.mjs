// B4 validation of findingKey stability on SYNTHETIC multi-period data (Level 2, synthetic technical).
// Truth: the generator's fault ledger (independent of the engine). Same underlying data is audited in several
// windows of its monthly files; a stable key must give the same key for the same fault in every window that
// reports it. Also checks that two different faults never share a key within one run.
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { findingKey } from '../src/office/finding-key.js';
const SEEDS = Number(process.argv[2] ?? 12);
const WINDOWS = { A: [0, 1], B: [0, 1, 2], C: [1, 2], D: [2, 3], E: [0, 1, 2, 3] };
const stats = {}; // rule -> {pairs, keyStable, idStable, absentWindows, presentWindows}
let collisions = 0, runs = 0, falseJoin = 0;
const bump = (r, k, n = 1) => { (stats[r] ??= { pairs: 0, keyStable: 0, idStable: 0, present: 0, absent: 0 })[k] += n; };
for (let seed = 1; seed <= SEEDS; seed++) {
  const R = (a) => ((seed * 9301 + a * 49297) % 233280) / 233280;
  const faults = [
    { kind: 'fee_step', sku: 'SYN-SKU-001', day: 5 + Math.floor(R(1) * 20), newFee: 450 + Math.floor(R(2) * 300) },
    { kind: 'fee_step', sku: 'SYN-SKU-002', day: 15 + Math.floor(R(3) * 20), newFee: 600 + Math.floor(R(4) * 300) },
    { kind: 'referral_step', sku: 'SYN-SKU-003', day: 20 + Math.floor(R(5) * 15), rate: 18 + Math.floor(R(6) * 5) },
    { kind: 'dup_line', sku: 'SYN-SKU-004', day: 28 + Math.floor(R(7) * 10) },
  ];
  const g = generate({ seed, skus: 5, days: 56, periodDays: 14, faults, noise: seed % 2 ? { alt: 0.05 } : undefined, ordersPerDay: 1.5 });
  const per = {};
  for (const [w, idx] of Object.entries(WINDOWS)) {
    const r = runAudit({ settlements: idx.map((i) => g.files[i]), feePreview: g.feePreview });
    if (!r.ok) continue; runs++;
    const keys = r.findings.map((f) => ({ f, k: findingKey(f).key }));
    if (new Set(keys.map((x) => x.k)).size !== keys.length) collisions++;
    per[w] = keys;
  }
  for (const rule of ['D1', 'D4', 'D5', 'D8']) {
    for (const sku of ['SYN-SKU-001', 'SYN-SKU-002', 'SYN-SKU-003', 'SYN-SKU-004', '']) {
      const hit = (w) => (per[w] ?? []).filter((x) => x.f.rule === rule && (rule === 'D8' ? true : x.f.sku === sku));
      const ws = Object.keys(per).filter((w) => hit(w).length === 1);
      if (!ws.length) continue;
      if (rule === 'D8' && sku) continue; if (rule !== 'D8' && !sku) continue;
      for (const w of Object.keys(per)) bump(rule, hit(w).length ? 'present' : 'absent');
      for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
        const a = hit(ws[i])[0], b = hit(ws[j])[0]; bump(rule, 'pairs');
        if (a.k === b.k) bump(rule, 'keyStable'); if (a.f.id === b.f.id) bump(rule, 'idStable');
      }
    }
  }
  // different faults, different keys across SKUs
  const all = Object.values(per).flat(); const bySku = new Map();
  for (const x of all) { if (!['D1', 'D5'].includes(x.f.rule)) continue; const s = bySku.get(x.k) ?? new Set(); s.add(x.f.sku); bySku.set(x.k, s); }
  for (const s of bySku.values()) if (s.size > 1) falseJoin++;
}
console.log(JSON.stringify({ seeds: SEEDS, runs, withinRunCollisions: collisions, falseJoinAcrossSkus: falseJoin, byRule: stats }, null, 1));
