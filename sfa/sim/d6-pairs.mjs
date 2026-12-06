// Confirms the D6 false positive plus not found pairs from the corpus run: same SKU and day, amount difference against the ledger. node sim/d6-pairs.mjs (needs sim/out/viol-*.ndjson). Synthetic.
import { readFileSync, readdirSync } from 'node:fs';
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { sellerCase } from '../sim/fleet.mjs';
const rows = readdirSync('sim/out').filter((f) => f.startsWith('viol')).flatMap((f) => readFileSync('sim/out/' + f, 'utf8').split('\n').filter(Boolean).map(JSON.parse)).filter((x) => /D6/.test(x.info));
const miss = new Map(), fp = new Map(); for (const x of rows) { const m = x.info.match(/(SYN-SKU-\d+):(\d{4}-\d\d-\d\d)/); const k = x.id + '|' + m[1] + '|' + m[2]; (x.kind === 'missed' ? miss : fp).set(k, x); }
const pairs = [...miss.keys()].filter((k) => fp.has(k)); console.log('missed', miss.size, 'fp', fp.size, 'pairs', pairs.length);
let ok = 0, big = []; const diffs = [];
for (const k of pairs) { const [id, sku, day] = k.split('|'); const c = sellerCase(+id); const g = generate(c.config); const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, surcharge: { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-01-01', source: 'synthetic input' } });
  const f = r.findings.find((q) => q.rule === 'D6' && q.sku === sku && q.firstDay === day); const l = g.ledger.find((q) => q.kind === 'surcharge' && q.sku === sku && q.firstDay === day);
  if (!f || !l) { big.push(k + ' nofind'); continue; } if (!globalThis.sh) { globalThis.sh = 1; console.log(Object.keys(f).join(','), f.money, f.extraMoney, f.netAmount, l.cents); } const pm = f.money ?? f.extraMoney ?? f.netAmount; const d = Math.abs(Math.abs(pm) - Math.abs(l.cents / 100)); diffs.push(d); if (d <= 0.05 + 1e-9) ok++; else big.push(`${k} ${pm} vs ${l.cents/100}`); }
console.log('within 5 cents', ok, 'of', pairs.length, 'max diff', Math.max(...diffs).toFixed(3), big.slice(0, 5));
