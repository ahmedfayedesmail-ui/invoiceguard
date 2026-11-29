// Workstream D: comparisonRows reads a per-file index built once, not every line of the file for every finding. The output must be
// identical to the scan it replaced (legacy-comparison.js is that scan, kept as the oracle), and the time must not grow with findings x rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonRows as legacy } from './legacy-comparison.js';
import { comparisonRows } from '../../src/report/comparison.js';
import { SourceBook } from '../../src/report/sources.js';

const HDR = ['settlement-id', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date', 'order-item-code', 'sku', 'quantity-purchased'];
let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const pick = (a) => a[rnd(a.length)];
const day = (k) => `2026-09-${String(1 + (k % 28)).padStart(2, '0')}`;

function randomFile(rows, skus) {
  const L = [HDR.join('\t')];
  for (let i = 0; i < rows; i++) {
    const q = pick(['1', '2', '3', '', '0', 'x']);
    L.push([`S${rnd(3)}`, `O${rnd(rows / 2 + 1)}`, pick(['ItemFees', 'ItemPrice']), pick(['FBAPerUnitFulfillmentFee', 'Principal', 'Commission', 'Tax']), pick(['-3.10', '-6.20', '-9.30', '12.00', '-1.5', '', 'bad']), day(rnd(40)), `I${rnd(4)}`, pick(skus.concat([''])), q].join('\t'));
  }
  return L.join('\n') + (rnd(2) ? '\n' : '');
}

function findingsFor(book, skus, rows) {
  const out = [];
  for (const sku of skus) {
    const refs = []; for (let k = 0; k < 4; k++) refs.push({ source: 'settlement', file: 0, line: 2 + rnd(rows - 1) });
    out.push({ finding: { rule: 'D1', sku, feeLine: 'FBAPerUnitFulfillmentFee', firstDay: day(15 + rnd(10)), baselinePerUnit: pick([3.1, 3.10, 6.2, 9.3, 1.5, 7]), refundRows: [{ file: 0, line: 2 + rnd(rows - 1) }], refundRowsTotal: 3 }, refs });
    out.push({ finding: { rule: 'D4', sku, refs: [] }, refs });
    out.push({ finding: { rule: 'D5', sku, firstDay: day(15 + rnd(10)), baselineRatePct: pick([15, 10, 8, 20]) }, refs });
    out.push({ finding: { rule: 'D3', sku }, refs });
  }
  return out;
}

test('the indexed comparisonRows equals the legacy scan over many random files', () => {
  let nonEmpty = 0, compared = 0;
  for (let t = 0; t < 40; t++) {
    const rows = 20 + rnd(200);
    const skus = Array.from({ length: 2 + rnd(6) }, (_, i) => `SKU${i}`);
    const sources = [{ source: 'settlement', fileName: 'a.txt', text: randomFile(rows, skus) }];
    if (rnd(2)) sources.push({ source: 'fee_preview', fileName: 'p.txt', text: ['sku\tfee', ...skus.flatMap((s) => [`${s}\t1`, `${s}\t2`])].join('\n') });
    if (rnd(3) === 0) sources.push({ source: 'settlement', fileName: 'b.txt', text: randomFile(rows, skus) });
    const book = new SourceBook(sources);
    for (const { finding, refs } of findingsFor(book, skus, rows)) {
      const nrefs = refs.map((r) => ({ ...r, fileName: 'a.txt' }));
      const a = legacy(finding, book, nrefs); const b = comparisonRows(finding, book, nrefs);
      assert.deepEqual(b, a, `file ${t}, ${finding.rule}, ${finding.sku}`);
      compared++; if (a.rows.length) nonEmpty++;
    }
  }
  assert.ok(compared > 500 && nonEmpty > 50, `vacuity guard: ${nonEmpty} of ${compared} comparisons found rows`);
});

test('time: 1500 findings over a 100k-row file stay within a fixed ceiling', () => {
  const rows = 100000; const skus = Array.from({ length: 1500 }, (_, i) => `K${i}`);
  const L = [HDR.join('\t')];
  for (let i = 0; i < rows; i++) L.push(['S', `O${i}`, 'ItemFees', 'FBAPerUnitFulfillmentFee', '-3.10', day(i), `I${i}`, skus[i % skus.length], '1'].join('\t'));
  const book = new SourceBook([{ source: 'settlement', fileName: 'a.txt', text: L.join('\n') }]);
  const t0 = performance.now(); let n = 0;
  for (const sku of skus) n += comparisonRows({ rule: 'D1', sku, feeLine: 'FBAPerUnitFulfillmentFee', firstDay: '2026-09-20', baselinePerUnit: 3.1 }, book, [{ source: 'settlement', file: 0, fileName: 'a.txt', line: 2 }]).rows.length;
  const ms = performance.now() - t0;
  assert.ok(n > 1000, `vacuity guard: ${n} rows found`);
  assert.ok(ms < 3000, `${ms.toFixed(0)} ms`);
});

test('order items whose ids would collide if joined by a separator stay apart (NUL inside a cell)', () => {
  const row = (o, it, q) => [ 'S', o, 'ItemFees', 'FBAPerUnitFulfillmentFee', '-3.10', '2026-09-20', it, 'K1', q ].join('\t');
  const text = [HDR.join('\t'), row('a', 'b\u0000c', ''), row('a\u0000b', 'c', '2')].join('\n');
  const book = new SourceBook([{ source: 'settlement', fileName: 'a.txt', text }]);
  const finding = { rule: 'D1', sku: 'K1', feeLine: 'FBAPerUnitFulfillmentFee', firstDay: '2026-09-25', baselinePerUnit: 3.1 };
  const refs = [{ source: 'settlement', file: 0, fileName: 'a.txt', line: 2 }];
  const a = legacy(finding, book, refs); const b = comparisonRows(finding, book, refs);
  assert.ok(a.gaps.some((g) => /no quantity/.test(g)), 'vacuity guard: the oracle reports the missing quantity');
  assert.ok(!a.rows.some((r) => r.role === 'quantity'));
  assert.deepEqual(b, a);
});
