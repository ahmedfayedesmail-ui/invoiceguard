// Reviewer attack tests (RV1). SYNTHETIC data. Direct on the builder's API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settlementChecks } from '../../src/report/settlement-check.js';
import { file, sale } from './gen.js';

const two = () => {
  const a = file({ id: '111', total: '10.00', rows: [sale(1, '10.00')] });
  const b = file({ id: '222', total: '5.00', rows: [sale(2, '5.00')] }).split('\n').slice(1).join('\n');
  return { a, b };
};
test('RV1-1 one unreadable line in a two-settlement file counts once across the cards, not once per card', async () => {
  const { a, b } = two();
  const long = a.split('\n')[1].split('\t').concat(['x', 'y']).join('\t') + '\n';
  const cs = await settlementChecks({ files: [{ text: a + b + long }] });
  assert.equal(cs.length, 2);
  assert.equal(cs.reduce((s, c) => s + c.headline.linesNeedingHuman, 0), 1);
});
test('RV1-2 a blank total cell is reported as "no total", not as an unreadable number', async () => {
  const [c] = await settlementChecks({ files: [{ text: file({ total: '', rows: [sale(1, '10.00')] }) }] });
  assert.equal(c.ties.status, 'unknown');
  assert.doesNotMatch(c.ties.reason, /could not be read as a number/);
  assert.match(c.ties.reason, /no total/i);
});
test('RV1-3 a non-numeric total is still reported as unreadable', async () => {
  const [c] = await settlementChecks({ files: [{ text: file({ total: 'n/a', rows: [sale(1, '10.00')] }) }] });
  assert.match(c.ties.reason, /could not be read as a number/);
});

import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/index.js';
test('RV1-4 a one-cent difference between lines and stated total is "no", never "yes"', async () => {
  for (const total of ['10.01', '9.99']) {
    const [c] = await settlementChecks({ files: [{ text: file({ total, rows: [sale(1, '10.00')] }) }] });
    assert.equal(c.ties.status, 'no', total);
    assert.equal(Math.abs(c.ties.diffMinor), 1);
  }
});
test('RV1-5 with findings, N is the count of distinct cited lines (no line counted for both a finding and another check)', async () => {
  const g = generate({ seed: 3, periodDays: 28, days: 28, currency: 'EUR', faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 8, newFee: 1100 }, { kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] });
  const report = runAudit({ settlements: g.files });
  const [c] = await settlementChecks({ files: g.files.map((text, index) => ({ index, text })), report });
  const cited = new Set();
  for (const f of report.findings) for (const r of f.refs ?? []) if ((r.source ?? 'settlement') === 'settlement') cited.add(r.line);
  assert.equal(c.headline.linesNeedingHuman, c.fileLevel.linesNotRead + c.needsHumanLinesTotal);
  assert.equal(c.needsHumanLinesTotal, cited.size);
  assert.equal(new Set(c.needsHumanLines.map((l) => l.line)).size, c.needsHumanLines.length);
});
test('RV1-6 a second settlement with the same lines does not make the first card change', async () => {
  const a = file({ id: '111', total: '10.00', rows: [sale(1, '10.00')] });
  const [solo] = await settlementChecks({ files: [{ text: a }] });
  const b = file({ id: '222', total: '7.00', rows: [sale(2, '7.00')] }).split('\n').slice(1).join('\n');
  const [first] = await settlementChecks({ files: [{ text: a + b }] });
  assert.deepEqual(first.categories, solo.categories);
  assert.equal(first.ties.status, solo.ties.status);
});

test('RV1-7 a copy that differs only in line endings/BOM/trailing newlines is the same file: counted once, not "different contents"', async () => {
  const a = file({ id: '111', total: '10.00', rows: [sale(1, '10.00')] });
  for (const copy of [a.replace(/\n/g, '\r\n'), '\uFEFF' + a, a + '\n\n']) {
    const cs = await settlementChecks({ files: [{ index: 0, text: a }, { index: 1, text: copy }] });
    assert.equal(cs.filter((c) => c.countInTotals !== false).length, 1);
    assert.equal(cs[0].status, 'nothing_found');
    assert.equal(cs[1].status, 'duplicate_file');
  }
});
test('RV1-8 same id, truly different contents: neither counted in totals, both need a human, N never 0', async () => {
  const a = file({ id: '111', total: '10.00', rows: [sale(1, '10.00')] });
  const b = file({ id: '111', total: '12.00', rows: [sale(1, '12.00')] });
  const cs = await settlementChecks({ files: [{ index: 0, text: a }, { index: 1, text: b }, { index: 2, text: a }] });
  const live = cs.filter((c) => c.status !== 'duplicate_file');
  assert.equal(live.length, 2);
  for (const c of live) { assert.equal(c.countInTotals, false); assert.ok(c.headline.linesNeedingHuman >= 1); assert.equal(c.status, 'needs_review'); }
});
