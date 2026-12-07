// Expanded mutation testing: extra mutations aimed at the guarantees the property, fuzz and scenario layers claim.
// Each mutation breaks one thing in a temporary copy of sfa/. The layered suite (property, fuzz, scenarios, and the fast legacy tests) must fail for each.
// Exit 1 if any mutation survives, if an anchor is not found exactly once (the mutation was NOT executed), or if a mutation run times out without a result.
// Usage: node test/harness/mutations-ext.mjs [--list] [--from N --to M] [--runs 25]
//   --manifest FILE and --tests LIST are for the enforcement self-test only (it plants its own anchors and a one-file test list). A normal run uses M and the whole layered suite.
// ANCHORS ARE KEPT AGAINST THE INTEGRATED TREE, NOT AGAINST ONE BRANCH: src/engine.js was split into src/engine/ (rules/, derive/, shared.js), the claim gate moved to src/gate/apply.js and settlement parsing lives in src/ingest/settlement.js. A mutation keeps its id when it is re-anchored; the id is what the mutation table and the report refer to.
// ENF-4 (harness/enforcement.test.js) checks that every anchor below still occurs exactly once, so code moving under a mutation is reported in milliseconds instead of after a four-minute run.
import { cpSync, readFileSync, writeFileSync, rmSync, mkdtempSync, readdirSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };

