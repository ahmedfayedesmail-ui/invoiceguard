// Probe: output amplification. One settlement file with N rows, each with its own SKU and order id (mode "uniq"), run through the audit and the bundle.
// Usage (from sfa/):  node --max-old-space-size=6000 tools/probes/unique-sku-gen.mjs <rows> [uniq|step] [--write file.txt]
//   rows: 60000 is 10.8 MB of input; 300000 is 54.7 MB (just under the 60 MB budget). Prints input bytes, audit ms and heap, then per-file bundle sizes and the biggest report.json keys.
// Synthetic rows from gen/generate.js only. Nothing here says anything about real Amazon files.
import { writeFileSync } from 'node:fs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import * as R from '../../src/report/index.js';

const N = Number(process.argv[2] || 60000); const mode = process.argv[3] === 'step' ? 'step' : 'uniq';
const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
const lines = g.files[0].split('\n'); const H = lines[0].split('\t'); const ix = (c) => H.indexOf(c);
const tmpl = lines.slice(1).filter((l) => l.split('\t')[ix('sku')] && /FBAPerUnit/.test(l));
const out = [lines[0]];
for (let i = 0; i < N; i++) {
  const c = tmpl[i % tmpl.length].split('\t');
  if (mode === 'uniq') { c[ix('sku')] = 'U' + i; c[ix('order-id')] = '111-' + i; }
  else { c[ix('sku')] = 'S' + (i % 20000); c[ix('amount')] = (-(3 + (i % 7))).toFixed(2); }
  out.push(c.join('\t'));
}
const text = out.join('\n'); const wi = process.argv.indexOf('--write'); if (wi > 0) writeFileSync(process.argv[wi + 1], text);
console.log('mode', mode, 'rows', N, 'input bytes', text.length);
let t = Date.now(); const r = runAudit({ settlements: [text], feePreview: g.feePreview, declared: g.declared });
console.log('audit ms', Date.now() - t, 'findings', r.findings?.length, 'unchecked', r.unchecked?.length, 'heapMB', Math.round(process.memoryUsage().heapUsed / 1e6));
t = Date.now(); const b = await R.buildBundle(r, { book: new R.SourceBook([{ source: 'settlement', fileName: 'n0', text }]), generatedAt: '2026-11-29T05:00:00.000Z' });
console.log('bundle ms', Date.now() - t, b.files.map((f) => f.name + ':' + Math.round(f.bytes.length / 1e3) + 'KB').join(' '));
const j = JSON.parse(new TextDecoder().decode(b.files.find((f) => f.name === 'report.json').bytes));
console.log('report.json biggest keys', Object.entries(j).map(([k, v]) => [k, JSON.stringify(v).length]).sort((a, c) => c[1] - a[1]).slice(0, 4));
