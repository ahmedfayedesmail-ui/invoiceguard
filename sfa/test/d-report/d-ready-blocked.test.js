// ready / blocked totals: report.json, findings.csv and report.md must agree with each other (minor units).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { claimStateOf, buildBundle, readZip, parseCsv, deriveTotals, formatMinor } from '../../src/report/index.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
test('ready and blocked totals agree across report.json, findings.csv and report.md', async () => {
  const base = fixture({}); const sources = base.sources;
  // Make one claimable finding submit-blocked and the rest ready, so the blocked checks really run.
  let done = false;
  const report = { ...base.report, findings: base.report.findings.map((f) => {
    if (claimStateOf(f) !== 'claimable' || typeof f.money !== 'number') return f;
    if (!done) { done = true; return { ...f, submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] }; }
    return { ...f, submitState: 'ready' };
  }) };
  assert.ok(done, 'vacuous: the fixture has no claimable finding with money');
  const d = deriveTotals(report);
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
    assert.ok(md.includes(`${formatMinor(b.claimable.ready.minor, cur)} ready to claim`), `${cur}: report.md does not state the ready figure ${formatMinor(b.claimable.ready.minor, cur)}`);
    if (b.claimable.blocked.minor) assert.ok(md.includes(`A further ${formatMinor(b.claimable.blocked.minor, cur)} is blocked`), `${cur}: report.md does not state the blocked figure`);
  }
  assert.ok(checked > 0, 'vacuous: no currency was checked');
  assert.ok(Object.values(d.byCurrency).some((b) => b.claimable.blocked.minor > 0), 'vacuous: the fixture has no blocked money, so the blocked checks never ran');
});
