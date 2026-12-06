// Aggregate sweep jsonl: detection rate by a key. node bench/fn/agg.mjs file key [keyFn]
import { readFileSync } from 'node:fs';
const [f, key, bucket] = process.argv.slice(2); const rows = readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse);
const B = bucket === 'nb' ? (r) => (r.b >= 8 ? '8+' : String(r.b)) : bucket === 'na' ? (r) => (r.a >= 8 ? '8+' : String(r.a)) : (r) => String(r[key]);
const g = new Map(); for (const r of rows) { const k = (key ? r[key] : '') + '|' + B(r); const o = g.get(k) ?? { n: 0, rule: 0, any: 0, unc: 0 }; o.n++; o.rule += r.hitRule; o.any += r.hitAny; o.unc += r.unchecked && !r.hitAny; g.set(k, o); }
for (const [k, o] of [...g].sort((a, b) => { const x = a[0].split('|'), y = b[0].split('|'); return (x[0] === y[0] ? 0 : isNaN(+x[0]) ? x[0].localeCompare(y[0]) : x[0] - y[0]) || (isNaN(parseFloat(x[1])) ? 0 : parseFloat(x[1]) - parseFloat(y[1])); })) console.log(k.padEnd(14), `n=${o.n}`.padEnd(7), `D-rule ${(o.rule / o.n * 100).toFixed(0)}%`.padEnd(14), `any ${(o.any / o.n * 100).toFixed(0)}%`.padEnd(10), `missed-but-listed-unchecked ${o.unc}`);
