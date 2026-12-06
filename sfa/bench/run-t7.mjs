// node bench/run-t7.mjs --arm product [--set bench/out/shared]: builds each arm's findings table for every unit that has input files (truth is not read:
// units are chosen from the manifest by the scorer side via ALL units; only units with seeded issues are scored).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ARM = arg('arm', 'product'); const SET = arg('set', 'bench/out/shared'); const INTO = arg('into', `bench/out/results/${ARM}.json`);
const ARMS = { product: ['./arms/product.mjs', {}], excel: ['./arms/excel.mjs', {}], 'excel-diligent': ['./arms/excel.mjs', { diligent: true }], checker: ['./arms/checker.mjs', {}] };
const mod = await import(ARMS[ARM][0]); const manifest = JSON.parse(readFileSync(join(SET, 'inputs/manifest.json'), 'utf8'));
const read = (p) => readFileSync(join(SET, 'inputs', p), 'utf8'); const exps = [];
for (const c of manifest.clients) for (const m of c.markets) {
  const unit = { files: m.files.map(read), feePreview: read(m.feePreview) };
  const e = ARM === 'product' ? mod.exportCsv(unit) : await mod.exportCsv(unit, ARMS[ARM][1], m.currency);
  exps.push({ client: c.id, market: m.market, currency: m.currency, csv: e.csv, colmap: e.colmap });
}
const res = JSON.parse(readFileSync(INTO, 'utf8')); res.T7 = exps; writeFileSync(INTO, JSON.stringify(res)); console.log(ARM, exps.length, 'exports');
