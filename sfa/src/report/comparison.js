// Comparison rows (red team #10). A finding's `refs` are the rows at the new level. Money that is a
// DIFFERENCE also depends on rows the refs do not list: the earlier level it is measured against,
// the line that supplies a quantity, and the reversals netted off. Amazon cannot verify a step from
// rows that show only one side of it, so the evidence includes those rows and marks each one.
//
// Everything here is read from the seller's own files. Nothing is computed that the finding did not
// state: a baseline row is shown only when its own cells reproduce the earlier level the finding
// declares. When a row the money depends on cannot be found, `gaps` says so and `complete` is false,
// and the submission checklist must not call the evidence complete.
import { lineAt, numOrNull, neutralFileName } from './sources.js';
import { nounFor } from './text.js';

export const ROLE = {
  CITED: 'cited',
  BASELINE: 'baseline',
  QUANTITY: 'quantity',
  REVERSAL: 'reversal',
  FEE_BASIS: 'fee_basis',
  PREVIEW: 'fee_preview_baseline',
};
export const ROLE_TEXT = {
  cited: 'a row the finding is built from (the new level)',
  baseline: 'a row at the earlier level the difference is measured against',
  quantity: 'the row that supplies the quantity for a cited row',
  reversal: 'a refund or reversal on the same order item that was netted off the amount',
  fee_basis: 'an FBA fee line the surcharge percentage is applied to',
  fee_preview_baseline: 'the Fee Preview line the charge is compared with',
};

const MAX_BASELINE = 10;
const MAX_BASIS = 100;

