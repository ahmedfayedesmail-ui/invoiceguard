// node bench/score/cli.mjs --set bench/out/shared --truth bench/out/shared/truth/truth.json --results bench/out/results/product.json [...more] [--out file.json]
// Reads: truth, arm result files, and the set's input files (only to check that cited rows exist). Never imports an arm or src/.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTsv } from '../lib/common.mjs';
import { scoreT1, scoreT2, scoreT3, scoreT4, scoreT6, scoreT7, scoreT8 } from './score.mjs';

const args = process.argv.slice(2); const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const SET = arg('set', 'bench/out/shared'); const truth = JSON.parse(readFileSync(arg('truth', join(SET, 'truth/truth.json')), 'utf8'));
const files = []; for (let i = 0; i < args.length; i++) if (args[i] === '--results') files.push(args[i + 1]);
const manifest = JSON.parse(readFileSync(join(SET, 'inputs/manifest.json'), 'utf8')); const cache = new Map();
function rowInfo(cid, market, period, line) {
  const m = manifest.clients.find((c) => c.id === cid)?.markets.find((x) => x.market === market); const f = m?.files[period]; if (!f) return null;
  if (!cache.has(f)) { const t = readTsv(readFileSync(join(SET, 'inputs', f), 'utf8')); cache.set(f, new Map(t.rows.map((r) => [r.line, r]))); }
  return cache.get(f).get(line) ?? null;
}
const all = {};
for (const rf of files) {
  const r = JSON.parse(readFileSync(rf, 'utf8'));
  const t4 = scoreT4(truth, r.T4.values, 10); const t4nl = scoreT4(truth, r.T4.values, 10, { excludeClasses: ['unexplained_charge'] });
  const t8units = [...r.T1, ...r.T3];
  all[r.arm] = { arm: r.arm, title: r.title, set: r.set, pin: r.pin, ms: r.ms, T1: scoreT1(truth, r.T1), T2: (({ perIssue, ...x }) => x)(scoreT2(truth, r.T3, rowInfo)), T3: scoreT3(truth, r.T3), T4: t4, T4_noLumpTruth: t4nl, T8_T1files: scoreT8(truth, r.T1), T8_T3: scoreT8(truth, r.T3), T8_any: scoreT8(truth, t8units) };
  const t6p = arg('t6', 'bench/out/t6/truth/t6.json'); if (r.T6) all[r.arm].T6 = (({ rows, ...x }) => ({ ...x, rows }))(scoreT6(JSON.parse(readFileSync(t6p, 'utf8')), r.T6)); if (r.T5) all[r.arm].T5 = r.T5; if (r.T7) all[r.arm].T7 = scoreT7(truth, r.T7);
}
const out = arg('out'); if (out) writeFileSync(out, JSON.stringify(all, null, 1));
const pc = (a, b) => (b ? Math.round(a / b * 1000) / 10 + '%' : 'n/a');
const rows = [['arm', 'T1 surfaced', 'T1 money ok', 'T1 hardFP', 'T3 detected', 'T3 onset', 'T3 hardFP', 'T4 top10 overlap', 'T4 money', 'T8 clean accused', 'T8 decoy accused', 'T6 warned', 'T6 silent bad', 'T6 false alarm', 'T7 complete rows', 'T7 limit stmt', 'T7 danger cells']];
for (const a of Object.values(all)) rows.push([a.arm, `${a.T1.tp}/${a.T1.expected} (${pc(a.T1.tp, a.T1.expected)})`, `${a.T1.moneyCorrect}`, a.T1.hardFp, `${a.T3.detected}/${a.T3.expected} (${pc(a.T3.detected, a.T3.expected)})`, `${a.T3.onsetExact}`, a.T3.hardFp, `${a.T4.overlap}/10`, a.T4.moneyCapturedPct + '%', `${a.T8_any.cleanAccused}/${a.T8_any.cleanClients}`, `${a.T8_any.decoyAccused}/${a.T8_any.decoyClients}`, a.T6 ? `${a.T6.warned}/${a.T6.harmful}` : 'NOT RUN', a.T6 ? a.T6.silentBad : '', a.T6 ? `${a.T6.falseAlarm}/${a.T6.benign}` : '', a.T7 ? `${a.T7.complete}/${a.T7.rows}` : 'NOT RUN', a.T7 ? `${a.T7.withLimit}/${a.T7.rows}` : '', a.T7 ? a.T7.danger : '']);
console.log(rows.map((r) => r.join(' | ')).join('\n'));
