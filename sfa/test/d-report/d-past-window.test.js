// Workstream D: a window the seller entered that has passed makes the money past_window, never ready. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, claimStateOf, formatMinor } from '../../src/report/index.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
const run = async (deadline) => {
  const base = fixture({});
  const report = { ...base.report, findings: base.report.findings.map(({ deadline: _d, ...f }) => (claimStateOf(f) === 'claimable' && typeof f.money === 'number' ? { ...f, deadline } : f)) };
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  return { json: JSON.parse(dec(ents, 'report.json')), md: dec(ents, 'report.md'), csv: dec(ents, 'findings.csv'), ents };
};
test('a claimable finding whose entered window has passed is past_window, in its own total, and never ready', async () => {
  const { json, md, csv, ents } = await run({ date: '2026-01-02', windowPassed: false, basis: 'a window you entered' });
  const f = json.findings.find((x) => x.claimState === 'claimable' && typeof x.money === 'number');
  assert.ok(f, 'vacuous: no claimable finding with money');
  assert.equal(f.filingState, 'past_window');
  const cl = json.totals.byCurrency[f.currency].claimable; const fl = json.totals.byCurrency[f.currency].filing;
  assert.equal(fl.pastWindow.minor, cl.minor, 'all the claimable money is past the window');
  assert.equal(fl.ready.minor, 0);
  assert.ok(/the window you entered has passed/.test(md), 'the headline does not say so');
  assert.ok(!new RegExp(`${formatMinor(cl.minor, f.currency)} you can ask Amazon about`).test(md), 'past-window money is called ready');
  assert.ok(/TOTAL_PAST_WINDOW/.test(csv));
  assert.ok(/the window you entered has passed/.test(dec(ents, `case-text-${f.rank}.txt`)));
});
test('the engine saying the window passed counts, and a window still open leaves the finding ready', async () => {
  const a = await run({ date: '2099-01-01', windowPassed: true, basis: 'x' });
  assert.ok(a.json.findings.some((x) => x.filingState === 'past_window'), 'windowPassed:true is ignored');
  const b = await run({ date: '2099-01-01', windowPassed: false, basis: 'x' });
  assert.ok(!b.json.findings.some((x) => x.filingState === 'past_window'), 'an open window is called past');
});
test('deadline.windowPassed in report.json agrees with filingState: past by the report date, open by the seller\'s own as-of date', async () => {
  // The seller's note says the window is open (windowPassed false) but its date is before the report date: filingState is past_window, so the deadline object must say so too.
  const { json } = await run({ date: '2026-01-02', windowPassed: false, basis: 'a window you entered' });
  const past = json.findings.filter((x) => x.filingState === 'past_window');
  assert.ok(past.length, 'vacuous: no past_window finding');
  for (const f of past) assert.equal(f.deadline.windowPassed, true, `${f.id}: filingState is past_window but deadline.windowPassed is ${f.deadline.windowPassed}`);
  // and the reverse: a window still open on the report date is not marked passed
  const open = await run({ date: '2099-01-01', windowPassed: false, basis: 'x' });
  for (const f of open.json.findings.filter((x) => x.deadline)) assert.equal(f.deadline.windowPassed, false, `${f.id}: an open window is marked passed`);
  // no finding anywhere has the two values disagreeing
  for (const f of [...past, ...open.json.findings]) if (f.deadline) assert.equal(f.filingState === 'past_window', f.deadline.windowPassed === true, `${f.id}: filingState and deadline.windowPassed disagree`);
});
