// R3 differential dump (Synthetic Technical). usage: node diff-dump.mjs <repoSfaRoot> <out.json>
// Runs golden cases, the sim/hard catalogue and a generated trailing-tail sweep through the product code at <repoSfaRoot>.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const root = process.argv[2].replace(/\/$/, ''), out = process.argv[3];
const imp = (p) => import(pathToFileURL(root + '/' + p).href);
const { cases } = await imp('test/integration/golden-cases.js');
const { runAudit } = await imp('src/engine.js');
const { findingsCsv, reportMarkdown, evidencePack } = await imp('src/export.js');
const { generate } = await imp('gen/generate.js');
const { exec } = await imp('sim/hard/exec.mjs');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const rec = {};
function dump(name, report, texts, csv) {
  const ok = report?.ok !== false;
  let md = '', ev = '';
  try { md = ok ? reportMarkdown(report) : ''; } catch { md = 'THREW'; }
  try { ev = ok && texts ? report.findings.map((f) => { const p = evidencePack(report, f, texts); return p.csv + '\u0001' + p.text; }).join('\u0002') : ''; } catch { ev = 'THREW'; }
  rec[name] = { report, csv: csv ?? (ok ? findingsCsv(report) : ''), md, evidence: ev };
}
for (const c of cases()) dump('golden:' + c.name, runAudit(c.input), c.texts);
const cat = JSON.parse(readFileSync(root + '/sim/hard/catalogue.json', 'utf8'));
for (const c of cat.cases) { const o = await exec(c.input); if (o.report) dump('hard:' + c.id, o.report, null, typeof o.csv === 'string' ? o.csv : ''); else rec['hard:' + c.id] = { kind: o.kind, code: o.code }; }
// trailing-tail sweep: fee steps starting in the last 1..4 days of a 14-day period, referral steps likewise
for (let seed = 1; seed <= 60; seed++) for (const kind of ['fee_step', 'referral_step']) { const day = 10 + (seed % 5);
  const f = kind === 'fee_step' ? { kind, sku: 'SYN-SKU-002', day, newFee: 1100 } : { kind, sku: 'SYN-SKU-004', day, rate: 25 };
  const g = generate({ seed, days: 14, periodDays: 14, faults: [f] });
  dump(`tail:${kind}:${seed}`, runAudit({ settlements: g.files, feePreview: g.feePreview }), g.files); }
writeFileSync(out, JSON.stringify(rec));
console.log(Object.keys(rec).length, 'cases');