// [name, file, from, to]  from must occur exactly once in file.
export let M = [
  ["X01 totals add non-claimable findings", "src/gate/apply.js", "const field = BUCKET[f.claimState]; const fg = figureFor(f, f.claimState);", "const field = 'claim'; const fg = figureFor(f, f.claimState);"],
  ["X02 totals mix currencies into one key", "src/gate/apply.js", "bump(fg.currency, field, fg.minor)", "bump('EUR', field, fg.minor)"],
  ["X03 D3 dimension finding becomes claimable", "src/engine/rules/d3-dimensions.js", "proposal: 'review', linkedFees:", "proposal: 'claim', linkedFees:"],
  ["X04 D7 listing becomes claimable", "src/engine/rules/d7-unclassified.js", "proposal: 'listing' }))", "proposal: 'claim' }))"],
  ["X05 D8 listing becomes claimable", "src/engine/rules/d8-duplicates.js", "proposal: 'listing' });", "proposal: 'claim' });"],
  ["X06 D2 schedule change becomes claimable", "src/engine/rules/d2-global-change.js", "confidence: 'pattern', proposal: 'listing',", "confidence: 'pattern', proposal: 'claim',"],
  ["X07 row refs shifted by one line", "src/engine/shared.js", "rows.map((r) => ({ file: r.file ?? file, line: r.line }))", "rows.map((r) => ({ file: r.file ?? file, line: r.line + 1 }))"],
  ["X08 refund-type rows counted as fee charges", "src/engine/derive/fee-lines.js", "const charge = (x) => x.amount < 0 && !/refund|reversal/i.test(x.type);", "const charge = (x) => x.amount < 0;"],
  ["X09 D1 money ignores quantity", "src/engine/rules/d1-unit-fee-step.js", "const grossMoney = rows.reduce((a, x) => a + x.q * (x.unit - s.prev.level), 0);", "const grossMoney = rows.reduce((a, x) => a + (x.unit - s.prev.level), 0);"],
  ["X10 step threshold lowered to 1%", "src/engine/shared.js", "stepPct: 4,", "stepPct: 1,"], // re-anchored 2026-12-02: 0628fc02 moved the default 5->4
  ["X11 minimum run of 3 lowered to 1 (spikes become steps)", "src/engine/shared.js", "minRun: 3,", "minRun: 1,"],
  ["X12 minimum base of 3 lowered to 1", "src/engine/shared.js", "minBase: 3,", "minBase: 1,"],
  ["X13 low-baseline guard ratio set to 0", "src/engine/shared.js", "baselineMinRatioPct: 10,", "baselineMinRatioPct: 0,"],
  ["X14 global step needs only 1 SKU", "src/engine/shared.js", "globalMinSkus: 3,", "globalMinSkus: 1,"],
  ["X16 report line numbers skip the header line", "src/ingest/settlement.js", "line: rec.line, settlementId", "line: rec.line + 1, settlementId"],
  ["X17 money rounded down to whole units", "src/engine/shared.js", "Math.round(Math.abs(x) * 100 + 1e-6) / 100", "Math.round(Math.abs(x) + 1e-6)"], // re-anchored 2026-12-02: r2 became sign-safe with the half-cent nudge
  ["X18 an unverified file stops being held (the unverified marker is dropped)", "src/gate/apply.js", "f.unverified = true; f.splitHeld = split; f.claimable = false;", "f.splitHeld = split; f.claimable = false;"],
  ["X19 unreliable files lose the unreliable flag", "src/gate/apply.js", "f.unreliable = true; f.claimable = false;", "f.claimable = false;"],
  ["X20 reliable ignores unverified AND bad files", "src/engine/index.js", "reliable: badFiles.length === 0 && unverifiedFiles.length === 0", "reliable: true"],
  ["X21 completeness always reported as checked", "src/engine/index.js", "completenessChecked: unverifiedFiles.length === 0", "completenessChecked: true"],
  ["X22 evidence case text drops the independent-tool wording", "src/report/evidence.js", "Generated by an independent tool; the marketplace has not confirmed it.", "Generated from my uploaded file."],
  ["X23 evidence CSV rows carry the wrong line", "src/report/evidence.js", "rows.push(csvRow([r.source, name, r.line, ...cells, r.role ?? ROLE.CITED]))", "rows.push(csvRow([r.source, name, r.line + 1, ...cells, r.role ?? ROLE.CITED]))"],
  ["X24 control and bidi characters kept in exports", "src/report/text.js", "const clean = (s, max = 200) => String(s ?? '').replace(CTRL, '')", "const clean = (s, max = 200) => String(s ?? '')"],
  ["X25 duplicate upload guard never fires", "src/engine/index.js", "if (identical.length) { const t =", "if (false) { const t ="],
  ["X26 a failed parse of one file is silently ignored in health", "src/engine/derive/load.js", "if (!r.ok) { health.rejected.push({ file: fi, error: r.error, message: ingestText(r.message) });", "if (!r.ok) {"],
  ["X31 a day count reaches the seller in the next step (replaces X15)", "src/report/next-step.js", "on ${d.date}.${tail} ${d.basis ?? ''}`", "on ${d.date} (31 days left).${tail} ${d.basis ?? ''}`"],
  ["X27 D4 preview tolerance of 10 cents raised to 5 euros", "src/engine/shared.js", "previewTolAbs: 0.10,", "previewTolAbs: 5,"],
  ["X28 unreadable amounts counted as 0 instead of skipped", "src/ingest/settlement.js", "stats.badAmount++", "stats.badAmount += 0"],
  ["X29 CSV formula guard lets \"+\" through", "src/report/text.js", "if (/^[\\s]*[=+\\-@]/.test(s)) s = \"'\" + s;", "if (/^[\\s]*[=\\-@]/.test(s)) s = \"'\" + s;"],
  ["X30 surcharge tolerance of 1.1 cents raised to 5 euros", "src/engine/shared.js", "surchargeTolAbs: 0.011", "surchargeTolAbs: 5"],
];

