// Workstream D: per-finding detail is bounded too. One finding costs tens of KB across the bundle (its cited rows are quoted in the
// evidence file, report.json and report.md). Past the detail cap a finding keeps its row in findings.csv and next-steps.csv, its entry
// in report.json and its place in the totals, and gives up its own evidence file and report.md section. The cut is stated with exact counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { manyFindingsInput } from './d-bounds-helper.js';
import { runAudit } from '../../src/engine.js';
import * as R from '../../src/report/index.js';

const dec = (b) => new TextDecoder().decode(b);
const run = async (n) => {
  const { text, feePreview, declared } = manyFindingsInput(n);
  const r = runAudit({ settlements: [text], feePreview, declared });
  const b = await R.buildBundle(r, { book: new R.SourceBook([{ source: 'settlement', fileName: 'n0', text }]), generatedAt: '2026-11-29T05:00:00.000Z' });
  const f = (name) => b.files.find((x) => x.name === name)?.bytes;
  return { r, b, f, size: b.files.reduce((a, x) => a + x.bytes.length, 0) };
};
const CAP = R.DETAIL_FINDING_CAP;

test('250 findings: every finding has its detail and the bundle stays under its ceiling', async () => {
  const { r, b, size } = await run(250);
  assert.ok(r.findings.length >= 250 && r.findings.length <= 252, 'vacuity guard: the generator must yield 250 findings or so');
  assert.ok(size < 9_000_000, `bundle ${size} bytes`);
  assert.equal(b.files.filter((x) => /^evidence-\d+\.csv$/.test(x.name)).length, Math.min(r.findings.length, R.DETAIL_FINDING_CAP));
});

test('1000 findings: detail stops at the cap, the cut is disclosed with exact counts, and nothing is dropped from the totals', async () => {
  const { r, b, f, size } = await run(1000);
  const T = r.findings.length;
  assert.ok(T >= 1000 && T <= 1002, 'vacuity guard: the generator must yield 1000 findings or so');
  assert.ok(size < 14_000_000, `bundle ${size} bytes`);
  assert.equal(b.files.filter((x) => /^evidence-\d+\.csv$/.test(x.name)).length, CAP);
  assert.ok(!b.files.some((x) => x.name === `evidence-${CAP + 1}.csv`));
  const json = JSON.parse(dec(f('report.json')));
  assert.equal(json.findings.length, T, 'every finding has an entry');
  assert.equal(json.findingsDetailed, CAP);
  assert.equal(json.findingsDetailOmitted, T - CAP);
  const slim = json.findings[CAP];
  assert.equal(slim.detailOmitted, true);
  assert.equal(slim.evidenceFile, null);
  assert.ok(typeof slim.moneyMinor === 'number' && slim.claimState && slim.reasons.length, 'a compact entry keeps its figure, state and reasons');
  assert.ok(!json.findings[CAP - 1].detailOmitted && json.findings[CAP - 1].refs.length > 0);
  // Every finding is a row in findings.csv, and no row names a file that was not written.
  const csv = dec(f('findings.csv'));
  assert.ok(csv.split('\n').length >= 1001);
  const names = new Set(b.files.map((x) => x.name));
  for (const m of csv.matchAll(/evidence-(\d+)\.csv/g)) assert.ok(names.has(`evidence-${m[1]}.csv`), `findings.csv names evidence-${m[1]}.csv, which is not in the bundle`);
  const nsteps = dec(f('next-steps.csv'));
  for (const m of nsteps.matchAll(/evidence-(\d+)\.csv/g)) assert.ok(names.has(`evidence-${m[1]}.csv`), 'next-steps.csv names a missing file');
  const md = dec(f('report.md'));
  assert.ok(md.includes(`Findings ${CAP + 1} to ${T} (${T - CAP} more)`));
  assert.ok(!md.includes(`### ${CAP + 1}. `));
});

test('a lowered cap is honoured by every file', async () => {
  const { text, feePreview, declared } = manyFindingsInput(12);
  const r = runAudit({ settlements: [text], feePreview, declared });
  const book = new R.SourceBook([{ source: 'settlement', fileName: 'n0', text }]);
  const b = await R.buildBundle(r, { book, generatedAt: '2026-11-29T05:00:00.000Z', detailCap: 5 });
  assert.equal(b.files.filter((x) => /^evidence-/.test(x.name)).length, 5);
  assert.deepEqual(R.bundleNames(r, { book, detailCap: 5 }).filter((n) => n !== 'MANIFEST.txt').sort(), b.files.map((x) => x.name).filter((n) => n !== 'MANIFEST.txt').sort());
  const names = new Set(b.files.map((x) => x.name));
  for (const x of b.files.filter((y) => /\.csv$/.test(y.name) && !y.name.startsWith('evidence-'))) for (const m of dec(x.bytes).matchAll(/evidence-(\d+)\.csv/g)) assert.ok(names.has(`evidence-${m[1]}.csv`), `${x.name} names ${m[0]}`);
});
