// Repeatable benchmark table. Usage: node tools/bench/bench.mjs [--mode sync|async] [--max 1000000] [--profiles a,b]
import { spawnSync } from 'node:child_process';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const mode = arg('mode', 'sync'), max = Number(arg('max', 1e6)), profiles = arg('profiles', 'mixed,oneSku,oneSeries,manyMkts,wideCols,longSkus,manySkus').split(',');
const sizes = [1e3, 1e4, 5e4, 1e5, 5e5, 1e6].filter((n) => n <= max);
const rowsOut = [];
for (const p of profiles) for (const n of sizes) {
  const wide = p === 'wideCols' && n > 1e5; if (wide) continue; // 1M x 400 columns is ~2 GB of text: outside any declared limit
  const r = spawnSync(process.execPath, ['--max-old-space-size=4096', new URL('./bench-case.mjs', import.meta.url).pathname, String(n), p, mode], { encoding: 'utf8', timeout: 600000 });
  const line = r.stdout.trim().split('\n').pop();
  try { rowsOut.push(JSON.parse(line)); } catch { rowsOut.push({ rows: n, profile: p, mode, error: (r.stderr || 'timeout/crash').split('\n').filter(Boolean).slice(-2).join(' | ').slice(0, 120) }); }
  console.error(JSON.stringify(rowsOut.at(-1)));
}
const cols = ['profile', 'rows', 'mb', 'parseMs', 'auditMs', 'maxLagMs', 'peakRssMb', 'findings', 'error'];
console.log('| ' + cols.join(' | ') + ' |\n|' + cols.map(() => '---').join('|') + '|');
for (const r of rowsOut) console.log('| ' + cols.map((c) => r[c] ?? '').join(' | ') + ' |');
