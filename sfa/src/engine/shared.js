// Shared helpers and constants for the engine modules. Moved verbatim from the v1 engine.js (no behavior change).
export const DEFAULTS = { minBase: 3, minRun: 3, stepPct: 5, stepAbs: 0.10, levelTolPct: 1, levelTolAbs: 0.02, refStepPts: 1.0, priceBandPct: 10, dimTolPct: 5, previewTolPct: 5, previewTolAbs: 0.10, globalMinSkus: 3, globalSharePct: 50, globalSpreadPts: 5, maxRefs: 2000, baselineMinRatioPct: 10, renameMaxGapDays: 100, surchargeTolAbs: 0.011 };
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
export const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 10000) / 10000;
export const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const within = (a, b, p) => Math.abs(a - b) <= Math.max(p.levelTolAbs, Math.abs(b) * p.levelTolPct / 100);
export const isStep = (a, b, p) => Math.abs(a - b) >= Math.max(p.stepAbs, Math.abs(b) * p.stepPct / 100);
export const fmt = (n, cur) => (n < 0 ? '-' : '') + Math.abs(r2(n)).toFixed(2) + (cur ? ' ' + cur : '');

export const NOT_PROVE = {
  D1: 'This does not show that Amazon measured or classified the item wrongly, why the fee changed, or that any refund is due. Fee reversals are only deducted when the same file shows them on the same order line under the same fee name; a reversal in another report or under another name is not seen. Only your own measurement and Amazon\'s answer can settle that. It shows what the rows in your file say.',
  D9: 'This does not show which tier is right or that Amazon used the tier you see in the Fee Preview when it charged you. It compares two tiers computed from a table you loaded. If the table or your measurements are wrong, so is this result. The amount is an estimate, not a charge found in the file.',
  D2: 'This does not show why the fee changed for all items, nor that the change is correct. It only shows that most items changed on the same day by a similar amount, which looks like a general rate change rather than one item\'s data.',
  D3: 'This does not show which value is right. It compares the dimensions or weight in Amazon\'s Fee Preview with the numbers you entered. If your numbers are wrong, so is this result.',
  D4: 'This does not show an error. The Fee Preview is an estimate that can be up to 72 hours old and may use data different from what was applied when your orders were charged.',
  D5: 'This does not show why the rate changed. Referral rates depend on category and price band, and this check only sees the price and commission in your file. It does not show a refund is due.',
  D6: 'This does not show the surcharge was wrong. The rate and start date are numbers you entered, and they have not been checked by this tool.',
  D7: 'This does not show that a line is wrong. It only lists lines it could not classify or could not link to an order or SKU.',
  D8: 'This does not show a duplicate charge. Two identical lines can be legitimate, for example two shipments. It only shows that every field in the file is the same.',
};

/** Excess paid on one fee row over a base per-unit level, after deducting the amount actually credited back on the same order line (never below 0). */
export const DATE_BASIS = 'Dates are the UTC calendar day of the posted time when the file gives a time with an offset, otherwise the posted-date column. A line posted late in the evening in your local time zone can show one day later here.';
export const netExcess = (x, base) => Math.max(0, x.q * (x.unit - base) - x.refAmt);
export function refList(rows, file, max) { const all = rows.map((r) => ({ file: r.file ?? file, line: r.line })); return all.length > max ? { refs: all.slice(0, max), refsTotal: all.length, refsTruncated: true } : { refs: all, refsTotal: all.length, refsTruncated: false }; }

/** The reversal lines a finding netted off: unique file+line, amount as written in the file. Single source for D (report/reproduce) to read, so there is one matcher. */
/** The refund lines (kind 'refund') of the order items behind a finding's rows, as data: { file, line, amount, kind, transactionType }. */
export function refundRefs(rows, max) { const seen = new Set(), all = []; for (const x of rows) for (const r of x.refundRowsAll ?? []) { const k = r.file + ':' + r.line; if (!seen.has(k)) { seen.add(k); all.push(r); } } return { refundRows: all.slice(0, max), refundRowsTotal: all.length, refundRowsTruncated: all.length > max }; }
export function reversalRefs(rows, max) { const seen = new Set(), all = []; for (const x of rows) for (const r of x.refRows ?? []) { const k = r.file + ':' + r.line; if (!seen.has(k)) { seen.add(k); all.push({ file: r.file, line: r.line, amount: r.amount, kind: r.kind, amountType: r.amountType }); } } return { reversalRows: all.slice(0, max), reversalRowsTotal: all.length, reversalRowsTruncated: all.length > max }; }

/** Marketplace identity from a name: the Amazon domain inside it (for example amazon.de), or '' when none can be read. */
export const storeDomain = (s) => (String(s ?? '').toLowerCase().match(/amazon\.[a-z]{2,3}(?:\.[a-z]{2})?/) ?? [''])[0];
/** True unless both names read as an Amazon domain and the domains differ. A name we cannot read is never treated as a different marketplace. */
export const sameStore = (a, b) => { const x = storeDomain(a), y = storeDomain(b); return !x || !y || x === y; };

/** A file-controlled value printed in prose is a plain token ([A-Za-z0-9._:-], at most 64) printed as-is, or it is not printed and a positional reference stands in. No sanitise-and-truncate. */
export const plainToken = (v, ref) => (typeof v === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(v) ? v : ref);
export const plainList = (arr, noun) => arr.map((v, i) => plainToken(v, `${noun} ${i + 1}`));

/** Count with a correct plural: pl(1, 'line', 'lines') is "1 line". Seller-facing text never uses "(s)". */
export const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Verb agreement for the same count. */
export const vb = (n, one, many) => (n === 1 ? one : many);