function table(src) {
  const header = (src.lines[0] ?? '').split('\t').map((h) => h.trim());
  const ix = (n) => header.indexOf(n);
  return { header, ix, tabular: (src.lines[0] ?? '').includes('\t') };
}
// One index per source file, built once and reused by every finding: the line numbers of each SKU, and the first line with a quantity
// for each order item. Without it each finding re-split and scanned every line of the file (findings x rows).
const INDEX = new WeakMap();
function indexFor(src) {
  let e = INDEX.get(src);
  if (!e) { e = { sku: new Map(), qty: new Map() }; INDEX.set(src, e); }
  return e;
}
/** Ascending 1-based-minus-one line positions (i, as in src.lines[i]) whose cell `col` equals each value. */
function skuLines(src, iSku) {
  const e = indexFor(src);
  let m = e.sku.get(iSku);
  if (!m) {
    m = new Map();
    for (let i = 1; i < src.lines.length; i++) {
      const v = src.lines[i].split('\t')[iSku] ?? '';
      const a = m.get(v); if (a) a.push(i); else m.set(v, [i]);
    }
    e.sku.set(iSku, m);
  }
  return m;
}
/** The first line (ascending) of the same order item that carries a numeric quantity, or 0. */
function qtyLine(src, t, ord, item) {
  const e = indexFor(src);
  let m = e.qty.get('q');
  if (!m) {
    m = new Map();
    const iO = t.ix('order-id'), iI = t.ix('order-item-code'), iQ = t.ix('quantity-purchased');
    for (let i = 1; i < src.lines.length; i++) {
      const c = src.lines[i].split('\t');
      if (!numOrNull(cellOf(c, iQ))) continue;
      const k = JSON.stringify([cellOf(c, iO), cellOf(c, iI)]); // not a joined string: a cell can hold any character
      if (!m.has(k)) m.set(k, i + 1);
    }
    e.qty.set('q', m);
  }
  return m.get(JSON.stringify([ord, item])) ?? 0;
}
const cellOf = (cells, i) => (i < 0 ? '' : cells[i] ?? '');
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/** `rows`: [{ file, fileName, line, role }] not already cited. */
export function comparisonRows(finding, book, refs = []) {
  const out = { rows: [], gaps: [], complete: true, counts: {} };
  if (!book || !finding) return out;
  const cited = new Set(refs.map((r) => `${r.source}|${r.fileName ?? r.file}|${r.line}`));
  const seen = new Set(cited);
  const add = (src, line, role) => {
    const k = `${src.source}|${src.fileName}|${line}`;
    if (seen.has(k)) return false;
    seen.add(k);
    out.rows.push({ source: src.source, file: src.index, fileName: src.fileName, line, role });
    out.counts[role] = (out.counts[role] ?? 0) + 1;
    return true;
  };
  const gap = (t) => { out.gaps.push(t); out.complete = false; };
  const settlementOf = (r) => { const l = lineAt(book, r); return l.ok ? book.byName(l.fileName) : null; };
  const citedFiles = [...new Set(refs.filter((r) => r.source === 'settlement').map((r) => settlementOf(r)).filter(Boolean))];
  const rule = finding.rule;

  if ((rule === 'D1' || rule === 'D4' || rule === 'D5' || rule === 'D6') && !citedFiles.length) {
    gap('the cited rows could not be read, so the rows they are compared with cannot be shown');
    return out;
  }

  if (rule === 'D1') {
    const baseline = numOrNull(finding.baselinePerUnit);
    if (baseline == null || !finding.firstDay || !finding.sku || !finding.feeLine) { gap('the finding does not state the earlier level, date, SKU and fee type, so its baseline rows cannot be found'); return out; }
    let shown = 0;
    for (const src of citedFiles) {
      const t = table(src); const found = [];
      const [iSku, iDesc, iDay, iAmt, iQty] = ['sku', 'amount-description', 'posted-date', 'amount', 'quantity-purchased'].map(t.ix);
      if ([iSku, iDesc, iDay, iAmt, iQty].some((i) => i < 0)) { gap(`${neutralFileName(src.source, src.index, src.fileName)} lacks a column needed to find the earlier rows (sku, amount-description, posted-date, amount or quantity-purchased)`); continue; }
      for (const i of skuLines(src, iSku).get(finding.sku) ?? []) {
        const c = src.lines[i].split('\t');
        if (cellOf(c, iSku) !== finding.sku || cellOf(c, iDesc) !== finding.feeLine) continue;
        if (!(cellOf(c, iDay) < finding.firstDay)) continue;
        const a = numOrNull(cellOf(c, iAmt)); const q = numOrNull(cellOf(c, iQty));
        if (a == null || !q) continue;
        if (Math.abs(round(-a / q, 2) - round(baseline, 2)) > 0.0051) continue;
        found.push(i + 1);
      }
      for (const line of found.slice(-MAX_BASELINE)) { if (add(src, line, ROLE.BASELINE)) shown++; }
    }
    if (!shown) gap(`no earlier row for ${finding.sku} / ${finding.feeLine} reproduces the stated earlier level of ${baseline}, so the baseline is not shown`);
  }

  if (rule === 'D5') {
    const rate = numOrNull(finding.baselineRatePct);
    if (rate == null || !finding.firstDay || !finding.sku) { gap('the finding does not state the earlier rate, date and SKU, so its baseline rows cannot be found'); return out; }
    let shown = 0;
    for (const src of citedFiles) {
      const t = table(src);
      const [iSku, iDesc, iDay, iAmt, iOrd, iItem] = ['sku', 'amount-description', 'posted-date', 'amount', 'order-id', 'order-item-code'].map(t.ix);
      if ([iSku, iDesc, iDay, iAmt, iOrd].some((i) => i < 0)) { gap(`${neutralFileName(src.source, src.index, src.fileName)} lacks a column needed to find the earlier rows`); continue; }
      const groups = new Map();
      for (const i of skuLines(src, iSku).get(finding.sku) ?? []) {
        const c = src.lines[i].split('\t');
        if (cellOf(c, iSku) !== finding.sku || !(cellOf(c, iDay) < finding.firstDay)) continue;
        const d = cellOf(c, iDesc); if (d !== 'Principal' && d !== 'Commission') continue;
        const k = `${cellOf(c, iOrd)}|${cellOf(c, iItem)}`;
        if (!groups.has(k)) groups.set(k, { price: 0, comm: 0, lines: [] });
        const g = groups.get(k); const a = numOrNull(cellOf(c, iAmt)); if (a == null) continue;
        if (d === 'Principal' && a > 0) g.price += a; if (d === 'Commission' && a < 0) g.comm += -a;
        g.lines.push(i + 1);
      }
      const ok = [...groups.values()].filter((g) => g.price > 0 && g.comm > 0 && Math.abs(g.comm / g.price * 100 - rate) <= 0.05);
      for (const g of ok.slice(-MAX_BASELINE)) for (const line of g.lines) { if (add(src, line, ROLE.BASELINE)) shown++; }
    }
    if (!shown) gap(`no earlier order line for ${finding.sku} shows the stated earlier rate of ${rate}%, so the baseline is not shown`);
  }

  if (rule === 'D4' || rule === 'D3' || rule === 'D9') {
    const previews = book.entries.filter((e) => e.source === 'fee_preview');
    let shown = 0;
    for (const src of previews) {
      const t = table(src); const iSku = t.ix('sku');
      if (iSku < 0) continue;
      for (const i of skuLines(src, iSku).get(finding.sku) ?? []) if (add(src, i + 1, ROLE.PREVIEW)) shown++;
    }
    if (!shown && rule === 'D4') gap('the Fee Preview line this charge is compared with is not in the bundle');
  }

  // Quantity: a cited fee row with no quantity of its own takes it from the line of the same order item.
  if (rule === 'D1' || rule === 'D4') {
    for (const r of refs) {
      const l = lineAt(book, r); if (!l.ok || !l.tabular) continue;
      const h = l.header; const iQ = h.indexOf('quantity-purchased');
      if (iQ < 0 || numOrNull(l.cells[iQ])) continue;
      const src = book.byName(l.fileName); const t = table(src);
      const key = [t.ix('order-id'), t.ix('order-item-code')].map((i) => cellOf(l.cells, i));
      let hit = 0;
      const q = qtyLine(src, t, key[0], key[1]);
      if (q) { add(src, q, ROLE.QUANTITY); hit++; }
      if (!hit) gap(`${neutralFileName(src.source, src.index, src.fileName)} line ${l.line} has no quantity and no other line of that order item supplies one`);
    }
  }

  // Refunds and fee reversals on the cited order items: the engine states the rows (refundRows, reversalRows) and their totals.
  // No transaction type is read here. A list the engine capped is said to be capped, with the total, never shown as if it were whole.
  if (rule === 'D1' || rule === 'D4') {
    const stated = [['refund', finding.refundRows, finding.refundRowsTotal], ['fee reversal', finding.reversalRows, finding.reversalRowsTotal]];
    for (const [what, list, total] of stated) {
      const rows = Array.isArray(list) ? list : [];
      for (const q of rows) {
        const src = book.resolve('settlement', q.file);
        if (src && Number.isInteger(q.line)) add(src, q.line, ROLE.REVERSAL);
      }
      const all = Number.isInteger(total) ? total : rows.length;
      if (all > rows.length) gap(`there are ${all} ${what} ${nounFor(all, 'row')} on the cited order items; only the first ${rows.length} ${rows.length === 1 ? 'is' : 'are'} listed`);
    }
  }

  if (rule === 'D6') {
    // The fee-basis rows are the ones the engine states (basisRows); the file is not searched for them.
    const rows = Array.isArray(finding.basisRows) ? finding.basisRows : [];
    let n = 0;
    for (const q of rows) {
      if (n >= MAX_BASIS) break;
      const src = book.resolve('settlement', q.file);
      if (src && Number.isInteger(q.line) && add(src, q.line, ROLE.FEE_BASIS)) n++;
    }
    const all = Number.isInteger(finding.basisRowsTotal) ? finding.basisRowsTotal : rows.length;
    if (!n) gap('the engine states no fee line for the surcharge base');
    else if (finding.basisRowsTruncated === true || all > n) gap(`there are ${all} fee ${nounFor(all, 'row')} the surcharge is applied to; only the first ${n} ${n === 1 ? 'is' : 'are'} listed`);
  }
  return out;
}
