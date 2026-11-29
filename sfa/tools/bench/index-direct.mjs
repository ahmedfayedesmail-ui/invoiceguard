// Direct differential of comparisonRows between two trees: node index-direct.mjs <rootOld> <rootNew>. Prints cases where the output differs. Synthetic.
const [oldRoot, newRoot] = process.argv.slice(2);
const load = async (r) => ({ c: await import(r + '/src/report/comparison.js'), s: await import(r + '/src/report/sources.js') });
const A = await load(oldRoot), B = await load(newRoot);
const HDR = ['sku', 'amount-description', 'posted-date', 'amount', 'quantity-purchased', 'order-id', 'order-item-code'].join('\t');
const row = (sku, desc, day, amt, qty, ord, item) => [sku, desc, day, amt, qty, ord, item].join('\t');
const settle = (rows) => [HDR, ...rows].join('\n');
const run = (M, finding, entries, refs) => { try { return JSON.stringify(M.c.comparisonRows(finding, new M.s.SourceBook(entries), refs)); } catch (e) { return 'THROW ' + e.message.slice(0, 80); } };
const cases = [];
// 1. empty-SKU finding against a Fee Preview with blank and short lines
const prev = ['sku\tfnsku\tx', 'A\tF1\t1', '\tF2\t2', 'B', '', 'C\tF3\t3', ''].join('\n');
cases.push(['D4 empty sku vs fee preview with blank/short lines', { rule: 'D4', sku: '' }, [{ source: 'settlement', fileName: 's0', text: settle([row('A', 'FBA', '2026-09-01', '-3', '1', 'o1', 'i1')]) }, { source: 'fee_preview', fileName: 'p0', text: prev }], [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }]]);
cases.push(['D4 normal sku vs same preview', { rule: 'D4', sku: 'A' }, [{ source: 'settlement', fileName: 's0', text: settle([row('A', 'FBA', '2026-09-01', '-3', '1', 'o1', 'i1')]) }, { source: 'fee_preview', fileName: 'p0', text: prev }], [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }]]);
cases.push(['D3 empty sku vs preview', { rule: 'D3', sku: '' }, [{ source: 'settlement', fileName: 's0', text: settle([row('A', 'FBA', '2026-09-01', '-3', '1', 'o1', 'i1')]) }, { source: 'fee_preview', fileName: 'p0', text: prev }], [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }]]);
// 2. NUL collision in the quantity lookup: cited line (order 'a\0b', item 'c' has no qty); another line (order 'a', item 'b\0c') has a qty
const nul = settle([row('K', 'FBAPerUnitFulfillmentFee', '2026-09-02', '-5', '', 'a\u0000b', 'c'), row('K', 'FBAPerUnitFulfillmentFee', '2026-09-01', '-4', '2', 'a', 'b\u0000c'), row('K', 'FBAPerUnitFulfillmentFee', '2026-09-01', '-4', '', 'a\u0000b', 'c')]);
cases.push(['D1 qty lookup, NUL-in-key collision', { rule: 'D1', sku: 'K', feeLine: 'FBAPerUnitFulfillmentFee', firstDay: '2026-09-02', baselinePerUnit: 4 }, [{ source: 'settlement', fileName: 's0', text: nul }], [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }]]);
// 3. D1 with empty order id and item, qty on another row of the same blank key
const blank = settle([row('K', 'FBAPerUnitFulfillmentFee', '2026-09-03', '-5', '', '', ''), row('K', 'FBAPerUnitFulfillmentFee', '2026-09-01', '-4', '2', '', ''), row('K', 'FBAPerUnitFulfillmentFee', '2026-09-01', '-4', '', '', '')]);
cases.push(['D1 blank order id and item', { rule: 'D1', sku: 'K', feeLine: 'FBAPerUnitFulfillmentFee', firstDay: '2026-09-02', baselinePerUnit: 4 }, [{ source: 'settlement', fileName: 's0', text: blank }], [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }]]);
// 4. quantity "0" and "00" and " 2 " and "2,5"
const q = settle([row('K', 'FBAPerUnitFulfillmentFee', '2026-09-03', '-5', '', 'o', 'i'), row('K', 'FBAPerUnitFulfillmentFee', '2026-09-01', '-4', '0', 'o', 'i'), row('K', 'FBAPerUnitFulfillmentFee', '2026-09-01', '-4', ' 2 ', 'o', 'i'), row('K', 'FBAPerUnitFulfillmentFee', '2026-09-01', '-4', '3', 'o', 'i')]);
cases.push(['D1 qty cell variants (0, spaced, valid)', { rule: 'D1', sku: 'K', feeLine: 'FBAPerUnitFulfillmentFee', firstDay: '2026-09-02', baselinePerUnit: 4 }, [{ source: 'settlement', fileName: 's0', text: q }], [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }]]);
// 5. D5 (Principal / Commission baseline rows) with a sku that has short lines and duplicates
const d5 = settle([row('K', 'Principal', '2026-09-03', '20', '1', 'o9', 'i9'), row('K', 'Principal', '2026-09-01', '20', '1', 'o1', 'i1'), row('K', 'Commission', '2026-09-01', '-3', '1', 'o1', 'i1'), 'K\tPrincipal', 'K', '', row('K', 'Commission', '2026-09-01', '-3', '1', 'o2', 'i2')]);
cases.push(['D5 baseline rows with short lines', { rule: 'D5', sku: 'K', firstDay: '2026-09-02', baselineRate: 0.15 }, [{ source: 'settlement', fileName: 's0', text: d5 }], [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }]]);
// 6. same book object reused with the SAME entry text mutated between calls (cache staleness)
let bad = 0;
for (const [name, f, entries, refs] of cases) { const a = run(A, f, entries, refs), b = run(B, f, entries, refs); const same = a === b; if (!same) bad++; console.log((same ? 'same ' : 'DIFF ') + name); if (!same) { console.log('  old:', a.slice(0, 400)); console.log('  new:', b.slice(0, 400)); } }
// staleness: one SourceBook, two calls, lines mutated in between
for (const [tag, M] of [['old', A], ['new', B]]) {
  const book = new M.s.SourceBook([{ source: 'settlement', fileName: 's0', text: q }]); const f = { rule: 'D1', sku: 'K', feeLine: 'FBAPerUnitFulfillmentFee', firstDay: '2026-09-02', baselinePerUnit: 4 }; const refs = [{ source: 'settlement', fileName: 's0', file: 0, line: 2 }];
  const r1 = JSON.stringify(M.c.comparisonRows(f, book, refs)); const e = book.entries[0]; if (Array.isArray(e.lines)) e.lines[2] = e.lines[2].replace('\tK\t', '\tZ\t').replace(/^K/, 'Z'); const r2 = JSON.stringify(M.c.comparisonRows(f, book, refs)); globalThis['stale_' + tag] = r1 === r2;
}
console.log(globalThis.stale_old === globalThis.stale_new ? 'same staleness behaviour after in-place mutation of book lines' : 'DIFF in-place mutation of book lines: old sees the change=' + !globalThis.stale_old + ', new sees it=' + !globalThis.stale_new);
console.log(bad ? bad + ' case(s) differ' : 'all direct cases identical');
