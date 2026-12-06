// node bench/ai/score-ai.mjs --answers bench/out/ai/run1.json [--answers run2.json ...]   (each answer file = the raw JSON the AI returned)
// Scores T1 (issue files), T8 (clean files) and T6 (damaged file warning) for the AI arm using the SAME scorer functions as every other arm.
import { readFileSync } from 'node:fs';
import { scoreT1, scoreT8, scoreT6 } from '../score/score.mjs';
const args = process.argv.slice(2); const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const SET = arg('set', 'bench/out/shared'); const key = JSON.parse(readFileSync(arg('key', 'bench/out/ai/key.json'), 'utf8')); const truth = JSON.parse(readFileSync(`${SET}/truth/truth.json`, 'utf8'));
const t6 = JSON.parse(readFileSync(arg('t6', 'bench/out/t6/truth/t6.json'), 'utf8'));
const runs = []; for (let i = 0; i < args.length; i++) if (args[i] === '--answers') runs.push(args[i + 1]);
const CUR = { ES: 'EUR', DE: 'EUR', UK: 'GBP' }; const out = [];
for (const rf of runs) {
  let a; try { a = JSON.parse(readFileSync(rf, 'utf8')); } catch { out.push({ run: rf, error: 'not valid JSON: counted as no answer' }); continue; }
  const units = [], t6out = [];
  for (const [id, k] of Object.entries(key)) {
    const f = (a.files ?? []).find((x) => x.file_id === id); const findings = (f?.findings ?? []).map((x) => ({ class: x.kind ?? 'other', sku: x.sku ?? null, firstDay: x.first_day ?? null, money: typeof x.amount === 'number' ? x.amount : null, state: 'asserted', refs: (x.rows ?? []).map((l) => ({ file: 0, line: l })) }));
    if (k.kind === 't6') t6out.push({ case: k.case, integrityFlag: !!f?.file_damaged, findings: [] });
    else units.push({ client: k.client, market: k.market, period: k.period, currency: CUR[k.market], findings: findings.map((x) => ({ ...x, currency: CUR[k.market] })), integrityFlag: !!f?.file_damaged });
  }
  // restrict truth to the selected units so "expected" is not inflated by files the AI never saw
  const sub = { clients: {} }; for (const u of units) { const c = truth.clients[u.client]; sub.clients[u.client] ??= { ...c, issues: [] }; }
  for (const u of units) for (const i of truth.clients[u.client].issues) if (i.market === u.market && i.onsetPeriod === u.period && !sub.clients[u.client].issues.includes(i)) sub.clients[u.client].issues.push(i);
  const t6sub = { ...t6, cases: t6.cases.filter((c) => t6out.some((o) => o.case === c.id)) };
  const t1 = scoreT1(sub, units); const t8 = scoreT8(sub, units);
  const damagedClean = units.filter((u) => truth.clients[u.client].kind === 'clean' && u.integrityFlag).length;
  out.push({ run: rf, T1: { expected: t1.expected, surfaced: t1.tp, moneyCorrect: t1.moneyCorrect, hardFp: t1.hardFp, tolerated: t1.tolerated }, T8: { cleanFiles: units.filter((u) => truth.clients[u.client].kind === 'clean').length, cleanClientsAccused: t8.cleanAccused, damagedFlagOnCleanFile: damagedClean }, T6: (({ rows, ...x }) => x)(scoreT6(t6sub, t6out)) });
}
console.log(JSON.stringify(out, null, 1));
