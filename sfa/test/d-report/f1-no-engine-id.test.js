// F1 (report contract, section F1): the engine id must not reach a client surface (src/engine/identity.js:8-9, src/report/reference.js:5-6,
// docs/PRODUCT-COMPLETION-MAP.md section 3.2). Scans report.md and findings.csv of every golden case for the engine-id grammar.
// Expected to FAIL today: report-md.js:118 and findings-csv.js:140 print idToken(x.id), which passes a plain engine id through unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/engine.js';
import { findingsCsv, reportMarkdown } from '../../src/export.js';
import { buildClientPackage } from '../../src/package/build.js';
const ID = /\bD[1-9]:[A-Za-z0-9][^\s"',;)]*/g;
test('F1: no engine id in report.md or findings.csv, any golden case', () => {
  let scanned = 0; const leaks = [];
  for (const c of cases()) {
    const r = runAudit(c.input); if (!r.ok) continue;
    scanned++;
    for (const [k, v] of [['md', reportMarkdown(r)], ['csv', findingsCsv(r)]]) for (const m of v.match(ID) ?? []) leaks.push(`${c.name} ${k} ${m.slice(0, 70)}`);
  }
  assert.ok(scanned >= 20, 'scanned ' + scanned);
  assert.deepEqual(leaks, []);
});

// The same property on the other client surfaces: the package the office sends carries accounting-findings.csv (which printed
// idToken(f.id)), next-steps.csv, the client report and MANIFEST.txt. Measured before the fix (6 December): accounting-findings.csv
// carried D6, D7 and D9 ids that report.md and findings.csv never showed, so the two surfaces above were not the whole defect.
const ANY_ID = /\b[A-Z]{1,3}\d{1,3}:[A-Za-z0-9%][\w.:%\-]*/g;
test('F1: no engine id in any text file of the client package, any golden case', async () => {
  let scanned = 0; const leaks = [];
  for (const c of cases()) {
    const r = runAudit(c.input); if (!r.ok) continue;
    const p = await buildClientPackage(r, { generatedAt: '2026-01-01T00:00:00Z', clientRef: 'C1', period: '2026-Q3', grade: 'full', sources: c.texts });
    scanned++;
    for (const f of p.files) {
      if (f.name.endsWith('.json') || f.name.endsWith('.html')) continue; // report.json keeps the raw id on purpose; the html is scanned by its own tests
      const txt = new TextDecoder().decode(f.bytes);
      for (const m of txt.match(ANY_ID) ?? []) leaks.push(`${c.name} ${f.name} ${m.slice(0, 70)}`);
    }
  }
  assert.ok(scanned >= 20, 'packaged ' + scanned);
  assert.deepEqual(leaks, []);
});

// F1, reopened (6 December, 23:24): the package also carries report.json, and report.json carries every finding's raw id. The test
// above walks the package's text files and skips .json on the strength of "report.json keeps the raw id on purpose"; that reason was
// never checked against who receives the file. The package is what the client receives, so the exception was the defect.
// This test walks every entry, whatever its extension, so an artifact added later is covered the day it appears.
const ANY_ID_ANY_FILE = /\b[A-Z]{1,3}\d{1,3}:[A-Za-z0-9%][\w.:%\-]*/g;
test('F1: no engine id in ANY entry of the client package, JSON and HTML included', async () => {
  let scanned = 0; const leaks = [];
  for (const c of cases()) {
    const r = runAudit(c.input); if (!r.ok) continue;
    const p = await buildClientPackage(r, { generatedAt: '2026-01-01T00:00:00Z', clientRef: 'C1', period: '2026-Q3', grade: 'full', sources: c.texts });
    scanned++;
    for (const f of p.files) {
      const txt = new TextDecoder().decode(f.bytes);
      for (const m of txt.match(ANY_ID_ANY_FILE) ?? []) leaks.push(`${c.name} ${f.name} ${m}`);
    }
  }
  assert.ok(scanned >= 20, 'packaged ' + scanned);
  assert.deepEqual(leaks, [], 'an engine id reached a client artifact; entry and id are named above');
});

// The join across artifacts, per golden case (parent, 6 December): a key taken from findings.csv must find the same finding in
// report.json. Presence in both is not enough; the two sets must be the same set.
test('F1: findings.csv and report.json agree on which finding each key names, every golden case', async () => {
  let checked = 0; const bad = [];
  for (const c of cases()) {
    const r = runAudit(c.input); if (!r.ok) continue;
    const p = await buildClientPackage(r, { generatedAt: '2026-01-01T00:00:00Z', clientRef: 'C1', period: '2026-Q3', grade: 'full', sources: c.texts });
    const csv = new TextDecoder().decode(p.files.find((f) => f.name === 'findings.csv').bytes);
    const header = csv.split('\n')[0].split(',');
    const at = header.indexOf('finding_key');
    const csvKeys = [...new Set(csv.split('\n').slice(1).filter(Boolean).map((l) => l.split(',')[at]).filter((x) => x && x.startsWith('fk1-')))].sort();
    const json = JSON.parse(new TextDecoder().decode(p.files.find((f) => f.name === 'report.json').bytes));
    const jsonKeys = [...new Set((json.findings ?? []).map((f) => f.finding_key).filter(Boolean))].sort();
    checked++;
    if (JSON.stringify(csvKeys) !== JSON.stringify(jsonKeys)) bad.push(c.name + ': csv ' + csvKeys.length + ' keys, report.json ' + jsonKeys.length);
  }
  assert.ok(checked >= 20, 'packaged ' + checked);
  assert.deepEqual(bad, [], 'a key in one artifact does not name the same finding in the other');
});
