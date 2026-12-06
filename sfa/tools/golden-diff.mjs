// Proves a golden regeneration is mechanical. golden.json stores only digests, so it can never show WHAT moved;
// this tool records every generated surface as text and diffs two recordings line by line.
//
//   node tools/golden-diff.mjs --save /tmp/before            snapshot every case's surfaces as text
//   ... make the change, regenerate nothing ...
//   node tools/golden-diff.mjs --compare /tmp/before         report what moved, case by case, surface by surface
//   node tools/golden-diff.mjs --compare /tmp/before --expect '"(id|finding_key)"'
//                                                            exit 1 unless every moved line matches that pattern
//
// Surfaces are exactly the ones digest() hashes: report (JSON), csv, md, evidence. A case whose outputs are
// byte-identical reports "same" and contributes nothing to the diff, so a zero here means zero generated
// bytes changed - not that the harness failed to run. The tool prints how many files it wrote or read before
// it prints any verdict, so an empty recording can never be read as a pass.
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cases } from '../test/integration/golden-cases.js';
import { runAudit } from '../src/engine.js';
import { findingsCsv, reportMarkdown, evidencePack } from '../src/export.js';

const SURFACES = ['report', 'csv', 'md', 'evidence'];

function surfaces(c) {
  const report = runAudit(c.input);
  if (!report.ok) return { report: JSON.stringify({ ok: false, error: report.error ?? null }, null, 1), csv: '', md: '', evidence: '' };
  const evidence = report.findings.map((f) => { const p = evidencePack(report, f, c.texts); return p.csv + '\u0001' + p.text; }).join('\u0002');
  return { report: JSON.stringify(report, null, 1), csv: findingsCsv(report), md: reportMarkdown(report), evidence };
}

function save(dir) {
  let files = 0, bytes = 0;
  for (const c of cases()) {
    const s = surfaces(c);
    mkdirSync(join(dir, c.name), { recursive: true });
    for (const k of SURFACES) { const body = s[k]; writeFileSync(join(dir, c.name, k + '.txt'), body); files++; bytes += Buffer.byteLength(body); }
  }
  console.log(`recorded ${files} files (${bytes} bytes) from ${cases().length} cases into ${dir}`);
}

function lines(s) { return s.split('\n'); }

function compare(dir, expect) {
  const re = expect ? new RegExp(expect) : null;
  let read = 0, sameSurfaces = 0, movedSurfaces = 0, movedLines = 0, unexpected = 0, missing = 0;
  const moved = [];
  for (const c of cases()) {
    const now = surfaces(c);
    for (const k of SURFACES) {
      const p = join(dir, c.name, k + '.txt');
      if (!existsSync(p)) { missing++; continue; }
      const before = readFileSync(p, 'utf8'); read++;
      const after = now[k];
      if (before === after) { sameSurfaces++; continue; }
      movedSurfaces++;
      const a = lines(before), b = lines(after);
      const rows = [];
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (a[i] === b[i]) continue;
        movedLines++;
        const ok = re ? (re.test(b[i] ?? '') && re.test(a[i] ?? '')) : true;
        if (!ok) unexpected++;
        rows.push(`  line ${i + 1}${ok ? '' : '  UNEXPECTED'}\n    - ${a[i] ?? '<absent>'}\n    + ${b[i] ?? '<absent>'}`);
      }
      moved.push(`${c.name} / ${k}: ${rows.length} line(s) differ\n${rows.join('\n')}`);
    }
  }
  console.log(`read ${read} recorded files, ${missing} missing`);
  if (missing) console.log('REFUSING a verdict: the recording is incomplete, re-run --save');
  console.log(`surfaces: ${sameSurfaces} identical, ${movedSurfaces} moved, ${movedLines} differing lines, ${unexpected} outside the expected pattern`);
  if (moved.length) console.log('\n' + moved.join('\n\n'));
  const verdict = missing ? 2 : (re && unexpected ? 1 : 0);
  console.log(verdict === 0 ? '\nPASS: every moved line is inside the expected pattern' : '\nFAIL: see UNEXPECTED lines above');
  return verdict;
}

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i === -1 ? null : argv[i + 1]; };
if (arg('--save')) save(arg('--save'));
else if (arg('--compare')) process.exitCode = compare(arg('--compare'), arg('--expect'));
else { console.log('usage: node tools/golden-diff.mjs --save DIR | --compare DIR [--expect REGEX]'); process.exitCode = 2; }
