// detection by number of rows (before: b / after: a) from a sweep jsonl. node rows-curve.mjs file b|a
import { readFileSync } from 'node:fs'; const [f, k0] = process.argv.slice(2);
const g = {}; for (const r of readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse)) { const k = Math.min(r[k0], 4); (g[k] ??= { n: 0, h: 0 }); g[k].n++; g[k].h += r.hitAny; }
console.log(Object.keys(g).sort((a, b) => a - b).map((k) => `rows=${k}${k == 4 ? '+' : ''}: ${(g[k].h / g[k].n * 100).toFixed(0)}% (n=${g[k].n})`).join('  '));
