// Workstream D: red-team findings 9, 10 and 19. Synthetic data only.
//  9  evidence amounts are the seller's bytes, negative ones included.
//  10 evidence holds every row the money depends on, baseline marked.
//  19 findings in different currencies are never one ordered list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceCsv, caseText, buildBundle, readZip, findingsCsv, reportMarkdown, submissionChecklist, nextStep } from '../../src/report/index.js';
import { comparisonRows } from '../../src/report/comparison.js';
import { refsOf } from '../../src/report/sources.js';
import { parseCsv } from '../../src/report/csv.js';
import { numOrNull } from '../../src/report/sources.js';
import { fixture, evidenceBlocks, findingWith, GEN_AT } from './d-helpers.js';

const { report, book, sources } = fixture({ marketplace: 'Amazon.com (SYNTHETIC)' });

test('9: every numeric cell of every evidence file equals the source cell byte for byte, negatives included', () => {
  let numeric = 0; let negative = 0;
  for (const f of report.findings) {
    for (const b of evidenceBlocks(evidenceCsv(f, book))) {
      const names = b.header.slice(3);
      b.rows.forEach((row) => {
        const src = book.byName(row[1]);
        if (!src) return;
        const head = src.lines[0].split('\t').map((h) => h.trim());
        const cells = src.lines[Number(row[2]) - 1].split('\t');
        names.forEach((h, k) => {
          const want = cells[head.indexOf(h)] ?? '';
          const got = row[3 + k] ?? '';
          if (numOrNull(want) != null) { numeric++; if (want.trim().startsWith('-')) negative++; assert.equal(got, want, `${f.id} ${h}: "${got}" is not the source "${want}"`); }
        });
      });
    }
  }
  assert.ok(numeric > 100 && negative > 20, `too few numeric cells checked: ${numeric}/${negative}`);
});

test('9: a number written in any accepted shape is never prefixed; text that could be a formula still is', async () => {
  const { csvCell } = await import('../../src/report/text.js');
  for (const v of ['-3.50', '-3,50', '(3.50)', '3.50-', '+5', '-0.01', '-1234.56']) assert.equal(csvCell(v).replace(/^"|"$/g, ''), v, v);
  for (const v of ['=SUM(A1)', '@cmd', '-1+1', '+1+1', '-']) assert.ok(csvCell(v).startsWith("'"), v);
});

const cellsOf = (b, i) => Object.fromEntries(b.header.slice(3).map((h, k) => [h, b.rows[i][3 + k]]));

test('10: a D1 finding\'s evidence holds the earlier-level rows, marked, and they show the earlier level', () => {
  const f = findingWith(report, 'D1');
  const blocks = evidenceBlocks(evidenceCsv(f, book));
  const b = blocks[0];
  const roles = new Set(b.roles);
  assert.ok(roles.has('cited') && roles.has('baseline'), [...roles].join(','));
  const baseline = b.roles.map((r, i) => (r === 'baseline' ? i : -1)).filter((i) => i >= 0);
  assert.ok(baseline.length >= 3, 'several earlier rows, not one');
  for (const i of baseline) {
    const c = cellsOf(b, i);
    assert.equal(c.sku, f.sku);
    assert.equal(c['amount-description'], f.feeLine);
    assert.ok(c['posted-date'] < f.firstDay, 'a baseline row is earlier than the step');
    assert.ok(Math.abs(-numOrNull(c.amount) / numOrNull(c['quantity-purchased']) - f.baselinePerUnit) < 0.006, 'and shows the earlier level');
  }
  for (let i = 0; i < b.rows.length; i++) if (b.roles[i] === 'cited') assert.ok(cellsOf(b, i)['posted-date'] >= f.firstDay);
});

test('10: the fee money rebuilds from the evidence file alone: cited rows, the earlier level and the marked reversals', () => {
  const f = findingWith(report, 'D1');
  const b = evidenceBlocks(evidenceCsv(f, book))[0];
  let gross = 0; let reversals = 0; let nRev = 0;
  const qtyOfItem = new Map();
  b.rows.forEach((_, i) => { const c = cellsOf(b, i); if (b.roles[i] === 'cited') qtyOfItem.set(c['order-item-code'], numOrNull(c['quantity-purchased'])); });
  b.rows.forEach((_, i) => {
    const c = cellsOf(b, i);
    if (b.roles[i] === 'cited') { const q = numOrNull(c['quantity-purchased']); gross += q * (-numOrNull(c.amount) / q - f.baselinePerUnit); }
    if (b.roles[i] === 'reversal' && c['amount-description'] === f.feeLine) { const q = qtyOfItem.get(c['order-item-code']); assert.ok(q > 0, 'the reversed order item is one of the cited rows'); reversals += numOrNull(c.amount) - q * f.baselinePerUnit; nRev++; }
  });
  assert.ok(nRev > 0, 'the reversals the money was netted by are in the evidence');
  assert.equal(Math.round((gross - reversals) * 100) / 100, f.money);
});

