// Compares the product with the independent oracle, per case, on fee steps. Usage: node sim/compare-oracle.mjs FILESDIR ORACLE_ANSWERS.json ORACLE_STEPS.tsv TRUTHDIR > out.json
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { runAudit } from '../src/engine.js';
import { claimStateOf } from '../src/report/state.js';
const [dir, ansF, stepsF, truthDir] = process.argv.slice(2);
const steps = readFileSync(stepsF, 'utf8').trim().split('\n').slice(1).map((l) => { const [c, sku, store, day, minor, cur, state, reason] = l.split('\t'); return { c, sku, store, day, minor: Number(minor), cur, state, reason }; });
const out = { cases: 0, rows: [], tally: {} }; const bump = (k) => { out.tally[k] = (out.tally[k] || 0) + 1; };
for (const c of readdirSync(dir).filter((x) => x.startsWith('case-')).sort()) {
  const p = `${dir}/${c}`; const fs = readdirSync(p).filter((f) => /^settlement-\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11))).map((f) => readFileSync(`${p}/${f}`, 'utf8'));
  const inp = JSON.parse(readFileSync(`${p}/inputs.json`, 'utf8')); const prev = existsSync(`${p}/fee-preview.txt`) ? readFileSync(`${p}/fee-preview.txt`, 'utf8') : undefined;
  const r = runAudit({ settlements: fs, feePreview: prev, declared: inp.declared, surcharge: inp.surcharge ?? undefined });
  const P = new Map(); for (const f of r.findings.filter((x) => x.rule === 'D1' || x.rule === 'D4')) { const k = `${f.sku}|${f.firstDay}`; const cur = P.get(k) ?? { sku: f.sku, day: f.firstDay, money: null, state: null, rules: [] }; cur.rules.push(f.rule); const m = f.money ?? f.extraMoney; if (m != null) cur.money = m; const st = claimStateOf(f); if (f.claimable || cur.state == null) cur.state = f.claimable ? 'claimable' : st; P.set(k, cur); }
  const O = steps.filter((s) => s.c === c); const used = new Set(); out.cases++;
  const truth = JSON.parse(readFileSync(`${truthDir}/${c}.json`, 'utf8')); const T = new Set(truth.ledger.filter((l) => l.kind === 'fee_step').map((l) => `${l.sku}|${l.firstDay}`));
  for (const o of O) {
    const k = `${o.sku}|${o.day}`; const pf = P.get(k); used.add(k); const inTruth = T.has(k); let cls;
    if (!pf) cls = 'oracle_only'; else { const oc = o.state === 'claimable', pc = pf.state === 'claimable'; if (oc !== pc) cls = oc ? 'state: oracle claimable, product not' : 'state: product claimable, oracle not'; else if (oc && Math.abs((pf.money ?? 0) * 100 - o.minor) > 1.01) cls = 'amount'; else cls = 'agree'; }
    bump(cls); if (cls !== 'agree') out.rows.push({ c, sku: o.sku, day: o.day, store: o.store, cls, oracle: [o.state, o.reason, o.minor], product: pf ?? null, inTruth, overlay: truth.overlay });
  }
  for (const [k, pf] of P) if (!used.has(k)) { const inTruth = T.has(k); bump('product_only'); out.rows.push({ c, sku: pf.sku, day: pf.day, cls: 'product_only', product: pf, inTruth, overlay: truth.overlay }); }
}
console.log(JSON.stringify(out));
