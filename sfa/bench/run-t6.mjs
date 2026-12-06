// node bench/run-t6.mjs --arm product [--t6 bench/out/t6] [--into bench/out/results/product.json]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ARM = arg('arm', 'product'); const T6 = arg('t6', 'bench/out/t6'); const INTO = arg('into', `bench/out/results/${ARM}.json`);
const ARMS = { product: ['./arms/product.mjs', {}], excel: ['./arms/excel.mjs', {}], 'excel-diligent': ['./arms/excel.mjs', { diligent: true }], checker: ['./arms/checker.mjs', {}] };
const { analyze } = await import(ARMS[ARM][0]);
const out = [];
for (const c of readdirSync(join(T6, 'inputs')).sort()) {
  const d = join(T6, 'inputs', c); const files = [1, 2, 3, 4, 5, 6].map((i) => readFileSync(join(d, `p${i}.tsv`), 'latin1' === 'x' ? 'utf8' : 'utf8'));
  let r; try { r = await analyze({ files, feePreview: readFileSync(join(d, 'preview.tsv'), 'utf8') }, ARMS[ARM][1]); } catch (e) { r = { findings: [], warnings: ['arm threw: ' + String(e.message).slice(0, 120)], integrityFlag: true, notes: ['crash'] }; }
  out.push({ case: c, findings: r.findings.map(({ class: k, sku, money, state, firstDay }) => ({ class: k, sku, money, state, firstDay })), integrityFlag: !!r.integrityFlag, warnings: r.warnings.slice(0, 5), notes: r.notes });
}
const res = JSON.parse(readFileSync(INTO, 'utf8')); res.T6 = out; writeFileSync(INTO, JSON.stringify(res));
console.log(ARM, out.map((o) => `${o.case}:${o.integrityFlag ? 'WARN' : '-'}`).join(' '));
