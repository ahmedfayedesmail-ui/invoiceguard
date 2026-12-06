// B5 package study. Run: node tools/study/package-study.mjs  (writes docs/ws/b5/PACKAGE-STUDY-RESULTS.md)
// WHAT IT IS: (1) the number of user inputs the few-step path needs, checked by running the real functions with exactly those inputs and nothing else;
// (2) a MODEL of the manual path today (parameters stated, not observed); (3) MACHINE time and sizes of building a package on synthetic files.
// WHAT IT IS NOT: accountant time, a user study, or any real-file result. No sentence below may say minutes saved or percent faster.
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fixture } from '../../test/d-report/d-helpers.js';
import { prepareClientPackage, buildClientPackage } from '../../src/package/build.js';
import { verifyRedrop } from '../../src/package/excerpt.js';
import { readZip } from '../../src/report/index.js';

const AT = '2026-11-29T05:00:00.000Z';
const head = (() => { try { return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { return 'unknown'; } })();
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const ms = async (fn, n = 3) => { const t = []; let last; for (let i = 0; i < n; i++) { const s = performance.now(); last = await fn(); t.push(performance.now() - s); } return { ms: Math.round(med(t)), last }; };

// (1) Few-step path. Each INPUT is one thing the accountant does; the run uses only these.
const INPUTS = ['drop the settlement file(s)', 'type the client reference', 'type the period label', 'press Build package', 'press Download'];
// (2) Manual path today, MODEL. Parameters are assumptions, listed in the output; change them and the count changes.
const MODEL = { perFinding: 4, perCurrencyTotals: 6, fixedSetup: 8, perEvidenceFile: 2, note: 'perFinding: select row, copy, switch window, paste into the client document. perCurrencyTotals: read and retype the totals. fixedSetup: open bundle, unzip, open report.md, open a template, save, name, attach. perEvidenceFile: find and attach one file.' };
const manualSteps = (findings, currencies) => MODEL.fixedSetup + MODEL.perFinding * findings + MODEL.perCurrencyTotals * currencies + MODEL.perEvidenceFile * findings;

const out = [];
const sizes = [{ label: 'small', opts: {} }, { label: 'ordersPerDay=10', opts: { ordersPerDay: 10 } }];
const rows = [];
for (const s of sizes) {
  const fx = fixture(s.opts); const lines = fx.sources.reduce((n, x) => n + x.text.split('\n').length, 0); const bytes = fx.sources.reduce((n, x) => n + x.text.length, 0);
  const prep = await ms(() => prepareClientPackage(fx.report, { sources: fx.sources, generatedAt: AT, clientRef: 'C001', period: '2026-10' }));
  const { full, excerpt, excerptJson } = prep.last;
  const exc = await ms(() => buildClientPackage(fx.report, { generatedAt: AT, clientRef: 'C001', period: '2026-10', grade: 'excerpt', excerpt }));
  const redrop = await ms(async () => { const r = await verifyRedrop(excerpt, fx.sources.map((x) => ({ text: x.text }))); if (!r.ok) throw new Error('redrop failed'); return buildClientPackage(fx.report, { generatedAt: AT, clientRef: 'C001', period: '2026-10', grade: 'full', excerpt, dropped: fx.sources.map((x) => ({ text: x.text })) }); });
  const fcount = fx.report.findings.length; const cur = new Set(fx.report.findings.map((f) => f.currency).filter(Boolean)).size;
  rows.push({ label: s.label, lines, bytes, findings: fcount, currencies: cur, prepMs: prep.ms, excerptBuildMs: exc.ms, redropBuildMs: redrop.ms, excerptBytes: excerptJson.length, zipBytes: full.zip.length, filesInZip: readZip(full.zip).length, manual: manualSteps(fcount, cur) });
}
const steps = INPUTS.length;
out.push('# B5 package study results', '', `Measured on commit ${head} (plus this file, uncommitted at run time). Level: Synthetic Technical only. Synthetic data from gen/generate.js, seed 41. Machine: ${process.platform}, node ${process.version}. Run duration is machine time of generating the package. It is not accountant time. No real file, office or user was involved. Nothing here supports a claim of minutes or percent saved.`, '');
out.push('## 1. Inputs the few-step path needs (per client and period)', '', ...INPUTS.map((x, i) => `${i + 1}. ${x}`), '', `Total: ${steps} user inputs. Checked by running prepareClientPackage with only these inputs (drop = sources, reference, period); the build and the checks that follow need nothing else. The excerpt for the workspace comes from the same call. For N clients the count is ${steps}N (no batching exists).`, '');
out.push('## 2. The manual path today (a model, not observed)', '', `Parameters: ${JSON.stringify({ perFinding: MODEL.perFinding, perCurrencyTotals: MODEL.perCurrencyTotals, fixedSetup: MODEL.fixedSetup, perEvidenceFile: MODEL.perEvidenceFile })}. ${MODEL.note} These are assumptions of this script. A real accountant may need fewer or more.`, '');
out.push('| size | lines | findings | currencies | few-step path inputs | manual model actions |', '|---|---|---|---|---|---|', ...rows.map((r) => `| ${r.label} | ${r.lines} | ${r.findings} | ${r.currencies} | ${steps} | ${r.manual} |`), '', 'The few-step path does not grow with the number of findings. The manual model does by construction, because that is how it was written.', '');
out.push('## 3. Machine time and sizes (median of 3 runs, single process)', '', '| size | file bytes | prepare (excerpt + full package) ms | excerpt-grade package ms | re-drop verify + full package ms | excerpt JSON bytes | package zip bytes | files in zip |', '|---|---|---|---|---|---|---|---|', ...rows.map((r) => `| ${r.label} | ${r.bytes} | ${r.prepMs} | ${r.excerptBuildMs} | ${r.redropBuildMs} | ${r.excerptBytes} | ${r.zipBytes} | ${r.filesInZip} |`), '');
out.push('Excerpt JSON bytes against file bytes is the size model for the workspace (ACCOUNTING-WORKFLOW 2.1): ' + rows.map((r) => `${r.label}: ${(100 * r.excerptBytes / r.bytes).toFixed(1)}% of the source bytes`).join('; ') + '. One synthetic shape only; the real ratio depends on how many rows findings cite.', '');
out.push('## Not measured', '', '- Time for a person. Needs real accountants and real files (Real-world level).', '- Memory, or a 100 MB input (the existing perf harness owns that).', '- Browser behaviour: there is no UI for this yet.');
writeFileSync(new URL('../../docs/ws/b5/PACKAGE-STUDY-RESULTS.md', import.meta.url), out.join('\n') + '\n');
console.log(out.join('\n'));
