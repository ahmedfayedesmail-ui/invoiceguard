// Declared dimensions file (SFA's own format, not an Amazon report): sku, longest, median, shortest, dimUnit, weight, weightUnit. Tab or comma.
// Quote-aware. Rows with more cells than the header are counted and not read. Unreadable numbers become null and are counted.
import { readTable } from './reader.js';
import { parseLoose } from './numbers.js';
export const DECLARED_COLUMNS = ['sku', 'longest', 'median', 'shortest', 'dimunit', 'weight', 'weightunit'];
const k = (h) => String(h ?? '').replace(/^\uFEFF/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function parseDeclared(text, opts = {}) {
  if (typeof text !== 'string' || !text.trim()) return null;
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r\n|\n|\r/, 1)[0];
  const delimiter = first.includes('\t') ? '\t' : ',';
  const t = readTable(text, { delimiter }); const head = t.records[0].cells.map(k);
  if (!head.includes('sku')) return null;
  const ix = (n) => head.indexOf(n); const fileIx = Number.isInteger(opts.file) ? opts.file : 0; const fileName = opts.fileName || '';
  const rows = []; let longLine = 0, unreadableNumbers = 0;
  for (let i = 1; i < t.records.length && rows.length < 5000; i++) {
    const r = t.records[i]; if (!r.raw.trim()) continue;
    if (r.cells.length > head.length) { longLine++; continue; }
    const g = (n) => (ix(n) < 0 ? '' : (r.cells[ix(n)] ?? '').trim());
    const num = (n) => { const v = g(n); if (v === '') return null; const x = parseLoose(v); if (x === null) unreadableNumbers++; return x; };
    rows.push({ source: 'declared', file: fileIx, fileName, line: r.line, sku: g('sku'), longest: num('longest'), median: num('median'), shortest: num('shortest'), dimUnit: g('dimunit').toLowerCase(), weight: num('weight'), weightUnit: g('weightunit').toLowerCase() });
  }
  Object.defineProperty(rows, 'stats', { value: { longLine, unreadableNumbers }, enumerable: false });
  return rows;
}
