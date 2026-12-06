import { sumText } from '../report/money.js';
// Shared helpers and constants for the engine modules. Moved verbatim from the v1 engine.js (no behavior change).
export const DEFAULTS = { minBase: 3, minRun: 3, stepPct: 4, stepAbs: 0.10, levelTolPct: 1, levelTolAbs: 0.02, refStepPts: 0.5, priceBandPct: 10, dimTolPct: 5, previewTolPct: 5, previewTolAbs: 0.10, globalMinSkus: 3, globalSharePct: 50, globalSpreadPts: 5, maxRefs: 2000, baselineMinRatioPct: 10, renameMaxGapDays: 100, surchargeTolAbs: 0.011 };
/** Running median with two heaps: add is O(log n), median is O(1). The old code re-sorted the whole segment for every row. */
export class RunMedian {
  constructor() { this.lo = []; this.hi = []; } // lo: max-heap (smaller half), hi: min-heap (larger half)
  static up(h, k, cmp) { while (k > 0) { const q = (k - 1) >> 1; if (cmp(h[k], h[q])) { [h[k], h[q]] = [h[q], h[k]]; k = q; } else break; } }
  static down(h, k, cmp) { for (;;) { let m = k; const l = 2 * k + 1, r = l + 1; if (l < h.length && cmp(h[l], h[m])) m = l; if (r < h.length && cmp(h[r], h[m])) m = r; if (m === k) break; [h[k], h[m]] = [h[m], h[k]]; k = m; } }
  push(h, v, cmp) { h.push(v); RunMedian.up(h, h.length - 1, cmp); }
  pop(h, cmp) { const t = h[0], last = h.pop(); if (h.length) { h[0] = last; RunMedian.down(h, 0, cmp); } return t; }
  add(x) {
    const gt = (a, b) => a > b, lt = (a, b) => a < b;
    if (!this.lo.length || x <= this.lo[0]) this.push(this.lo, x, gt); else this.push(this.hi, x, lt);
    if (this.lo.length > this.hi.length + 1) this.push(this.hi, this.pop(this.lo, gt), lt);
    else if (this.hi.length > this.lo.length) this.push(this.lo, this.pop(this.hi, lt), gt);
  }
  median() { const n = this.lo.length + this.hi.length; if (!n) return NaN; return n % 2 ? this.lo[0] : (this.lo[0] + this.hi[0]) / 2; }
}
// F1: round half away from zero on the decimal value. Sums of cent amounts and per-unit levels are exact at 1e-4, so a tiny bias (1e-6) removes the float error that made x.xx5 round down.
export const r2 = (x) => (x < 0 ? -1 : 1) * Math.round(Math.abs(x) * 100 + 1e-6) / 100, r4 = (x) => Math.round(x * 10000) / 10000;
export const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const within = (a, b, p) => Math.abs(a - b) <= Math.max(p.levelTolAbs, Math.abs(b) * p.levelTolPct / 100);
export const isStep = (a, b, p) => Math.abs(a - b) >= Math.max(p.stepAbs, Math.abs(b) * p.stepPct / 100);
export const fmt = (n, cur) => sumText(n, cur) + (cur ? ' ' + cur : '');

export const NOT_PROVE = {
  D1: 'This compares the per-unit fee on each row of your file with the level before the change. It does not look at how Amazon measured or classified the item, or at the reason for the change. Fee reversals are only deducted when the same file shows them on the same order line under the same fee name; a reversal in another report or under another name is not seen. It shows what the rows in your file say. It does not compare the step with Amazon\'s published rates: before you ask, check that Amazon did not announce a fee change that covers these dates.',
  D9: 'This compares two tiers computed from a table you loaded, one from the Fee Preview dimensions and one from your measurements. It does not look at which tier Amazon used when it charged you. If the table or your measurements are wrong, so is this result. The amount is an estimate, not a charge found in the file.',
  D2: 'This looks at how many items changed on the same day by a similar amount, which is what a general rate change looks like. It does not look at why the fee changed.',
  D3: 'This compares the dimensions or weight in Amazon\'s Fee Preview with the numbers you entered. It does not look at which value is right. If your numbers are wrong, so is this result.',
  D4: 'This compares the fee charged with the Fee Preview estimate. The Fee Preview is an estimate that can be up to 72 hours old and may use data different from what was applied when your orders were charged.',
  D5: 'This looks at the price and commission in your file. It does not see the category or the price band that set the referral rate.',
  D6: 'This recomputes the surcharge from the rate and start date you entered. This tool has not checked those numbers.',
  D7: 'This lists lines it could not classify or could not link to an order or SKU.',
  D8: 'This lists lines where every field in the file is the same. It does not look at the order history behind them. Two identical lines can be two shipments.',
  D10: 'This lists a refunded order line where a fee was charged and no refund line for that fee was found. It does not say a refund was owed: no Amazon source we could read states that, and Amazon normally keeps part of the referral fee on a refund.',
};

