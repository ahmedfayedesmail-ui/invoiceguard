// C3: does the B1 equality suite notice a broken reader or a broken reference? Copies the tree, applies ONE mutation, runs test/b1-chunked, reports killed / SURVIVED.
// Usage: node tools/c3/mutate-equality.mjs [FROM TO] (mutant index range). Slow-ish (about 12 s per mutant on 1 CPU). Writes nothing in the repo.
import { cpSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const S = 'src/ingest/stream-settlement.js', R = 'src/ingest/settlement.js', RD = 'src/ingest/stream-reader.js';
const M = [
  // reader-side mutants (the equality claim must notice)
  ['reader: hash53 constant (every line a duplicate)', S, 'return (a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff); };', 'return 7; };'],
  ['reader: hash53 ignores 2nd hash', S, '(a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff)', '(a >>> 0) * 2097152'],
  ['reader: period slack -1 day dropped', S, "lo: shift(q.start, -1)", "lo: shift(q.start, 0)"],
  ['reader: period slack +1 day dropped', S, "hi: shift(q.end, 1)", "hi: shift(q.end, 0)"],
  ['reader: channel not upper-cased', S, "I(ch.toUpperCase())", "I(ch)"],
  ['reader: channel regex 2..12 -> 2..11', S, "/^[A-Za-z]{2,12}$/", "/^[A-Za-z]{2,11}$/"],
  ['reader: currency regex lowercase allowed', S, "/^[A-Z]{3}$/.test(x)", "/^[A-Za-z]{3}$/.test(x)"],
  ['reader: currency carry conflict check removed', S, "if (cs && [...cs].some((c) => c !== sc))", "if (false)"],
  ['reader: cutLast needs len>1', S, "pend.len < header.length - 1 && pend.len > 0", "pend.len < header.length - 1 && pend.len > 1"],
  ['reader: sub-cent rounding removed', S, "stats.subCentAmounts = (stats.subCentAmounts ?? 0) + 1; amount = rc / 100;", "stats.subCentAmounts = (stats.subCentAmounts ?? 0) + 1;"],
  ['reader: qty upper bound 100000 -> 1000000', S, "q < 100000", "q < 1000000"],
  ['reader: blank lines before first data not counted', S, "else blankMid += blanksPending; //", "else blankMid += 0; //"],
  ['reader: summary currency kind counted as row', S, "currency: curOf(g(cells, 'currency'), 'summary')", "currency: curOf(g(cells, 'currency'), 'row')"],
  ['reader: summary total not owned/trimmed (trim added)', S, "totalRaw: own(g(cells, 'total-amount'))", "totalRaw: own(g(cells, 'total-amount')).trim()"],
  ['reader: mojibake window 200000 -> 100', S, "mojHead.length < 200000", "mojHead.length < 100"],
  ['reader: gate head threshold 4000 -> 10', S, "headLen >= 4000", "headLen >= 10"],
  ['reader: header lower-casing removed', S, "h.trim().toLowerCase()", "h.trim()"],
  ['reader: duplicate-column check removed', S, "if (dupCols.some((h) => SETTLEMENT_COLUMNS.includes(h)))", "if (false)"],
  ['reader: digest check removed', S, "if (p2.digest && digestKey(p2.digest) !== scan.digest)", "if (false)"],
  ['reader: unknown-pair top-20 -> top-19', S, ".slice(0, 20).map(([pair, count])", ".slice(0, 19).map(([pair, count])"],
  ['reader: quote window 5000 -> 4999', RD, "opts.maxQuoted ?? 5000", "opts.maxQuoted ?? 4999"],
  ['reader: odd line end not counted', RD, "if (eoll > 2) odd++; }", "if (eoll > 3) odd++; }"],
  // reference-side mutants (the equality claim must ALSO notice a changed reference: otherwise it only proves "unchanged from the copy")
  ['reference: period slack hi', R, "hi: shift(q.end, 1)", "hi: shift(q.end, 2)"],
  ['reference: sub-cent rounding removed', R, "stats.subCentAmounts = (stats.subCentAmounts ?? 0) + 1; amount = rc / 100;", "stats.subCentAmounts = (stats.subCentAmounts ?? 0) + 1;"],
  ['reference: channel regex', R, "/^[A-Za-z]{2,12}$/", "/^[A-Za-z]{2,13}$/"],
  ['reference: duplicate collapse tolerance <=1 -> <=0', R, "Math.abs(b.raw - b.dupSum - exp) <= 1", "Math.abs(b.raw - b.dupSum - exp) <= 0"],
  ['reference: currency carry requires 1 code -> any', R, "else if (t.size === 1)", "else if (t.size >= 1)"],
  ['reference: cutLast condition', R, "lastCells.length < header.length - 1", "lastCells.length < header.length - 2"],
  ['reference: TOO_MANY_ROWS message', R, "The supported maximum is ${lim.maxRows} per file. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.` };\n  const recs", "The supported maximum is ${lim.maxRows} per file. Nothing was checked.` };\n  const recs"],
];
const [lo, hi] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? M.length)]; const out = [];
const FILES = process.env.C3_FILES ? process.env.C3_FILES.split(',') : ['test/b1-chunked/equality.test.js', 'test/b1-chunked/kitchen-sink.test.js', 'test/b1-chunked/audit-equality.test.js', 'test/b1-chunked/failure.test.js', 'test/b1-chunked/stream-reader.test.js']; // C3_FILES=test/b1-chunked/c3-drift.test.js runs only the C3 tests (their RED tests fail on every mutant, so use the GREEN-only name filter below)
for (const [name, file, from, to] of M.slice(lo, hi)) {
  const dir = mkdtempSync(tmpdir() + '/c3mut-'); cpSync(ROOT, dir, { recursive: true, filter: (p) => !p.includes('/.git') && !p.includes('node_modules') });
  const src = readFileSync(dir + '/' + file, 'utf8'); if (!src.includes(from)) { out.push([name, 'MUTATION DID NOT APPLY']); rmSync(dir, { recursive: true, force: true }); continue; }
  writeFileSync(dir + '/' + file, src.replace(from, to));
  const t = spawnSync('node', ['--test', '--test-force-exit', '--no-warnings', ...(process.env.C3_FILES ? ['--test-name-pattern=C3 GREEN'] : []), ...FILES], { cwd: dir, encoding: 'utf8', timeout: 100000 });
  const fail = Number((t.stdout.match(/^# fail (\d+)/m) || [])[1] ?? -1);
  out.push([name, fail > 0 ? 'killed' : fail === 0 ? 'SURVIVED' : 'RUN ERROR']); rmSync(dir, { recursive: true, force: true });
  console.log(out[out.length - 1].join(' | '));
}
const surv = out.filter((o) => o[1] !== 'killed'); console.log(`\n${out.length} mutants, ${out.length - surv.length} killed, ${surv.length} not killed`); for (const s of surv) console.log('  ' + s.join(' | '));
