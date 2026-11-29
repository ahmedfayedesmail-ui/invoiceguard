// Property tests for the seller-facing exports: whatever the input, the words stay honest and the cells stay safe. SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { requireSample } from '../harness/sample.mjs';
import { scenarioFor, runAudit, RUNS, BASE_SEED, splitFile } from '../harness/lib.js';
import { findingsCsv, reportMarkdown, evidencePack } from '../../../src/export.js';

const seeds = Array.from({ length: Math.min(RUNS, 60) }, (_, i) => BASE_SEED + 2000 + i);
const OVERCLAIM = /\bproof\b|guarantee|you are owed|you will (?:get|receive)|refund (?:is )?(?:due|owed)/i;
const stripAllowed = (t) => t.replace(/does not (?:show|prove)[^\n]*/gi, '').replace(/What this does not prove:[^\n]*/gi, '').replace(/not a (?:refund|proof)[^\n]*/gi, '');

test('EXP-1 every export of every random report is free of overclaiming words, carries the double-count caveat when it has money, and the evidence text says it is independent and unconfirmed', () => {
  for (const s of seeds) { const { input } = scenarioFor(s); const r = runAudit(input); const md = reportMarkdown(r), csv = findingsCsv(r);
    assert.ok(!OVERCLAIM.test(stripAllowed(md)), `[seed ${s}] report.md overclaims: ${md.match(OVERCLAIM)?.[0]}`); assert.ok(!OVERCLAIM.test(stripAllowed(csv)), `[seed ${s}] findings.csv overclaims`);
    if (Object.keys(r.totalsByCurrency).length) { assert.match(md, /double count|overlap/i, `[seed ${s}] totals without the overlap caveat`); assert.match(csv, /double count|overlap/i); }
    for (const f of r.findings.slice(0, 6)) { const p = evidencePack(r, f, input.settlements); assert.ok(!OVERCLAIM.test(stripAllowed(p.text)), `[seed ${s}] ${f.id} case text overclaims`); assert.match(p.text, /independent tool/); assert.match(p.text, /Amazon has not confirmed/); } }
});

// A whole cell that is one plain number is not a formula, whatever decimal separator the seller's file uses: "-41,10" is the product's deliberate behaviour
// (a plain number stays exactly as it is in the seller's file), so the guard must not treat it as a formula.
test('EXP-2 no CSV cell from any export starts with a formula character, even when SKUs and descriptions are hostile', () => {
  const evil = ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\t=1', ' =1', '\r=1']; let n = 0;
  for (const s of seeds.slice(0, 25)) { const { input } = scenarioFor(s); const e = evil[s % evil.length].replace(/[\t\r]/g, '');
    const files = input.settlements.map((t) => t.replaceAll('SYN-SKU-002', e + 'X')); const r = runAudit({ ...input, settlements: files }); const all = [findingsCsv(r), ...r.findings.slice(0, 5).map((f) => evidencePack(r, f, files).csv)];
    for (const csv of all) for (const row of csv.split('\n')) for (const m of row.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)) { const c = m[1].replace(/^"|"$/g, ''); if (/^[=+\-@]/.test(c.trim()) && !/^-?\d[\d.,]*$/.test(c.trim())) { assert.fail(`[seed ${s}] cell starts with a formula character: ${c.slice(0, 30)}`); } n++; } }
  assert.ok(n > 100);
});

test('EXP-3 control and bidi characters in SKUs never reach an export', () => {
  for (const s of seeds.slice(0, 20)) { const { input } = scenarioFor(s); const files = input.settlements.map((t) => t.replaceAll('SYN-SKU-002', 'SYN-SKU-002\u202E\u0007\u200B')); const r = runAudit({ ...input, settlements: files });
    const text = [findingsCsv(r), reportMarkdown(r), ...r.findings.slice(0, 5).map((f) => evidencePack(r, f, files).text)].join('\n'); assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u200b-\u200f]/.test(text), `[seed ${s}]`); }
});

test('EXP-4 the evidence CSV quotes the original line verbatim next to its reference, for single-file findings', () => {
  let n = 0;
  for (const s of seeds.slice(0, 30)) { const { input } = scenarioFor(s); const r = runAudit(input);
    for (const f of r.findings) { if (!f.refs?.length || (f.refsFiles?.length ?? 0) > 1) continue; const p = evidencePack(r, f, input.settlements); const lines = p.csv.split('\n').filter(Boolean);
      // D's layout is a header row, then one row per cited line, and it deliberately adds the comparison rows the money depends on
      // (a fee step needs the earlier level and the Principal row that supplies quantity), each carrying its role in the last column.
      // So the property is not a row count: every row says what it is, and the cited rows cover the finding's refs.
      assert.ok(lines.length >= 1 + f.refs.length, `${f.id}: ${lines.length} evidence rows for ${f.refs.length} cited line(s)`);
      const roles = lines.slice(1).map((l) => l.split(',').pop());
      assert.ok(roles.every((x) => /^[a-z][a-z_-]*$/.test(x)), `${f.id}: every evidence row says what it is (a role word, not a blank), got ${[...new Set(roles)].join('|')}`);
      assert.ok(roles.includes('cited'), `${f.id}: no row is marked as a cited row`); const ref = f.refs[0]; const file = input.settlements[ref.file]; const orig = file.split('\n')[ref.line - 1];
      const ai = file.split('\n')[0].split('\t').indexOf('amount'); const amount = orig.split('\t')[ai];
      // The row that carries this ref, not simply the second line: the evidence now also carries the comparison rows the money depends on.
      const row = lines.slice(1).find((l) => l.split(',').pop() === 'cited' && new RegExp('(?:^|,)' + ref.line + ',').test(l));
      assert.ok(row, `${f.id}: no cited evidence row for line ${ref.line}`); assert.ok(row.includes(amount), `${f.id}: evidence row does not carry the original amount`); n++; } }
  requireSample(n, 11, 'EXP-4 evidence rows checked');
});

test('EXP-5 an empty or refused report still exports without throwing', () => {
  for (const input of [{ settlements: [''] }, { settlements: [] }, {}, { settlements: ['<?xml?>'] }]) { const r = runAudit(input); assert.doesNotThrow(() => { findingsCsv(r); reportMarkdown(r); }); }
});