/** Excess paid on one fee row over a base per-unit level, net of refunds: units credited back with a known quantity leave the line (their excess goes with them); credits without a knowable quantity are deducted as amounts from what remains (never below 0). */
export const DATE_BASIS = 'Dates are the UTC calendar day of the posted time when the file gives a time with an offset, otherwise the posted-date column. A line posted late in the evening in your local time zone can show one day later here.';
export const netExcess = (x, base) => Math.max(0, Math.max(0, x.q - (x.refQty ?? 0)) * (x.unit - base) - (x.refAmtNoQty ?? 0));
/** The level as printed in a formula: two decimals when it is exact at two, else up to four, so the printed figure reproduces the money. */
export const fmtLevel = (n) => { const a = Math.abs(n); const t = Math.round(a * 100) / 100; if (Math.abs(a - t) < 1e-9) return (n < 0 ? '-' : '') + t.toFixed(2); return (n < 0 ? '-' : '') + String(Math.round(a * 10000) / 10000).replace(/^(\d+)$/, '$1.00'); };
// Carry check on the FULL line list, before any cap: lines whose currency was taken from the settlement (key file:line) are in CARRIED for the run; the capped list handed out is remembered in RESTS_ON_CARRIED, so a carried line past the cap still holds the finding.
export const CARRIED = new Set(); export const RESTS_ON_CARRIED = new WeakSet();
const noteCarried = (full, out) => { if (CARRIED.size && full.some((r) => CARRIED.has(r.file + ':' + r.line))) RESTS_ON_CARRIED.add(out); return out; };
export function refList(rows, file, max) { const all = rows.map((r) => ({ file: r.file ?? file, line: r.line })); return all.length > max ? { refs: noteCarried(all, all.slice(0, max)), refsTotal: all.length, refsTruncated: true } : { refs: noteCarried(all, all), refsTotal: all.length, refsTruncated: false }; }

/** The reversal lines a finding netted off: unique file+line, amount as written in the file. Single source for D (report/reproduce) to read, so there is one matcher. */
/** The refund lines (kind 'refund') of the order items behind a finding's rows, as data: { file, line, amount, kind, transactionType }. */
export function refundRefs(rows, max) { const seen = new Set(), all = []; for (const x of rows) for (const r of x.refundRowsAll ?? []) { const k = r.file + ':' + r.line; if (!seen.has(k)) { seen.add(k); all.push(r); } } return { refundRows: noteCarried(all, all.slice(0, max)), refundRowsTotal: all.length, refundRowsTruncated: all.length > max }; }
export function reversalRefs(rows, max) { const seen = new Set(), all = []; for (const x of rows) for (const r of x.refRows ?? []) { const k = r.file + ':' + r.line; if (!seen.has(k)) { seen.add(k); all.push({ file: r.file, line: r.line, amount: r.amount, kind: r.kind, amountType: r.amountType }); } } return { reversalRows: noteCarried(all, all.slice(0, max)), reversalRowsTotal: all.length, reversalRowsTruncated: all.length > max }; }

/** Marketplace identity from a name: the Amazon domain inside it (for example amazon.de), or '' when none can be read. */
export const storeDomain = (s) => (String(s ?? '').toLowerCase().match(/amazon\.[a-z]{2,3}(?:\.[a-z]{2})?/) ?? [''])[0];
/** True unless both names read as an Amazon domain and the domains differ. A name we cannot read is never treated as a different marketplace. */
export const sameStore = (a, b) => { const x = storeDomain(a), y = storeDomain(b); return !x || !y || x === y; };

/** The seller's own wording for an unknown fee description, for display as DATA in its own field (never inside our sentences). Short plain phrases only: letters, digits, single spaces and . , & ( ) / -, at most 48 characters and 6 words. Anything else gives null and the card keeps its positional label. */
export const fileWording = (v) => (typeof v === 'string' && v.length <= 48 && /^[A-Za-z0-9][A-Za-z0-9 .,&()\/-]*$/.test(v) && !/ {2}| $/.test(v) && !/[A-Za-z0-9]\.[A-Za-z]{2,}|^www/i.test(v) && v.split(' ').length <= 6 ? v : null);
/** A file-controlled value printed in prose is a plain token ([A-Za-z0-9._:-], at most 64) printed as-is, or it is not printed and a positional reference stands in. No sanitise-and-truncate. */
export const plainToken = (v, ref) => (typeof v === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(v) ? v : ref);
export const plainList = (arr, noun) => arr.map((v, i) => plainToken(v, `${noun} ${i + 1}`));

/** Count with a correct plural: pl(1, 'line', 'lines') is "1 line". Seller-facing text never uses "(s)". */
export const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Verb agreement for the same count. */
export const vb = (n, one, many) => (n === 1 ? one : many);
