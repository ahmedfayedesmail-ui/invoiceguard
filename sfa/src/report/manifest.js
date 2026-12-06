// MANIFEST.txt: the file that makes the bundle checkable by someone else. It lists the SHA-256 of
// every file in the bundle and of every file the seller uploaded, so a number in report.md can be
// matched back to the exact bytes it came from.
import { TOOL } from './version.js';
import { neutralFileName } from './sources.js';
import { clean, nounFor } from './text.js';
import { rerunFingerprint } from './settlement-check.js';

export function manifestText({ generatedAt, report, files, inputs, integrity, totals }) {
  const L = [];
  L.push(`${TOOL.name} ${TOOL.version} - evidence bundle`);
  L.push(`format: ${TOOL.format}`);
  L.push(`generatedAt: ${generatedAt}`);
  L.push(`report: schemaVersion ${report?.schemaVersion ?? 2}, ok ${report?.ok !== false}, ${(report?.findings ?? []).length} ${nounFor((report?.findings ?? []).length, 'finding')}`);
  L.push(`currencies: ${Object.keys(totals?.byCurrency ?? {}).join(', ') || 'none'}`);
  L.push('');
  L.push('FILES IN THIS BUNDLE (SHA-256 of the exact bytes stored in the zip)');
  for (const f of files) L.push(`  ${f.sha256}  ${String(f.bytes.length).padStart(8)}  ${f.name}`);
  L.push('  MANIFEST.txt is not listed here: it is this file, and it contains the hashes of the others.');
  L.push('');
  L.push('FILES YOU UPLOADED (SHA-256 of the bytes this audit read)');
  if (!(inputs ?? []).length) L.push('  none');
  for (const i of inputs ?? []) L.push(`  ${i.sha256}  ${String(i.bytes).padStart(8)}  ${String(i.lines).padStart(7)} lines  ${neutralFileName(i.source, i.file, i.fileName)}`);
  L.push('');
  L.push('RE-RUN FINGERPRINT (one per settlement file: engine version and the file hash above)');
  const setIn = (inputs ?? []).filter((i) => (i.source ?? 'settlement') === 'settlement' && typeof i.sha256 === 'string');
  if (!setIn.length) L.push('  none');
  for (const i of setIn) L.push(`  ${rerunFingerprint(i.sha256, TOOL.version)}  engine ${TOOL.version}  file ${i.sha256}`);
  L.push('  The same id on another run means the same file bytes and the same engine version. It does not cover the settings or the reference files used for that run,');
  L.push('  so the same id with different settings can still give different results.');
  L.push('');
  L.push('INTEGRITY CHECK BEFORE EXPORT');
  const fatal = (integrity?.issues ?? []).filter((i) => i.severity === 'fatal');
  const warn = (integrity?.issues ?? []).filter((i) => i.severity === 'warn');
  L.push(`  fatal: ${fatal.length}  warnings: ${warn.length}`);
  for (const i of [...fatal, ...warn]) L.push(`  - [${i.code}] ${clean(i.text, 400)}`);
  L.push('');
  L.push('REPRODUCIBILITY OF EACH FIGURE');
  const reps = integrity?.reproduction ?? [];
  if (!reps.length) L.push('  no finding carries a money figure');
  // Status, stated and rebuilt are printed through a number/clean guard: for an excerpt-grade build these
  // fields come from the stored excerpt, which is unsigned data, and nothing it carries may inject a line here.
  const repNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : 'an unreadable figure');
  for (const r of reps) L.push(`  - finding ${r.rank} (${clean(r.rule, 40)}): ${clean(String(r.status ?? ''), 40)}${r.declared != null ? `, stated ${repNum(r.declared)}` : ''}${r.recomputed != null ? `, rebuilt ${repNum(r.recomputed)}` : ''}. ${clean(r.note, 300)}`);
  L.push('');
  L.push('HOW TO CHECK THIS BUNDLE');
  L.push('  1. Unzip it. Every file is stored, not compressed, so the bytes are exactly what was hashed.');
  L.push('  2. Hash each file (sha256sum <file>) and compare with the line above.');
  L.push('  3. Hash the settlement file you still have and compare it with FILES YOU UPLOADED.');
  L.push('  4. If both match, every row quoted in evidence-<n>.csv is the row at that line number in that file.');
  L.push('  What the hashes prove: these files have not been altered since this MANIFEST.txt was written, and this report was');
  L.push('  built from the exact uploaded bytes listed above. What they do not prove: who wrote this bundle. Anyone');
  L.push('  who can edit a file and this MANIFEST.txt together can make them agree, and there is no secret key here.');
  L.push('  The hashes are for catching accidents and partial edits, and for tying the report to one input.');
  L.push('');
  L.push('WHAT A TOTAL OF ZERO CAN MEAN');
  L.push('  A fee that was always wrong, with no step in its history, is shown as an estimate and never as money we can point to in your files. This is true today of dimension and weight findings (D3 and D9): they are not in any claimable total until a verified fee table lets the tool compute the correct fee. A total of zero for them means \'not computed\', not \'nothing is wrong\'.');
  L.push('');
  L.push('COLUMN RULE FOR evidence-<n>.csv');
  L.push('  The first three columns are always source, file_name, line. After them come the cells of that');
  L.push('  line, under the column names of the file it came from. A finding that cites more than one file');
  L.push('  has one block per file, each starting with its own header row, separated by one blank line.');
  L.push('  A cell that would start a formula in a spreadsheet is prefixed with an apostrophe; that is the');
  L.push('  only change ever made to a quoted cell, and it keeps the value from being executed.');
  L.push('');
  L.push('What this does not prove: the figures are arithmetic on rows in the seller\'s own files, not the view Amazon takes of those charges. The bundle is evidence');
  L.push('built from the seller\'s own files, with the limits of each finding stated next to it.');
  return L.join('\n') + '\n';
}
