// Synthetic Technical: identify single-file edge misses and note coverage. No detector changes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAudit } from '../../src/index.js';
import { execFileSync } from 'node:child_process';
const set = process.argv[2];
if (!set) throw new Error('Pass the generated heldout2 directory');
const manifest = JSON.parse(readFileSync(join(set, 'inputs/manifest.json')));
const truth = JSON.parse(readFileSync(join(set, 'truth/truth.json')));
const rows = [];
for (const c of manifest.clients) for (const m of c.markets) {
  const files = m.files.map((f) => readFileSync(join(set, 'inputs', f), 'utf8'));
  const preview = readFileSync(join(set, 'inputs', m.feePreview), 'utf8');
  const all = runAudit({ settlements: files, feePreview: preview });
  for (const issue of truth.clients[c.id].issues.filter((x) => x.market === m.market && ['unit_fee_step', 'referral_rate'].includes(x.class))) {
    const offset = Math.round((Date.parse(issue.firstDay) - Date.parse('2026-01-05')) / 86400000) % 14;
    if (offset < 11) continue;
    const r = runAudit({ settlements: [files[issue.onsetPeriod]], feePreview: preview });
    const rules = issue.class === 'referral_rate' ? ['D5'] : ['D1', 'D2', 'D4'];
    const hit = (v) => v.findings.filter((f) => f.sku === issue.sku && rules.includes(f.rule)).map((f) => ({ rule: f.rule, firstDay: f.firstDay, money: f.money, state: f.claimState }));
    rows.push({ id: issue.id, sku: issue.sku, class: issue.class, offset, firstDay: issue.firstDay, onsetPeriod: issue.onsetPeriod, T1: hit(r), T3: hit(all), notes: r.unchecked.filter((u) => u.sku === issue.sku && rules.includes(u.rule)) });
  }
}
console.log(JSON.stringify({ commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), validation: 'Synthetic Technical', cases: rows }, null, 2));