if (arg('--manifest')) M = JSON.parse(readFileSync(arg('--manifest'), 'utf8')); // self-test only
const ONLY_TESTS = arg('--tests') ? arg('--tests').split(',').map((s) => s.trim()).filter(Boolean) : null; // self-test only
const testList = (dir) => ONLY_TESTS ? (ONLY_TESTS.filter((f) => { if (!existsSync(dir + '/' + f)) { console.log('NOT RUN  --tests names a file that does not exist: ' + f); process.exit(1); } return true; })) : ['test/g-quality/property/invariants.test.js', 'test/g-quality/property/export.test.js', 'test/g-quality/fuzz/fuzz.test.js', 'test/g-quality/harness/scenarios.test.js', ...readdirSync(dir + '/test').filter((f) => f.endsWith('.test.js') && !['ui.test.js', 'eval.test.js'].includes(f)).map((f) => 'test/' + f)].filter((f) => existsSync(dir + '/' + f));
const mutEnv = (runs) => { const e = { ...process.env, SFA_PROP_RUNS: runs, SFA_FUZZ_RUNS: runs }; delete e.NODE_TEST_CONTEXT; return e; };
// The baseline runs at a fixed sample size, never at --runs. A property test may require a minimum sample (EXP-4 needs more than
// ten checked findings), so a low --runs made the baseline red for a reason that had nothing to do with any mutation, and the
// sweep then refused to run and blamed the tree. Mutations still run at --runs, which is what makes the sweep quick.
const BASE_RUNS = String(Math.max(25, Number(arg('--runs', 25))));
// The copy drops node_modules (it is large), but a test that imports a declared dependency then cannot run in it, and the
// baseline comes back red for a reason that has nothing to do with the mutation. Link the real node_modules into the copy
// instead of copying it, so the dependency resolves and the baseline means what it says.
const copyTree = (dir) => { cpSync(ROOT, dir, { recursive: true, filter: (s) => !/node_modules|\.git|test\/g-quality\/e2e|\/docs\//.test(s) }); if (existsSync(ROOT + '/node_modules')) symlinkSync(ROOT + '/node_modules', dir + '/node_modules', 'dir'); };
function run() {
  if (process.argv.includes('--list')) { M.forEach((m, i) => console.log(i, m[0])); return 0; }
  const lo = Number(arg('--from', 0)), hi = Number(arg('--to', M.length)); const runs = String(arg('--runs', 25));
  let survived = 0, notRun = 0, timedOut = 0, caught = 0; const lines = [];
  { // baseline: the unmutated copy must be green, otherwise every mutation looks "caught"
    const dir = mkdtempSync(tmpdir() + '/sfa-mutx-'); copyTree(dir);
    const b = spawnSync('node', ['--test', '--no-warnings', ...testList(dir)], { cwd: dir, encoding: 'utf8', timeout: 240000, env: mutEnv(BASE_RUNS), maxBuffer: 1 << 28 }); rmSync(dir, { recursive: true, force: true });
    if (b.status !== 0) { console.log(`BASELINE NOT GREEN: the unmutated code fails ${(b.stdout?.match(/^# fail (\d+)/m) || [])[1] ?? '?'} test(s), so no mutation result can be trusted`); console.log('MUTATION_EXT_SUMMARY ' + JSON.stringify({ total: 0, caught: 0, survived: 0, notRun: 0, timedOut: 0, baselineRed: true })); return 1; } }
  for (const [name, file, from, to] of M.slice(lo, hi)) {
    const dir = mkdtempSync(tmpdir() + '/sfa-mutx-'); copyTree(dir);
    const p = dir + '/' + file; const src = readFileSync(p, 'utf8'); const n = src.split(from).length - 1;
    if (n !== 1 || from === to) { lines.push(`NOT RUN  ${name}: anchor found ${n} times`); notRun++; rmSync(dir, { recursive: true, force: true }); continue; }
    writeFileSync(p, src.replace(from, () => to));
    const r = spawnSync('node', ['--test', '--no-warnings', ...testList(dir)], { cwd: dir, encoding: 'utf8', timeout: 240000, env: mutEnv(runs), maxBuffer: 1 << 28 });
    const failed = (r.stdout?.match(/^# fail (\d+)/m) || [])[1]; const total = (r.stdout?.match(/^# tests (\d+)/m) || [])[1];
    if (r.error?.code === 'ETIMEDOUT') { lines.push(`TIMEOUT  ${name}`); timedOut++; }
    else if (!total) { lines.push(`NOT RUN  ${name}: the test run produced no result (${(r.stderr ?? '').slice(0, 120)})`); notRun++; }
    else if (r.status !== 0) { lines.push(`caught   ${name} (${failed} of ${total} failed)`); caught++; }
    else { lines.push(`SURVIVED ${name}`); survived++; }
    rmSync(dir, { recursive: true, force: true });
  }
  lines.forEach((l) => console.log(l));
  console.log('MUTATION_EXT_SUMMARY ' + JSON.stringify({ total: Math.min(hi, M.length) - lo, caught, survived, notRun, timedOut }));
  return survived || notRun || timedOut ? 1 : 0;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(run());
