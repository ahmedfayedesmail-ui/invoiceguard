// derive/fee-lines: currencies, marketplaces, FBA fee charge rows with quantity and reversal pool, per SKU+description series, rename notes.
import { classifyPair, classifyPairDetailed, HELD_UNKNOWN_VALUE } from '../../ingest/dictionary.js';
import { pl, vb, plainToken } from '../shared.js';
import { sumText } from '../../report/money.js';
// The engine classifies by exact observed (amount-type, amount-description) pairs from src/ingest/dictionary.js (case-insensitive). Anything else is 'unclassified' (listed by D7), never guessed by a prefix.
export const classify = (amountType, desc) => { const c = classifyPair(amountType, desc); return c === HELD_UNKNOWN_VALUE || c === 'observed_other' ? 'unclassified' : c; };

const RENAME_NOTES_PER_SKU_LIST = 20;
const cmpStr = (x, y) => { const a = String(x ?? ''), b = String(y ?? ''); return a < b ? -1 : a > b ? 1 : 0; };
const r2p = (v) => Math.round(v * 100) / 100;
// How many whole units a reversal credits at the line's per-unit fee: 0 when the amount is not a whole-unit
// multiple (within cent rounding), so partial/goodwill credits are never read as unit refunds.
const unitsRefunded = (amt, unit) => { if (!(unit > 0)) return 0; const k = Math.round(amt / unit); return k >= 1 && Math.abs(amt - k * unit) <= 0.01 * k + 0.01 ? k : 0; };
const amt = (rows) => { const by = {}; for (const x of rows) by[x.currency] = (by[x.currency] ?? 0) + x.amount; return Object.entries(by).map(([cur, v]) => `${sumText(v, cur)} ${cur}`).join(', ') || 'no amount'; };
export function deriveFeeLines(c) {
  const { p, health, all, files } = c;
  const curs = [...new Set(all.map((x) => x.currency).filter(Boolean))];
  if (curs.length > 1) health.notes.push('More than one currency in the files (' + curs.join(', ') + '). Each rule runs per currency; amounts are never added across currencies.');
  const mkts = [...new Set(all.map((x) => x.marketplace).filter(Boolean))];
  // sibling quantity for fee rows lacking their own
  const itemQty = new Map(); for (const x of all) if (classifyPair(x.amountType, x.desc) === 'item_price' && x.desc === 'Principal' && x.qty && x.orderId) itemQty.set(x.orderId + '|' + x.orderItemCode + '|' + x.currency, x.qty);
  let noQty = 0, noSku = 0;
  const charge = (x) => x.amount < 0 && !/refund|reversal/i.test(x.type);
  const rkey = (x) => [x.orderId, x.orderItemCode, x.sku, x.desc, x.currency].join('|');
  const refundPool = new Map(); // fee reversals (positive FBA fee lines on refund-type rows), by order line: [{ amt, qty|null }]
  // Refund lines (transaction type refund or reversal) of the same order item, so a finding can cite them as data.
  const refundRowsOf = new Map(); for (const x of all) if (/refund|reversal/i.test(String(x.type ?? '')) && x.orderId) { const k = [x.orderId, x.orderItemCode, x.currency].join('|'); if (!refundRowsOf.has(k)) refundRowsOf.set(k, []); refundRowsOf.get(k).push({ file: x.file, line: x.line, amount: x.amount, kind: 'refund', transactionType: x.type }); }
  const reversalRowsOf = new Map(); // the reversal lines behind each pool entry: file, line, amount (what a finding cites as the rows it netted off)
  for (const x of all) if (x.orderId && x.amount > 0 && classify(x.amountType, x.desc) === 'fba_fee') { const k = rkey(x); if (!refundPool.has(k)) refundPool.set(k, []); refundPool.get(k).push({ amt: x.amount }); if (!reversalRowsOf.has(k)) reversalRowsOf.set(k, []); reversalRowsOf.get(k).push({ file: x.file, line: x.line, amount: x.amount, kind: 'fee_reversal', amountType: x.amountType }); }
  // A positive FBA fee line with no order-id cannot be linked to the charge it reverses (on reversal rows of a V2 file the order-id can be empty). It is not netted and not ignored: it is listed here and the findings it could change are held.
  const unlinkedReversals = []; for (const x of all) if (!x.orderId && classify(x.amountType, x.desc) === 'fba_fee' && x.amount > 0) unlinkedReversals.push({ cur: x.currency ?? '', mkt: x.marketplace ?? '', sku: x.sku ?? '', amount: x.amount, file: x.file, line: x.line });
  const fee = []; // FBA fee charge rows
  for (const x of all) {
    const cls = classify(x.amountType, x.desc); x.cls = cls; x.dictKnown = classifyPairDetailed(x.amountType, x.desc).known;
    if (cls === 'fba_fee' && charge(x) && !x.sku) { noSku++; x.skipWhy = 'no_sku'; continue; }
    if (cls !== 'fba_fee' || !charge(x) || !x.sku) continue;
    const q = x.qty ?? itemQty.get(x.orderId + '|' + x.orderItemCode + '|' + x.currency) ?? null;
    if (!q) { noQty++; x.skipWhy = 'no_quantity'; continue; }
    if (x.t == null) { x.skipWhy = 'no_date'; continue; }
    const ch = -x.amount, unit = ch / q;
    // Reversal netting, per the documented convention (fee-step money is net of refunds). A reversal whose amount
    // is consistent with WHOLE UNITS at this line's per-unit fee is a refund of that many units: those units leave
    // the excess (their per-unit excess was paid back with the fee). Any other credit (a partial/goodwill amount)
    // is deducted as an AMOUNT from the line's excess (netExcess, shared.js). A reversal covering more units than
    // this line has is split proportionally for the next line with the same key.
    const pool = refundPool.get(rkey(x)) ?? [];
    let refQty = 0, refAmtNoQty = 0, refAmtAll = 0, qLeft = q; const rest = [];
    for (const e of pool) {
      const k = unitsRefunded(e.amt, unit);
      if (k >= 1) { const take = Math.min(k, qLeft); refQty += take; qLeft -= take; refAmtAll += e.amt * (take / k); if (k > take) rest.push({ amt: e.amt * (k - take) / k }); }
      else { refAmtNoQty += e.amt; refAmtAll += e.amt; }
    }
    if (pool.length) refundPool.set(rkey(x), rest);
    const used = Math.min(r2p(refAmtAll), ch);
    fee.push({ ...x, q, unit, refFrac: used > 0 ? used / ch : 0, refAmt: used, refQty, refAmtNoQty, refRows: used > 0 ? reversalRowsOf.get(rkey(x)) : null, refundRowsAll: refundRowsOf.get([x.orderId, x.orderItemCode, x.currency].join('|')) ?? null });
  }
  { const unk = all.filter((x) => x.cls === 'unclassified' && /fee/i.test(String(x.amountType)) && charge(x)); const kinds = new Set(unk.map((x) => x.desc));
    if (unk.length) { const t = `${pl(unk.length, 'fee line', 'fee lines')} with ${pl(kinds.size, 'amount description', 'amount descriptions')} that ${vb(kinds.size, 'is', 'are')} not in the list of values we have seen ${vb(unk.length, 'was', 'were')} not checked by any fee rule (${amt(unk)}). The list is ours and incomplete, so ${vb(unk.length, 'it is', 'they are')} kept as unclassified.`; health.notes.push(t); health.blindSpots.push(t); } }
  if (noSku) { const t = `${pl(noSku, 'FBA fee line', 'FBA fee lines')} ${vb(noSku, 'has', 'have')} no SKU, so no per-SKU fee check ran on ${vb(noSku, 'it', 'them')} (${amt(all.filter((x) => x.skipWhy === 'no_sku'))}). ${vb(noSku, 'It is', 'They are')} listed with their amount under unclassified lines (D7). If a fee level changed on ${vb(noSku, 'that line', 'those lines')}, it is not seen.`; health.notes.push(t); health.blindSpots.push(t); }
  { const nd = all.filter((x) => x.skipWhy === 'no_date').length; if (nd) { const t = `${pl(nd, 'FBA fee line', 'FBA fee lines')} ${vb(nd, 'has', 'have')} no usable date, so ${vb(nd, 'it was', 'they were')} left out of the step checks (${amt(all.filter((x) => x.skipWhy === 'no_date'))}). ${vb(nd, 'It is', 'They are')} listed with their amount under unclassified lines (D7).`; health.notes.push(t); health.blindSpots.push(t); } }
  if (noQty) { const t = `${pl(noQty, 'FBA fee line', 'FBA fee lines')} had no quantity on the line or on a matching item line and ${vb(noQty, 'was', 'were')} left out of per-unit checks (${amt(all.filter((x) => x.skipWhy === 'no_quantity'))}). ${vb(noQty, 'It is', 'They are')} listed with their amount under unclassified lines (D7).`; health.notes.push(t); health.blindSpots.push(t); }
  const undated = all.filter((x) => x.cls === 'fba_fee' && charge(x) && x.sku && x.t == null).length;
  if (undated) health.notes.push(`${pl(undated, 'FBA fee line', 'FBA fee lines')} had no readable posting date and ${vb(undated, 'was', 'were')} excluded from time-based checks.`);

  // A BLANK KEY MUST NOT SPLIT A SERIES. The series is keyed by SKU, description, currency and marketplace; a row whose currency or marketplace cell is
  // blank used to fall into a series of its own, so a step that is plainly there vanished with its money and nothing said so. When the settlement's own
  // other rows state exactly one value for the blank key, that value is used to group the row, the row is marked, and every figure that rests on it is
  // held by the gate for the blank key (the file record carries it). The row keeps its own blank cell: the value is used to group, never written back.
  const statedById = new Map(); // settlement id -> { cur: Set, mkt: Set }
  for (const x of all) { const id = String(x.settlementId ?? ''); if (!id) continue; const e = statedById.get(id) ?? { cur: new Set(), mkt: new Set() }; if (x.currency) e.cur.add(String(x.currency)); if (x.marketplace) e.mkt.add(String(x.marketplace)); statedById.set(id, e); }
  const only = (set) => (set && set.size === 1 ? [...set][0] : '');
  const groupKeyOf = (x) => { const e = statedById.get(String(x.settlementId ?? '')); const filled = [];
    let cur = x.currency ?? '', mkt = x.marketplace ?? '';
    if (!String(cur).trim()) { const v = only(e?.cur); if (v) { cur = v; filled.push('currency'); } }
    if (!String(mkt).trim()) { const v = only(e?.mkt); if (v) { mkt = v; filled.push('marketplace'); } }
    if (filled.length) x.groupFilled = filled;
    return { cur, mkt }; };
  const series = new Map();
  for (const x of fee) { const { cur, mkt } = groupKeyOf(x); const k = x.sku + '\u0000' + x.desc + '\u0000' + cur + '\u0000' + mkt; /* marketplace is part of the series: fees differ legitimately per marketplace */ if (!series.has(k)) series.set(k, []); series.get(k).push(x); }
  for (const arr of series.values()) arr.sort((a, b) => a.t - b.t || cmpStr(a.orderId, b.orderId) || cmpStr(a.orderItemCode, b.orderItemCode) || cmpStr(a.shipmentId, b.shipmentId) || a.amount - b.amount || cmpStr(a.type, b.type) || a.file - b.file || a.line - b.line); /* ties are broken by the row's own content first, so the order the files arrived in does not change the result */

  // description renames: series are keyed by SKU + description, so a rename splits the history
  const renameNotes = new Map(); { const bySku = new Map();
    for (const [k, arr] of series) { const [sku, desc, cur, mkt] = k.split('\u0000'); const kk = sku + '\u0000' + cur + '\u0000' + mkt; if (!bySku.has(kk)) bySku.set(kk, []); bySku.get(kk).push({ sku, desc, first: arr[0].t, last: arr[arr.length - 1].t, fd: arr[0].day, ld: arr[arr.length - 1].day }); }
    // Unrecognised fee descriptions join the rename check as a plain timing fact (a known fee line stops, an unrecognised one starts for the same SKU). They are never classified as that fee.
    const unkBy = new Map(); for (const x of all) if (x.cls === 'unclassified' && x.sku && x.t != null && x.amount < 0 && /fee/i.test(String(x.amountType))) { const kk = x.sku + '\u0000' + x.currency + '\u0000' + (x.marketplace ?? ''); const uk = kk + '\u0000' + x.desc; const e = unkBy.get(uk) ?? { kk, sku: x.sku, desc: x.desc, first: x.t, last: x.t, fd: x.day, ld: x.day, unrecognised: true }; if (x.t < e.first) { e.first = x.t; e.fd = x.day; } if (x.t > e.last) { e.last = x.t; e.ld = x.day; } unkBy.set(uk, e); }
    for (const e of unkBy.values()) { if (!bySku.has(e.kk)) bySku.set(e.kk, []); bySku.get(e.kk).push(e); }
    // Pairs (A ends, B starts within the gap) are found by binary search on the start times, not by comparing every pair: a hostile file with thousands of unique descriptions on one SKU made this loop and the notes it wrote quadratic (profiled: 85,701 notes and a 63 MB report for 2,000 rows). Order of the notes is unchanged (A in list order, then B in list order). At most RENAME_NOTES_PER_SKU_LIST notes are written per SKU group; the rest are counted and said in one summary note, so nothing is dropped silently.
    for (const list of bySku.values()) {
      const idx = list.map((_, i) => i).sort((x, y) => list[x].first - list[y].first || x - y); const firsts = idx.map((i) => list[i].first);
      const lowerBound = (pred) => { let lo = 0, hi = firsts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (pred(firsts[m])) hi = m; else lo = m + 1; } return lo; };
      let written = 0, extra = 0, sku = null;
      for (const A of list) {
        sku = A.sku;
        const lo = lowerBound((f) => f > A.last), hi = lowerBound((f) => (f - A.last) / 86400000 > p.renameMaxGapDays); if (hi <= lo) continue;
        const room = Math.max(0, RENAME_NOTES_PER_SKU_LIST - written);
        if (hi - lo > room) { extra += hi - lo - room; }
        if (!room) continue;
        const Bs = idx.slice(lo, hi).sort((x, y) => x - y).slice(0, room).map((i) => list[i]);
        for (const B of Bs) {
          const t = `${A.sku}: the fee line "${plainToken(A.desc, 'a fee description not shown here')}" last appears on ${A.ld} and "${plainToken(B.desc, 'a fee description not shown here')}" first appears on ${B.fd}. They are checked as separate series, so a fee change across that rename is not seen and money can be understated.${B.unrecognised ? ' The second description is not one we recognise, so its lines are listed under unclassified lines and no fee rule ran on them.' : ''}`;
          written++; if (!renameNotes.has(A.sku)) renameNotes.set(A.sku, []); renameNotes.get(A.sku).push(t); health.dataQuality.push(t); }
      }
      if (extra) { const t = `${sku}: ${pl(extra, 'more fee description rename pair', 'more fee description rename pairs')} (a fee line stops and another starts within ${p.renameMaxGapDays} days) ${vb(extra, 'is', 'are')} not listed one by one. They are checked as separate series like the ones listed, so a fee change across those renames is not seen.`; if (!renameNotes.has(sku)) renameNotes.set(sku, []); renameNotes.get(sku).push(t); health.dataQuality.push(t); }
    } }
  return { curs, mkts, charge, fee, series, renameNotes, unlinkedReversals };
}
