// Runs one arm over a set. The arm sees INPUT FILES ONLY (the set's inputs/ directory); this runner never opens truth/.
// node bench/run.mjs --set bench/out/shared --arm product --out bench/out/results/product.json [--limit N]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execSync } from 'node:child_process';
import { toEur } from './lib/common.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SET = arg('set', 'bench/out/shared'); const ARM = arg('arm', 'product'); const OUT = arg('out', `bench/out/results/${ARM}.json`); const LIMIT = Number(arg('limit', 0));
const ARMS = { product: ['./arms/product.mjs', {}], excel: ['./arms/excel.mjs', {}], 'excel-diligent': ['./arms/excel.mjs', { diligent: true }], checker: ['./arms/checker.mjs', {}] };
if (!ARMS[ARM]) { console.error('unknown arm ' + ARM); process.exit(2); }
const sh = (c) => execSync(c, { encoding: 'utf8', cwd: new URL('../..', import.meta.url).pathname }).trim();
const PRODUCT = arg('product-commit', '36e7c5b');
const pin = { productCommit: PRODUCT, productTreeMatches: (() => { try { return sh(`git rev-parse ${PRODUCT}:sfa/src`) === sh('git rev-parse HEAD:sfa/src'); } catch { return null; } })(), benchHead: sh('git rev-parse HEAD'), srcTree: sh('git rev-parse HEAD:sfa/src'), srcDirty: sh('git status --porcelain sfa/src').length > 0 };
const { analyze, meta } = await import(ARMS[ARM][0]); const opts = ARMS[ARM][1];
const manifest = JSON.parse(readFileSync(join(SET, 'inputs', 'manifest.json'), 'utf8'));
const read = (p) => readFileSync(join(SET, 'inputs', p), 'utf8');
const strip = (r, cur) => ({ findings: r.findings.map((f) => ({ ...f, currency: f.currency ?? cur })), warnings: r.warnings, integrityFlag: !!r.integrityFlag, notes: r.notes });
const res = { arm: ARM, title: meta.title, set: manifest.setId, pin, T1: [], T3: [], ms: {} };
const clients = LIMIT ? manifest.clients.slice(0, LIMIT) : manifest.clients;
let t0 = Date.now();
for (const c of clients) for (const m of c.markets) {
  const texts = m.files.map(read); const prev = read(m.feePreview);
  for (let p = 0; p < texts.length; p++) { const r = await analyze({ files: [texts[p]], feePreview: prev }, opts); res.T1.push({ client: c.id, market: m.market, period: p, currency: m.currency, ...strip(r, m.currency) }); }
}
res.ms.T1 = Date.now() - t0; t0 = Date.now();
for (const c of clients) for (const m of c.markets) {
  const r = await analyze({ files: m.files.map(read), feePreview: read(m.feePreview) }, opts);
  res.T3.push({ client: c.id, market: m.market, period: null, currency: m.currency, ...strip(r, m.currency) });
}
res.ms.T3 = Date.now() - t0;
// T4: value per client = EUR-equivalent sum of money the arm attaches to hard findings (asserted or review). Estimates and listings carry no value.
const vals = {};
for (const u of res.T3) { vals[u.client] ??= 0; for (const f of u.findings) if ((f.state === 'asserted' || f.state === 'review') && f.money > 0) vals[u.client] += toEur(f.money, u.currency); }
res.T4 = { values: vals };
mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, JSON.stringify(res));
console.log(JSON.stringify({ arm: ARM, pin, units: { T1: res.T1.length, T3: res.T3.length }, ms: res.ms }));