test('10: a D5 finding\'s evidence holds earlier order lines at the earlier rate', () => {
  const f = findingWith(report, 'D5');
  const b = evidenceBlocks(evidenceCsv(f, book))[0];
  const rows = b.rows.map((_, i) => ({ role: b.roles[i], ...cellsOf(b, i) }));
  const base = rows.filter((r) => r.role === 'baseline');
  assert.ok(base.length >= 2, 'earlier Principal and Commission rows are present');
  const byOrder = new Map();
  for (const r of base) { const k = r['order-id']; const g = byOrder.get(k) ?? { p: 0, c: 0 }; if (r['amount-description'] === 'Principal') g.p += numOrNull(r.amount); if (r['amount-description'] === 'Commission') g.c += -numOrNull(r.amount); byOrder.set(k, g); }
  for (const g of byOrder.values()) assert.ok(Math.abs(g.c / g.p * 100 - f.baselineRatePct) < 0.06);
});

test('10: when the earlier level cannot be shown the evidence says so and no row item reads present', () => {
  const f = { ...findingWith(report, 'D1'), firstDay: '2020-01-01' };
  const cmp = comparisonRows(f, book, refsOf(f, book));
  assert.equal(cmp.complete, false);
  assert.ok(cmp.gaps.some((g) => /baseline is not shown/.test(g)));
  const text = caseText(report, f, book, { rank: 1 });
  assert.match(text, /Rows missing from this evidence/);
  const sub = submissionChecklist({ ...f, rule: 'D5', checklistId: 'us-referral-fee-overcharge' }, { rank: 1, book });
  assert.ok(sub.requirements.filter((r) => r.kind === 'required').every((r) => r.status !== 'present' || r.requirement), 'sanity');
  const rows = sub.requirements.filter((r) => /transactions concerned|date of each transaction/i.test(r.requirement));
  assert.ok(rows.length >= 1 && rows.every((r) => r.status === 'missing' || r.status === 'action_required'), 'nothing reads as done while half the claim is shown: ' + rows.map((r) => r.status).join(','));
});

test('10: the bundle evidence file carries the evidence_role column and the case text explains it', async () => {
  const b = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const files = Object.fromEntries(readZip(b.zip).map((e) => [e.name, new TextDecoder().decode(e.bytes)]));
  const i = report.findings.findIndex((f) => f.rule === 'D1');
  const name = Object.keys(files).filter((n) => /^evidence-\d+\.csv$/.test(n)).find((n) => files[n].includes('baseline'));
  assert.ok(name, 'an evidence file has baseline rows');
  assert.ok(files[name].split('\n')[0].endsWith(',evidence_role'));
  const caseName = name.replace('evidence-', 'case-text-').replace('.csv', '.txt');
  assert.match(files[caseName], /evidence_role/);
  assert.ok(i >= 0);
});

test('19: findings in different currencies are grouped by currency, never ranked across them', async () => {
  const mk = (id, currency, money) => ({ id, rule: 'D7', kind: 'unclassified_lines', sku: null, firstDay: '2026-10-01', currency, units: null, orders: null, money, netAmount: -money, title: id, formula: 'sum of 1 line(s)', confidence: 'listing only', refs: [], refsTotal: 0, refsTruncated: false, doesNotProve: 'x', assumptions: [], claimable: false });
  const rep = { ...report, findings: [mk('jpy', 'JPY', 300), mk('eur', 'EUR', 3), mk('gbp', 'GBP', 1.98), mk('eur2', 'EUR', 2)] };
  const csv = parseCsv(findingsCsv(rep, {}));
  const head = csv[0]; const rows = csv.slice(1).filter((r) => r[head.indexOf('rule')] === 'D7');
  const cur = rows.map((r) => r[head.indexOf('currency')]);
  assert.deepEqual(cur, ['EUR', 'EUR', 'GBP', 'JPY'], 'currencies stay together');
  assert.deepEqual(rows.map((r) => r[head.indexOf('rank_in_currency')]), ['1', '2', '1', '1']);
  // The reference is the position in the list this report prints, so it follows the currency grouping: the first printed row is "finding 1",
  // and the heading numbered 1 in report.md is the same finding. A client can go from a row to its section by that number.
  assert.deepEqual(rows.map((r) => [r[head.indexOf('currency')], r[head.indexOf('finding_id')]]),
    [['EUR', 'finding 1'], ['EUR', 'finding 2'], ['GBP', 'finding 3'], ['JPY', 'finding 4']], 'each row carries its position in the listed order');
  const md = reportMarkdown(rep, {});
  const heads = [...md.matchAll(/^### (\d+)\. /gm)].map((m) => +m[1]);
  assert.deepEqual(heads, [1, 2, 3, 4], 'report.md numbers the same list in the same order, one section per row');
  assert.match(md, /never compared or added/);
});
