// Workstream D: one number per claim. The same figure appears in report.json, findings.csv, report.md and
// the case text. Each output can be individually right and still disagree with another, so this compares
// them with each other, in integer minor units (never floats), over several seeded runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, parseCsv } from '../../src/report/index.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
/** "415.95" -> 41595 by string, so no float is ever involved. Two-decimal currencies only. */
const minorOf = (s) => { const m = /^(-?)(\d+)\.(\d{2})$/.exec(String(s).trim()); assert.ok(m, `not a 2-decimal amount: ${s}`); return Number(m[1] + m[2] + m[3]); };

for (const [label, opts] of [['seed 41', {}], ['seed 7', { seed: 7 }], ['seed 99', { seed: 99 }], ['US marketplace', { marketplace: 'Amazon.com (SYNTHETIC)' }]]) {
  test(`one number per claim across report.json, findings.csv, report.md and the case text (${label})`, async () => {
    const { report, sources } = fixture(opts);
    const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources })).zip);
    const json = JSON.parse(dec(ents, 'report.json'));
    const csv = parseCsv(dec(ents, 'findings.csv'));
    const head = csv[0]; const col = (n) => head.indexOf(n);
    for (const n of ['rank', 'claim_state', 'currency', 'money_minor']) assert.ok(col(n) >= 0, `findings.csv lacks ${n}`);
    const rows = csv.slice(1).filter((r) => r.length > col('money_minor') && /^\d+$/.test(r[col('rank')] ?? ''));
    assert.equal(rows.length, json.findings.length, 'findings.csv and report.json list a different number of findings');

    let compared = 0;
    // per finding: the same minor units in json and csv, and the case text prints the same amount
    for (const f of json.findings) {
      const r = rows.find((x) => Number(x[col('rank')]) === f.rank);
      assert.ok(r, `rank ${f.rank} missing from findings.csv`);
      const csvMinor = r[col('money_minor')] === '' ? null : Number(r[col('money_minor')]);
      const jsonMinor = f.moneyMinor ?? null;
      assert.equal(csvMinor, jsonMinor, `finding ${f.id}: findings.csv says ${csvMinor} minor units, report.json says ${jsonMinor}`);
      assert.equal(r[col('claim_state')], f.claimState, `finding ${f.id}: claim state differs between findings.csv and report.json`);
      if (f.caseTextFile === null) { assert.ok(!ents.some((e) => e.name === `case-text-${f.rank}.txt`), `case-text-${f.rank}.txt exists for a store with no verified route`); continue; }
      const text = dec(ents, `case-text-${f.rank}.txt`);
      const m = /^Calculated difference: (-?\d+\.\d{2}) ([A-Z]{3})/m.exec(text);
      if (jsonMinor != null && m) {
        assert.equal(minorOf(m[1]), jsonMinor, `finding ${f.id}: the case text says ${m[1]} ${m[2]}, report.json says ${jsonMinor} minor units`);
        assert.equal(m[2], f.currency, `finding ${f.id}: currency differs in the case text`);
        compared++;
      }
    }

    // per currency: claimable total in json = sum of claimable findings = sum in csv = the line in report.md
    const md = dec(ents, 'report.md');
    const currencies = new Set(json.findings.map((f) => f.currency).filter(Boolean));
    for (const cur of currencies) {
      const sumJson = json.findings.filter((f) => f.currency === cur && f.claimState === 'claimable').reduce((a, f) => a + (f.moneyMinor ?? 0), 0);
      const sumCsv = rows.filter((r) => r[col('currency')] === cur && r[col('claim_state')] === 'claimable').reduce((a, r) => a + Number(r[col('money_minor')] || 0), 0);
      const total = json.totals.byCurrency[cur]?.claimable?.minor ?? 0;
      assert.equal(sumCsv, sumJson, `${cur}: findings.csv claimable rows sum to ${sumCsv}, report.json findings to ${sumJson}`);
      assert.equal(total, sumJson, `${cur}: report.json totals say ${total}, its own claimable findings sum to ${sumJson}`);
      const line = new RegExp(`^- ${cur}: money you can point to in your own files (-?\\d+\\.\\d{2}) `, 'm').exec(md);
      assert.ok(line, `report.md has no ${cur} total line`);
      assert.equal(minorOf(line[1]), total, `${cur}: report.md says ${line[1]}, report.json says ${total} minor units`);
    }
    assert.ok(currencies.size >= 1);
    assert.ok(compared >= 1, 'no case text carried a Money line: the comparison would be vacuous');
  });
}
