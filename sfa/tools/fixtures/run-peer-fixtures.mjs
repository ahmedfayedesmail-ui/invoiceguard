// The peer-fixture harness. It reproduces every figure the review package prints from the fixtures alone.
// Usage: node tools/fixtures/run-peer-fixtures.mjs <fixtures-dir> [--engine <package-root>] [--json <out.json>]
//   <fixtures-dir> holds the peer's 00-*.events.csv, 01-*.case_attributes.csv and *.truth-*.json files.
//   --engine defaults to this package, so the harness runs against a working tree or an extracted archive without edits.
// It prints one row per fixture and the tallies it is judged on: found, found at the wrong size, missed, extras, not built.
// A rule the registry calls hidden (concentration) is never scored as a miss, and if one appears the run exits 3.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const argv = process.argv.slice(2);
const DIR = argv[0];
const flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : null; };
if (!DIR || !fs.existsSync(DIR)) { console.error('usage: node tools/fixtures/run-peer-fixtures.mjs <fixtures-dir> [--engine <package-root>] [--json <out.json>]'); process.exit(2); }
const ROOT = path.resolve(flag('engine') || fileURLToPath(new URL('../../', import.meta.url)));
const { analyseLog } = await import(ROOT + '/web/app/model/finding.js');
const { discoverProcess } = await import(ROOT + '/web/app/model/process-graph.js');
const files = fs.readdirSync(DIR).filter((f) => f.includes('.truth-')).sort();
const parseCsv = (txt) => { const [h, ...rows] = txt.trim().split(/\r?\n/); const head = h.split(','); return rows.map((r) => { const c = r.split(','); const o = {}; head.forEach((k, i) => { o[k] = c[i]; }); return o; }); };
const out = [];
for (const tf of files) {
  const truth = JSON.parse(fs.readFileSync(DIR + '/' + tf, 'utf8'));
  const base = tf.replace(/\.truth-.*\.json$/, '');
  const name = base.replace(/^\d+-/, '');
  const evFile = fs.readdirSync(DIR).find((f) => f.includes(name + '.events') && f.endsWith('.csv'));
  const rows = parseCsv(fs.readFileSync(DIR + '/' + evFile, 'utf8'));
  const events = rows.map((r, i) => ({ caseId: r.case_id, activity: r.activity, timestamp: Date.parse(r.timestamp), precision: 'time', actor: r.resource || null, amountCents: r.amount_cents ? Number(r.amount_cents) : 0, currency: r.currency || null, source: { file: 0, line: i + 2 } }));
  const log = { meta: { origin: 'peer', label: name, processId: name, processName: name }, events };
  const amount = new Map();
  for (const e of events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
  const t0 = Date.now();
  let r;
  try { r = analyseLog(log, { environment: 'sample', process: name, amountOf: (c) => amount.get(c) ?? null, currency: 'EUR' }); } catch (e) { out.push({ fixture: base, error: e.message }); continue; }
  const ms = Date.now() - t0;
  const findings = r.findings.map((f) => ({ rule: f.rule, from: f.scope.stageFrom, to: f.scope.stageTo, cases: f.scope.cases, share: f.group ? +(f.group.share * 100).toFixed(1) : null, sep: f.group ? +f.group.separation.toFixed(1) : null, margin: f.confidence.margin ?? null, statement: f.statement }));
  const exp = truth.expected.shouldReport || [];
  const consumed = new Set();
  const rowsOut = exp.map((x) => {
    if (x.finding === 'concentration' || x.finding === 'variant difference') return { kind: x.finding, result: 'not built', detail: x.value || x.variant || '' };
    if (x.finding === 'slow group') {
      const hit = findings.find((f) => (f.rule === 'separation' || f.rule === 'median+separation') && (x.step || '').includes(f.from) && (x.step || '').includes(f.to));
      if (!hit) return { kind: 'slow group', result: 'missed', expectedStep: x.step, expectedCases: x.cases };
      consumed.add(hit.rule + '|' + hit.from + '|' + hit.to);
      const exact = hit.cases === x.cases;
      return { kind: 'slow group', result: exact ? 'found' : 'found at the wrong size', step: hit.from + ' -> ' + hit.to, cases: hit.cases, planted: x.cases, share: hit.share, sep: hit.sep, margin: hit.margin };
    }
    if (x.finding === 'rework') {
      const hit = findings.find((f) => f.rule === 'repeat' && f.to === x.activity);
      if (!hit) return { kind: 'rework', result: 'missed', expectedActivity: x.activity, expectedCases: x.cases };
      consumed.add(hit.rule + '|' + hit.from + '|' + hit.to);
      const exact = hit.cases === x.cases;
      return { kind: 'rework', result: exact ? 'found' : 'found at the wrong size', step: hit.from + ' -> ' + hit.to, cases: hit.cases, planted: x.cases };
    }
    return { kind: x.finding, result: 'unmapped' };
  });
  // Extras by identity: every finding no expected row consumed, whatever its rule and whatever step it shares.
  const extras = findings.filter((f) => !consumed.has(f.rule + '|' + f.from + '|' + f.to));
  const hiddenRan = findings.filter((f) => f.rule === 'concentration');
  if (hiddenRan.length) { console.error('FAIL: a concentration finding appeared while the registry calls that rule hidden, in ' + base); process.exitCode = 3; }
  out.push({ fixture: base, cases: truth.cases, ms, rows: rowsOut, extras, counts: { separation: findings.filter((f) => f.rule.startsWith('separation') || f.rule === 'median+separation').length, median: findings.filter((f) => f.rule === 'median').length, repeat: findings.filter((f) => f.rule === 'repeat').length } });
}
const flat = out.flatMap((f) => (f.rows || []).map((r) => ({ fixture: f.fixture, ...r })));
const tally = (pred) => flat.filter(pred).length;
const totals = {
  fixtures: out.length,
  rows: flat.length,
  found: tally((r) => r.result === 'found'),
  wrongSize: tally((r) => r.result === 'found at the wrong size'),
  missed: tally((r) => r.result === 'missed'),
  notBuilt: tally((r) => r.result === 'not built'),
  unmapped: tally((r) => r.result === 'unmapped'),
  extras: out.reduce((n, f) => n + (f.extras || []).length, 0),
  errors: out.filter((f) => f.error).length,
};
for (const f of out) {
  if (f.error) { console.log(f.fixture.padEnd(44) + ' ERROR ' + f.error); continue; }
  const rows = (f.rows || []).map((r) => r.kind + ':' + r.result).join(', ') || 'nothing expected';
  console.log(f.fixture.padEnd(44) + ' ' + String(f.cases).padStart(6) + ' cases  ' + rows + (f.extras.length ? '  EXTRAS ' + f.extras.length : ''));
}
console.log(JSON.stringify(totals));
const j = flag('json'); if (j) fs.writeFileSync(j, JSON.stringify({ totals, fixtures: out }, null, 1));
process.exitCode = totals.errors ? 2 : 0;
