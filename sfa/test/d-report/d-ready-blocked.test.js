// ready / blocked totals: report.json, findings.csv and report.md must agree with each other (minor units).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { claimStateOf, buildBundle, readZip, parseCsv, deriveTotals, formatMinor } from '../../src/report/index.js';
import { exportView } from '../../src/report/view.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
test('ready and blocked totals agree across report.json, findings.csv and report.md', async () => {
  const base = fixture({}); const sources = base.sources;
  // The report sets the submit axis itself from the holds it knows. Make one claimable finding held (a gate reason in the HELD_ family) and the rest ready, so the blocked checks really run.
  let done = false;
  const report = { ...base.report, findings: base.report.findings.map((f) => {
    if (claimStateOf(f) !== 'claimable' || typeof f.money !== 'number') return f;
    if (!done) { done = true; return { ...f, reasons: [...(f.reasons ?? []), { code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] }; }
    return f;
  }) };
  assert.ok(done, 'vacuous: the fixture has no claimable finding with money');
  const d = deriveTotals(exportView(report, base.book)); // the report sets the submit axis in the export view
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources })).zip);
  const json = JSON.parse(dec(ents, 'report.json'));
  const csv = parseCsv(dec(ents, 'findings.csv')); const h = csv[0];
  const md = dec(ents, 'report.md');
  let checked = 0;
  for (const [cur, b] of Object.entries(d.byCurrency)) {
    const jt = json.totals.byCurrency[cur].claimable;
    for (const part of ['ready', 'blocked']) {
      const want = b.claimable[part].minor;
      assert.equal(jt[part].minor, want, `${cur} ${part}: report.json says ${jt[part].minor}, findings say ${want}`);
      const row = csv.find((r) => r[h.indexOf('finding_id')] === `TOTAL_${part.toUpperCase()}` && r[h.indexOf('currency')] === cur);
      assert.ok(row, `findings.csv has no TOTAL_${part.toUpperCase()} row for ${cur}`);
      assert.equal(row[h.indexOf('total_claimable')], formatMinor(want, cur), `${cur} ${part}: findings.csv disagrees with report.json (${want} minor)`);
      checked++;
    }
    assert.ok(md.includes(`${formatMinor(b.claimable.ready.minor, cur)} ready to raise with Amazon`), `${cur}: report.md does not state the ready figure ${formatMinor(b.claimable.ready.minor, cur)}`);
    if (b.claimable.blocked.minor) assert.ok(md.includes(`A further ${formatMinor(b.claimable.blocked.minor, cur)} is blocked`), `${cur}: report.md does not state the blocked figure`);
  }
  // the case text of each claimable finding states the same submit state as report.json and findings.csv
  let cases = 0;
  for (const f of json.findings) {
    if (f.claimState !== 'claimable') continue;
    const ct = dec(ents, `case-text-${f.rank}.txt`);
    const want = f.submitState === 'blocked' ? 'Submit state: blocked until HELD_CLAIM_ATTACH' : 'Submit state: ready to submit now.';
    assert.ok(ct.includes(want), `rank ${f.rank}: report.json says ${f.submitState}, the case text does not say "${want}"`);
    const row = csv.slice(1).find((r) => Number(r[h.indexOf('rank')]) === f.rank);
    assert.equal(row[h.indexOf('submit_state')], f.submitState, `rank ${f.rank}: findings.csv submit_state differs from report.json`);
    cases++;
  }
  assert.ok(cases >= 2, 'vacuous: fewer than two claimable findings were compared');
  assert.ok(checked > 0, 'vacuous: no currency was checked');
  assert.ok(Object.values(d.byCurrency).some((b) => b.claimable.blocked.minor > 0), 'vacuous: the fixture has no blocked money, so the blocked checks never ran');
});

test('when every claimable amount is blocked, the headline says none of it can be submitted and never says ready to raise', async () => {
  const { reportMarkdown } = await import('../../src/report/index.js');
  const base = fixture({});
  const report = { ...base.report, findings: base.report.findings.map((f) => (claimStateOf(f) === 'claimable' ? { ...f, reasons: [...(f.reasons ?? []), { code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] } : f)) };
  assert.ok(report.findings.some((f) => claimStateOf(f) === 'claimable' && f.reasons.some((r) => r.code === 'HELD_CLAIM_ATTACH')), 'vacuous: nothing blocked');
  const md = reportMarkdown(report, {});
  const line = md.split('\n').find((l) => /^- EUR: .*found in/.test(l));
  assert.ok(line, 'no all-blocked headline line');
  assert.match(line, /none of it can be submitted yet: it is blocked until HELD_CLAIM_ATTACH/);
  assert.ok(!/- EUR: [^\n]*ready to raise/.test(md), 'an all-blocked currency still says ready to raise');
});
