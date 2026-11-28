// Mutation check: each mutation breaks one guard in a temporary copy of the code. The test suite (without the browser test) must fail for every one.
// Usage: node tools/mutate.mjs   (prints one line per mutation; exit code 1 if any mutation survives)
import { cpSync, readFileSync, writeFileSync, rmSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const M = [
  ['P2-3 quantifier cap raised to 8', 'src/rulepack.js', ').length > 2) return null;', ').length > 8) return null;'],
  ['P2-1 ambiguous preview SKUs decided by last row again', 'src/engine.js', 'if (q && (q.store !== r.store ||', 'if (false && (q.store !== r.store ||'],
  ['P2-2 pack without marketplacePattern accepted', 'src/rulepack.js', "if (!String(pack.marketplacePattern ?? '').trim()) return", "if (false) return"],
  ['P2-2 unknown marketplace accepted', 'src/rulepack.js', 'if (!named.length) return', 'if (false) return'],
  ['P2-3 nested-quantifier pattern accepted', 'src/rulepack.js', "if (/\\)\\s*(?:[*+]|\\{)/.test(s)) return null;", ''],
  ['P2-4 unverified files still claimable', 'src/engine.js', 'if (unverifiedFiles.length) { const uv', 'if (false) { const uv'],
  ['P2-4 reliable ignores unverified files', 'src/engine.js', 'reliable: badFiles.length === 0 && unverifiedFiles.length === 0', 'reliable: badFiles.length === 0'],
  ['P2-5 surcharge rate 0 accepted', 'src/engine.js', 'Number(sc.ratePct) > 0 && Number(sc.ratePct) <= 50', 'Number(sc.ratePct) >= 0 && Number(sc.ratePct) <= 50'],
  ['P3 absurd years accepted', 'src/parse.js', 'if (y < 2000 || y > 2100) return', 'if (false) return'],
  ['P3 tier order not validated', 'src/rulepack.js', 'for (let i = 1; i < tiers.length; i++) for (let j = 0; j < i; j++)', 'for (let i = 1; i < 1; i++) for (let j = 0; j < i; j++)'],
  ['P3 D9 currency mismatch accepted', 'src/engine.js', 'packV.pack.currency && curs.length && !curs.includes(packV.pack.currency)', 'false'],
  ['P3 D9 non-positive estimate shown', 'src/engine.js', 'if (!(delta > 0)) {', 'if (false) {'],
  ['P1-2 D1 segmenter re-sorts the whole segment per row (quadratic)', 'src/engine.js', 'seg.push(x); rm.add(x.unit); level = rm.median(); i++; continue; }', 'seg.push(x); rm.add(x.unit); level = median(seg.map((r) => r.unit)); i++; continue; }'],
  ['S9 cut-off last line guard off', 'src/parse.js', 'if (end > 1 && lastCells.length < header.length - 1', 'if (false && end > 1 && lastCells.length < header.length - 1'],
  ['S1 reconciliation never reports a mismatch', 'src/parse.js', "else reconcile.push({ settlementId: id, status: 'mismatch', expected", "else reconcile.push({ settlementId: id, status: 'ok', expected"],
  ['S1 reconciliation tolerance huge', 'src/parse.js', 'Math.abs(b.raw - exp) <= 1)', 'Math.abs(b.raw - exp) <= 1e9)'],
  ['S5 duplicate collapse off', 'src/parse.js', 'for (const ix of b.dupIdx) drop.add(ix);', ''],
  ['S1 findings of a bad file stay claimable', 'src/engine.js', 'if ([...fl].some((x) => bad.has(x)))', 'if (false)'],
  ['S2 skipped-row note off', 'src/engine.js', 'if (sk) dq.push(', 'if (false) dq.push('],
  ['S3 baseline guard off', 'src/engine.js', 's.prev.level < p.baselineMinRatioPct / 100 * s.seg.level', 'false'],
  ['S4 refund netting off (D1)', 'src/engine.js', 'x.q * (x.unit - s.prev.level) * (1 - x.refFrac), 0); const refLines', 'x.q * (x.unit - s.prev.level), 0); const refLines'],
  ['S6 rename detection off', 'src/engine.js', 'A.last < B.first &&', 'false &&'],
  ['S8 csv total rows off', 'src/export.js', 'for (const [cur, v] of Object.entries(report.totalsByCurrency ?? {})) lines.push(', 'for (const [cur, v] of []) lines.push('],
  ['S8 markdown total off', 'src/export.js', 'if (report.ok) { const t = Object.entries', 'if (false) { const t = Object.entries'],
  ['CSV formula neutralisation off', 'src/export.js', 'if (/^[=+\\-@]/.test(s) || /^[\\s]*[=+\\-@]/.test(s))', 'if (false)'],
  ['D1 window rule off (spike counts as step)', 'src/engine.js', 'near / win.length >= 0.6', 'near / win.length >= 0'],
  ['D2 global members still reported as SKU findings', 'src/engine.js', 'if (globalMembers.has(s)) continue;', ''],
  ['whole-file duplicate upload guard off', 'src/engine.js', 'if (dupFiles.length) {', 'if (false) {'],
  ['D5 price-band guard off', 'src/engine.js', '> p.priceBandPct', '> 1e9'],
  ['R3 rule pack expiry check off', 'src/rulepack.js', 'if (asOf > pack.expiresOn)', 'if (false)'],
  ['R3 rule pack source requirement off', 'src/rulepack.js', "if (!String(pack.source ?? '').trim())", 'if (false)'],
  ['R3 rule pack marketplace check off', 'src/rulepack.js', 'if (!named.some((m) => re.test(m)))', 'if (false)'],
  ['R3 tier boundary float tolerance off', 'src/rulepack.js', 'const e = 1e-6;', 'const e = 0;'],
  ['R3 D9 reports same-tier items', 'src/engine.js', 'else if (tf.name !== td.name)', 'else if (true)'],
  ['R3 D9 estimate becomes claimable', 'src/engine.js', "confidence: 'depends on your numbers and the rule pack', claimable: false", "confidence: 'depends on your numbers and the rule pack', claimable: true"],
  ['R3 claim window range guard off', 'src/engine.js', 'Number(input.claimWindow.days) <= 3650 &&', ''],
  ['R3 wrong-encoding refusal off', 'src/parse.js', "text.slice(0, 4000).includes('\\u0000')", 'false'],
  ['R3 Fee Preview coverage warning off', 'src/engine.js', 'if (feeSkus.size && miss.length === feeSkus.size)', 'if (false)'],
];
let survived = 0; const [lo, hi] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? M.length)]; // optional range: node tools/mutate.mjs 0 5
for (const [name, file, from, to] of M.slice(lo, hi)) {
  const dir = mkdtempSync(tmpdir() + '/sfa-mut-'); cpSync(ROOT, dir, { recursive: true, filter: (s) => !/node_modules|\.git/.test(s) });
  const p = dir + '/' + file; const src = readFileSync(p, 'utf8'); const n = src.split(from).length - 1;
  if (n !== 1) { console.log(`ERROR  ${name}: pattern found ${n} times`); survived++; rmSync(dir, { recursive: true, force: true }); continue; }
  writeFileSync(p, src.replace(from, () => to));
  const tests = readdirSync(dir + '/test').filter((f) => f.endsWith('.test.js') && f !== 'ui.test.js').map((f) => 'test/' + f);
  const r = spawnSync('node', ['--test', '--no-warnings', ...tests], { cwd: dir, encoding: 'utf8' });
  const failed = (r.stdout.match(/^# fail (\d+)/m) || [])[1];
  const caught = r.status !== 0; if (!caught) survived++;
  console.log(`${caught ? 'caught  ' : 'SURVIVED'} ${name} (${failed ?? '?'} test(s) failed)`);
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${Math.min(hi, M.length) - lo - survived} of ${Math.min(hi, M.length) - lo} mutations caught in this range.`); process.exit(survived ? 1 : 0);
