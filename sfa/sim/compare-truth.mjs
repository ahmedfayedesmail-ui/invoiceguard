// Product against the full generator truth on the exported sample: node sim/compare-truth.mjs FILESDIR TRUTHDIR
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { runAudit } from '../src/engine.js';
import { claimStateOf } from '../src/report/state.js';
const [dir, truthDir] = process.argv.slice(2); const T = {}; const rows = []; const add = (k, f) => { T[k] ??= { n: 0, found: 0, held: 0, claimable: 0, missed: 0 }; T[k][f]++; };
const ruleOf = { fee_step: ['D1', 'D4'], referral_step: ['D5'], surcharge: ['D6'], dim_inflate: ['D3'], other_lump: ['D7', 'D8'], dup_line: ['D8'] };
for (const c of readdirSync(dir).filter((x) => x.startsWith('case-')).sort()) {
  const p = `${dir}/${c}`; const fs = readdirSync(p).filter((f) => /^settlement-\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11))).map((f) => readFileSync(`${p}/${f}`, 'utf8'));
  const inp = JSON.parse(readFileSync(`${p}/inputs.json`, 'utf8')); const prev = existsSync(`${p}/fee-preview.txt`) ? readFileSync(`${p}/fee-preview.txt`, 'utf8') : undefined;
  const r = runAudit({ settlements: fs, feePreview: prev, declared: inp.declared, surcharge: inp.surcharge ?? undefined });
  const truth = JSON.parse(readFileSync(`${truthDir}/${c}.json`, 'utf8'));
  for (const l of truth.ledger) {
    let kind = l.kind; if (kind === 'fee_step') kind = l.pct < 5 ? 'fee_step_under5pct' : 'fee_step_5pct_plus'; add(kind, 'n');
    const rules = ruleOf[l.kind] ?? []; const hit = r.findings.find((f) => rules.includes(f.rule) && (l.kind === 'other_lump' ? f.netAmount != null && Math.abs(-f.netAmount - l.money) < 0.03 : l.kind === 'global' ? false : f.sku === l.sku && (l.kind === 'dim_inflate' || f.firstDay === l.firstDay)));
    if (!hit) { add(kind, 'missed'); rows.push({ c, kind, id: l.id, ratePts: l.ratePts, factor: l.factor, rowCount: l.rowCount, ov: truth.overlay ?? truth.overlays }); continue; }
    add(kind, 'found'); if (hit.claimable) add(kind, 'claimable'); else add(kind, 'held');
  }
}
console.log(JSON.stringify({ T, missedSample: rows.filter(x=>x.kind==='referral_step'||x.kind==='dim_inflate'), missedByKind: rows.reduce((a, x) => (a[x.kind] = (a[x.kind] || 0) + 1, a), {}) }));
