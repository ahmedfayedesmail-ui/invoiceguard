// Workstream D: coverage.shortChanges is printed as a count line and touches no finding, total, route or claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageLines } from '../../src/report/coverage.js';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';

const sc = { series: 2, minRows: 3, renameDetected: false, note: 'Renames are never counted here.' };
test('shortChanges prints as one plain count line with the minimum run and the engine note', () => {
  const line = coverageLines({ coverage: { filesRead: 1, rowsRead: 5, shortChanges: sc } }, null).find((l) => l.includes('Short fee changes that went back'));
  assert.ok(line, 'no line for shortChanges');
  assert.match(line, /2 series shorter than the minimum run of 3 rows\. They are counted here only\. They are not findings and carry no money\. Renames are never counted here\./);
  assert.ok(!/claim|route|Seller Support/i.test(line.replace('carry no money', '')), 'the line touches claims');
});
test('no line when the series count is zero or the field is absent or malformed', () => {
  for (const b of [undefined, null, 'x', { series: 0 }, { series: -1 }, { series: 1.5 }, { series: '2' }]) assert.ok(!coverageLines({ coverage: { filesRead: 1, shortChanges: b } }, null).some((l) => l.includes('Short fee changes')), JSON.stringify(b));
});
test('adding shortChanges changes no finding, total or route file, and the line reaches report.md', async () => {
  const base = fixture({});
  const run = async (cov) => readZip((await buildBundle({ ...base.report, coverage: cov }, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const cov = { filesRead: 1, rowsRead: 5 };
  const a = await run(cov); const b = await run({ ...cov, shortChanges: sc });
  assert.deepEqual(a.map((e) => e.name), b.map((e) => e.name));
  const dec = (x, n) => new TextDecoder().decode(x.find((e) => e.name === n).bytes);
  for (const n of ['findings.csv', 'next-steps.csv']) assert.equal(dec(a, n), dec(b, n), `${n} changed`);
  assert.deepEqual(JSON.parse(dec(a, 'report.json')).totals, JSON.parse(dec(b, 'report.json')).totals);
  assert.ok(dec(b, 'report.md').includes('Short fee changes that went back'), 'the line is missing from report.md');
  assert.ok(!dec(a, 'report.md').includes('Short fee changes'), 'a line appeared with no field');
  // the only difference in report.md is the added line(s)
  const la = dec(a, 'report.md').split('\n'), lb = dec(b, 'report.md').split('\n');
  assert.deepEqual(lb.filter((l) => !l.includes('Short fee changes')), la, 'report.md changed beyond the count line');
});
