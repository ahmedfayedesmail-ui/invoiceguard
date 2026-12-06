// node --max-old-space-size=1600 bench/run-t5.mjs --arm product --dir bench/out/t5 [--label single]  -> prints one JSON line
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ARM = arg('arm', 'product'); const DIR = arg('dir', 'bench/out/t5');
const ARMS = { product: './arms/product.mjs', 'product-stream': './arms/product-stream.mjs', excel: './arms/excel.mjs', checker: './arms/checker.mjs' };
const truth = JSON.parse(readFileSync(join(DIR, 'truth.json'), 'utf8'));
const t0 = Date.now(); let res;
try {
  const { analyze } = await import(ARMS[ARM]);
  const names = readdirSync(DIR).filter((f) => f.endsWith('.tsv')).sort();
  // product-stream gets re-readable byte sources (Buffer is a Uint8Array) so no giant string is materialized; other arms get strings.
  const files = ARM === 'product-stream' ? names.map((f) => ({ name: f, source: readFileSync(join(DIR, f)) })) : names.map((f) => readFileSync(join(DIR, f), 'utf8'));
  const r = await analyze({ files, feePreview: null }); const f = r.findings.find((x) => x.class === 'unit_fee_step' && x.sku === truth.issue.sku);
  res = { ok: true, found: !!f, state: f?.state ?? null, money: f?.money ?? null, truthMoney: truth.issue.money, moneyCorrect: !!f && f.money != null && Math.abs(f.money - truth.issue.money) <= Math.max(0.5, truth.issue.money * 0.02), hardFp: r.findings.filter((x) => (x.state === 'asserted' || x.state === 'review') && x.sku !== truth.issue.sku).length, warned: !!r.integrityFlag, warnings: r.warnings.slice(0, 3), notes: r.notes };
} catch (e) { res = { ok: false, error: String(e.message).slice(0, 200) }; }
console.log(JSON.stringify({ arm: ARM, dir: DIR, rows: truth.rows, chunks: truth.chunks, ms: Date.now() - t0, maxRssMB: Math.round(process.resourceUsage().maxRSS / 1024), ...res }));
