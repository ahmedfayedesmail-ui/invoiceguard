// Settlement Fee Auditor engine. Pure, deterministic, no network, no storage.
// Output is EVIDENCE for the seller's own case. It never says "proof", never promises a refund, never guesses.
import { parseSettlement, parseFeePreview } from './parse.js';
import { classify, isOtherLike, DICTIONARY_SOURCE } from './dictionary.js';
import { validatePack, tierOf, safePattern } from './rulepack.js';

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
const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 10000) / 10000;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const within = (a, b, p) => Math.abs(a - b) <= Math.max(p.levelTolAbs, Math.abs(b) * p.levelTolPct / 100);
const isStep = (a, b, p) => Math.abs(a - b) >= Math.max(p.stepAbs, Math.abs(b) * p.stepPct / 100);
const fmt = (n, cur) => (n < 0 ? '-' : '') + Math.abs(r2(n)).toFixed(2) + (cur ? ' ' + cur : '');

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

function refList(rows, file, max) { const all = rows.map((r) => ({ file, line: r.line })); return all.length > max ? { refs: all.slice(0, max), refsTotal: all.length, refsTruncated: true } : { refs: all, refsTotal: all.length, refsTruncated: false }; }

export function runAudit(input = {}, userParams = {}) {
  const p = { ...DEFAULTS, ...userParams };
  const badFiles = []; const unverifiedFiles = []; // P2-4: files whose completeness could not be checked
  const files = Array.isArray(input.settlements) ? input.settlements : input.settlement ? [input.settlement] : [];
  const health = { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], dictionary: DICTIONARY_SOURCE, blindSpots: [], dataQuality: [] };
  const findings = [], explained = [], unchecked = [];
  const all = []; // rows with file index
  files.forEach((text, fi) => {
    const r = parseSettlement(text, { maxRows: p.maxRows });
    if (!r.ok) { health.rejected.push({ file: fi, error: r.error, message: r.message }); return; }
    health.files.push({ file: fi, rows: r.stats.used, summaryRows: r.stats.summaryRows, skipped: { badAmount: r.stats.badAmount, badDate: r.stats.badDate, ambiguousDate: r.stats.ambiguousDate, shortLine: r.stats.shortLine }, convention: r.convention, truncated: r.stats.truncated, settlementIds: [...new Set(r.rows.map((x) => x.settlementId))] });
    for (const n of r.notes) health.notes.push(`file ${fi + 1}: ${n}`);
    { const st = r.stats, hf = health.files[health.files.length - 1]; hf.reconcile = r.reconcile; hf.collapsedDuplicates = st.collapsedDuplicates; const dq = health.dataQuality; const F = `file ${fi + 1}`;
      const sk = st.badAmount + st.badDate + st.ambiguousDate + st.shortLine;
      if (sk) dq.push(`${F}: ${sk} of ${st.dataLines - st.blank - st.summaryRows} data line(s) could not be fully read (unreadable amount: ${st.badAmount}, unreadable date: ${st.badDate}, ambiguous day/month date: ${st.ambiguousDate}, line too short: ${st.shortLine}). Unreadable amounts are left out of every check, so money figures may be understated.`);
      if (st.replacementChars) dq.push(`${F}: ${st.replacementChars} character(s) could not be decoded (the file may not be UTF-8 text). Text such as SKUs or descriptions may be wrong, so matches can be missed.`);
      if (st.truncated) dq.push(`${F}: the file looks cut off or too large. Only the part that was read is checked.`);
      const bad = r.reconcile.filter((x) => x.status === 'mismatch');
      if (bad.length) { badFiles.push(fi); dq.push(`${F}: ${bad.length} settlement(s) do NOT add up to the total written in the file itself (${bad.slice(0, 5).map((x) => `${x.settlementId}: lines add to ${x.actual ?? '?'}, file says ${x.expected ?? '?'}`).join('; ')}). The file may be cut off, missing rows, changed, or partly unreadable. Findings from this file are marked not reliable and are left out of the totals.`); }
      const col = r.reconcile.filter((x) => x.status === 'ok_after_duplicate_collapse'); if (col.length) dq.push(`${F}: ${st.collapsedDuplicates} exact duplicate line(s) were removed because the settlement only adds up to its stated total without them.`);
      const ns = r.reconcile.filter((x) => x.status === 'no_summary' || x.status === 'unreadable_total'); if (ns.length) dq.push(`${F}: ${ns.length} settlement(s) have no readable summary total, so completeness could not be checked.`);
      if (ns.length || !r.summaries.length) unverifiedFiles.push(fi);
      if (!r.summaries.length && !ns.length) dq.push(`${F}: no settlement summary row found, so completeness could not be checked.`); }
    if (r.missingOptional.includes('quantity-purchased')) health.blindSpots.push(`file ${fi + 1}: no quantity-purchased column, per-unit fees cannot be computed`);
    for (const x of r.rows) { x.file = fi; all.push(x); }
  });
  if (!all.length) return { ok: false, findings, explained, unchecked, health, params: p, error: health.rejected[0]?.error ?? 'NO_INPUT', message: health.rejected[0]?.message ?? 'No settlement file was given.' };

  // de-duplicate nothing here: identical rows are D8 evidence, not noise. But a whole file uploaded twice is detected by settlement id.
  const idFiles = new Map(); for (const f of health.files) for (const id of f.settlementIds) { if (!idFiles.has(id)) idFiles.set(id, []); idFiles.get(id).push(f.file); }
  const dupFiles = [...idFiles.entries()].filter(([, fs]) => fs.length > 1);
  if (dupFiles.length) { health.notes.push('The same settlement id appears in more than one uploaded file (' + dupFiles.map(([id]) => id).join(', ') + '). Findings were not run to avoid counting rows twice. Remove the duplicate upload.'); return { ok: false, findings, explained, unchecked, health, params: p, error: 'DUPLICATE_UPLOAD', message: 'The same settlement was uploaded twice. Remove one copy and run again.' }; }
  const curs = [...new Set(all.map((x) => x.currency).filter(Boolean))];
  if (curs.length > 1) health.notes.push('More than one currency in the files (' + curs.join(', ') + '). Each rule runs per currency; amounts are never added across currencies.');
  const mkts = [...new Set(all.map((x) => x.marketplace).filter(Boolean))];

  // sibling quantity for fee rows lacking their own
  const itemQty = new Map(); for (const x of all) if (x.desc === 'Principal' && x.qty && x.orderId) itemQty.set(x.orderId + '|' + x.orderItemCode + '|' + x.currency, x.qty);
  let noQty = 0;
  const charge = (x) => x.amount < 0 && !/refund|reversal/i.test(x.type);
  const rkey = (x) => [x.orderId, x.orderItemCode, x.sku, x.desc, x.currency].join('|');
  const refundPool = new Map(); // fee reversals (positive FBA fee lines on refund-type rows), by order line
  for (const x of all) if (x.orderId && x.amount > 0 && /refund|reversal/i.test(x.type) && classify(x.amountType, x.desc) === 'fba_fee') refundPool.set(rkey(x), (refundPool.get(rkey(x)) ?? 0) + x.amount);
  const fee = []; // FBA fee charge rows
  for (const x of all) {
    const cls = classify(x.amountType, x.desc); x.cls = cls;
    if (cls !== 'fba_fee' || !charge(x) || !x.sku) continue;
    const q = x.qty ?? itemQty.get(x.orderId + '|' + x.orderItemCode + '|' + x.currency) ?? null;
    if (!q) { noQty++; continue; }
    if (x.t == null) { continue; }
    const ch = -x.amount, rf = refundPool.get(rkey(x)) ?? 0, used = Math.min(rf, ch); if (used > 0) refundPool.set(rkey(x), rf - used);
    fee.push({ ...x, q, unit: -x.amount / q, refFrac: used > 0 ? used / ch : 0, refAmt: used });
  }
  if (noQty) health.notes.push(`${noQty} FBA fee line(s) had no quantity on the line or on a matching item line and were excluded from per-unit checks.`);
  const undated = all.filter((x) => x.cls === 'fba_fee' && charge(x) && x.sku && x.t == null).length;
  if (undated) health.notes.push(`${undated} FBA fee line(s) had no readable posting date and were excluded from time-based checks.`);

  const series = new Map();
  for (const x of fee) { const k = x.sku + '\u0000' + x.desc + '\u0000' + x.currency; if (!series.has(k)) series.set(k, []); series.get(k).push(x); }
  for (const arr of series.values()) arr.sort((a, b) => a.t - b.t || a.file - b.file || a.line - b.line);

  // description renames: series are keyed by SKU + description, so a rename splits the history
  const renameNotes = new Map(); { const bySku = new Map();
    for (const [k, arr] of series) { const [sku, desc, cur] = k.split('\u0000'); const kk = sku + '\u0000' + cur; if (!bySku.has(kk)) bySku.set(kk, []); bySku.get(kk).push({ sku, desc, first: arr[0].t, last: arr[arr.length - 1].t, fd: arr[0].day, ld: arr[arr.length - 1].day }); }
    for (const list of bySku.values()) for (const A of list) for (const B of list) if (A !== B && A.last < B.first && (B.first - A.last) / 86400000 <= p.renameMaxGapDays) {
      const t = `${A.sku}: the fee line "${A.desc}" last appears on ${A.ld} and "${B.desc}" first appears on ${B.fd}. They are checked as separate series, so a fee change across that rename is not seen and money can be understated.`;
      renameNotes.set(A.sku, [...(renameNotes.get(A.sku) ?? []), t]); health.dataQuality.push(t); } }
  // ---- D1 unit-fee steps
  const steps = []; const lastSegOf = new Map();
  for (const [k, arr] of series) {
    const [sku, desc, cur] = k.split('\u0000');
    if (arr.length < p.minBase + p.minRun) { unchecked.push({ rule: 'D1', sku, reason: `Only ${arr.length} usable ${desc} line(s). At least ${p.minBase + p.minRun} are needed to see a step.` }); continue; }
    // Robust segmentation: a level is the median of its rows; a new level needs minRun rows near it inside the next 2*minRun rows and none near the old level.
    const segs = []; let seg = [arr[0]]; let rm = new RunMedian(); rm.add(arr[0].unit); let level = arr[0].unit;
    let i = 1;
    while (i < arr.length) {
      const x = arr[i];
      if (within(x.unit, level, p)) { seg.push(x); rm.add(x.unit); level = rm.median(); i++; continue; }
      const win = arr.slice(i, i + 2 * p.minRun);
      const near = win.filter((y) => within(y.unit, x.unit, p)).length, old = win.filter((y) => within(y.unit, level, p)).length;
      const ok = isStep(x.unit, level, p) && near >= p.minRun && old === 0 && win.length >= p.minRun && near / win.length >= 0.6;
      if (ok && seg.length >= p.minBase) {
        // rows of the new segment: everything from i until the level changes again; stray rows that are not near the level stay in the segment as outliers
        segs.push({ level, rows: seg }); seg = [x]; rm = new RunMedian(); rm.add(x.unit); level = x.unit; i++;
        while (i < arr.length) { const y = arr[i]; if (within(y.unit, level, p)) { seg.push(y); rm.add(y.unit); level = rm.median(); i++; continue; }
          const w2 = arr.slice(i, i + 2 * p.minRun); const n2 = w2.filter((z) => within(z.unit, y.unit, p)).length, o2 = w2.filter((z) => within(z.unit, level, p)).length;
          if (isStep(y.unit, level, p) && n2 >= p.minRun && o2 === 0 && w2.length >= p.minRun && n2 / w2.length >= 0.6) break; seg.push(y); rm.add(y.unit); i++; }
        continue;
      }
      i++; /* stray line or run too short: left out of the level */
    }
    segs.push({ level, rows: seg }); lastSegOf.set(k, segs[segs.length - 1]);
    for (let s = 1; s < segs.length; s++) {
      const prev = segs[s - 1], cur_ = segs[s];
      if (cur_.rows.length < p.minRun) continue;
      steps.push({ sku, desc, cur, prev, seg: cur_, up: cur_.level > prev.level, next: segs[s + 1] ?? null, firstDay: cur_.rows[0].day, pct: (cur_.level - prev.level) / prev.level * 100 });
    }
  }
  const upSteps = steps.filter((s) => s.up);
  health.rulesRun.push('D1');

  // ---- D2 global filter
  const activeSkus = new Set(); for (const [k, arr] of series) if (arr.length >= p.minBase + p.minRun) activeSkus.add(k.split('\u0000')[0]);
  const byDay = new Map(); for (const s of upSteps) { const key = s.cur + '|' + s.desc; if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(s); }
  const globalMembers = new Set();
  for (const group of byDay.values()) {
    const sorted = [...group].sort((a, b) => a.seg.rows[0].t - b.seg.rows[0].t);
    for (let a = 0; a < sorted.length; a++) {
      const t0 = sorted[a].seg.rows[0].t; const win = sorted.filter((s) => Math.abs(s.seg.rows[0].t - t0) <= 2 * 86400000);
      const med = median(win.map((s) => s.pct)); const sim = win.filter((s) => Math.abs(s.pct - med) <= p.globalSpreadPts);
      if (sim.length >= p.globalMinSkus && sim.length >= Math.ceil(activeSkus.size * p.globalSharePct / 100)) { for (const s of sim) globalMembers.add(s); }
    }
  }
  if (globalMembers.size) { // a sparse SKU may show its first post-change line days later: same percentage, and its earlier level was seen before the change day
    const t0 = Math.min(...[...globalMembers].map((m) => m.seg.rows[0].t)); const med = median([...globalMembers].map((m) => m.pct));
    for (const s of upSteps) if (!globalMembers.has(s) && s.cur === [...globalMembers][0].cur && Math.abs(s.pct - med) <= p.globalSpreadPts && s.seg.rows[0].t >= t0 && s.prev.rows[s.prev.rows.length - 1].t <= t0) globalMembers.add(s);
  }
  health.rulesRun.push('D2');
  if (globalMembers.size) {
    const mem = [...globalMembers]; const skus = [...new Set(mem.map((s) => s.sku))];
    const rowsAll = mem.flatMap((s) => s.seg.rows); const money = mem.reduce((a, s) => a + s.seg.rows.reduce((b, x) => b + x.q * (x.unit - s.prev.level) * (1 - x.refFrac), 0), 0);
    const firstDay = mem.map((s) => s.firstDay).sort()[0];
    const cur = mem[0].cur; const f0 = rowsAll[0].file;
    findings.push({ id: `D2:*:${firstDay}`, rule: 'D2', kind: 'schedule_change', sku: null, skus, firstDay, currency: cur, units: rowsAll.reduce((a, x) => a + x.q, 0), orders: new Set(rowsAll.map((x) => x.orderId)).size, deltaPerUnit: r4(median(mem.map((s) => s.seg.level - s.prev.level))), money: null, extraMoney: r2(money), formula: `${skus.length} of ${activeSkus.size} items with enough data show a higher per-unit fee from about ${firstDay}, by a similar percentage (median ${r2(median(mem.map((s) => s.pct)))}%). Extra fees in these rows = sum of units x (new per-unit fee - earlier per-unit fee) = ${fmt(money, cur)}.`, title: `Most of your items changed fee on about ${firstDay}`, confidence: 'pattern', claimable: false, ...refList(rowsAll, f0, p.maxRefs), refsFiles: [...new Set(rowsAll.map((x) => x.file))], doesNotProve: NOT_PROVE.D2, assumptions: ['Per-unit fee = fee amount divided by quantity.'] });
  }
  // ---- D1 findings (excluding global members)
  for (const s of upSteps) {
    if (globalMembers.has(s)) continue;
    const rows = s.seg.rows; const grossMoney = rows.reduce((a, x) => a + x.q * (x.unit - s.prev.level), 0); const money = rows.reduce((a, x) => a + x.q * (x.unit - s.prev.level) * (1 - x.refFrac), 0); const refLines = rows.filter((x) => x.refFrac > 0).length; const refAmt = rows.reduce((a, x) => a + x.refAmt, 0); const lowBase = s.prev.level < p.baselineMinRatioPct / 100 * s.seg.level;
    const units = rows.reduce((a, x) => a + x.q, 0); const closed = s.next && s.next.level < s.seg.level && within(s.next.level, s.prev.level, p);
    const lastDay = rows[rows.length - 1].day;
    findings.push({ id: `D1:${s.sku}:${s.firstDay}`, rule: 'D1', kind: 'sku_fee_step', sku: s.sku, firstDay: s.firstDay, lastDay, currency: s.cur, feeLine: s.desc, units, orders: new Set(rows.map((x) => x.orderId)).size, baselinePerUnit: r4(s.prev.level), newPerUnit: r4(s.seg.level), deltaPerUnit: r4(s.seg.level - s.prev.level), money: r2(money), title: `${s.sku}: ${s.desc} per unit went from ${fmt(s.prev.level)} to ${fmt(s.seg.level)} on ${s.firstDay}`, formula: `sum over ${rows.length} fee line(s) of units x (per-unit fee charged - earlier per-unit fee ${fmt(s.prev.level)}) = ${fmt(money, s.cur)} over ${units} unit(s)`, confidence: lowBase ? 'verify baseline first' : rows.length >= 2 * p.minRun ? 'consistent' : 'limited', status: closed ? 'fee went back to the earlier level on ' + s.next.rows[0].day : 'still at the new level in the last row of the file', ...refList(rows, rows[0].file, p.maxRefs), refsFiles: [...new Set(rows.map((x) => x.file))], doesNotProve: NOT_PROVE.D1, assumptions: ['Per-unit fee = fee amount / quantity from the line or its item line.', 'The earlier level is taken from at least ' + p.minBase + ' earlier lines.'], claimable: !lowBase });
    const F = findings[findings.length - 1];
    if (refLines) { F.grossMoney = r2(grossMoney); F.refundLines = refLines; F.formula += `. Fee reversals found in the file for ${refLines} of these line(s) (${fmt(refAmt, s.cur)}) were deducted (before deduction: ${fmt(grossMoney, s.cur)}).`; F.assumptions.push('Fee reversals are matched by order, item, SKU and fee description, and deducted up to the amount charged.'); }
    if (lowBase) { F.baselineWarning = true; F.assumptions.push(`The earlier per-unit fee (${fmt(s.prev.level)}) is under ${p.baselineMinRatioPct}% of the new level (${fmt(s.seg.level)}). A near-zero earlier fee can come from a promotion, a rounding line or a different fee structure, so verify what the earlier level was before you rely on this amount. Not counted in totals.`); }
    if (renameNotes.has(s.sku)) F.assumptions.push(...renameNotes.get(s.sku));
  }
  // ---- D4 charged vs preview, D3 dims
  let preview = null;
  if (input.feePreview) { preview = parseFeePreview(input.feePreview); if (!preview.ok) { health.rulesNotRun.push({ rules: ['D3', 'D4'], reason: preview.message }); preview = null; } }
  else health.rulesNotRun.push({ rules: ['D3', 'D4'], reason: 'No Fee Preview file was provided.' });
  // P2-1: a SKU listed for more than one marketplace (or twice with different figures) cannot be matched to a settlement line without guessing, so it is held
  const prevBy = new Map(), ambigPrev = new Set();
  if (preview) { for (const r of preview.rows) { const q = prevBy.get(r.sku); if (q && (q.store !== r.store || q.expectedFee !== r.expectedFee || q.currency !== r.currency || q.longest !== r.longest || q.weight !== r.weight)) ambigPrev.add(r.sku); prevBy.set(r.sku, r); }
    for (const k of ambigPrev) prevBy.delete(k);
    if (ambigPrev.size) health.dataQuality.push(`${ambigPrev.size} SKU(s) appear in the Fee Preview more than once with different marketplace or figures (for example ${[...ambigPrev].slice(0, 3).map((x) => String(x).slice(0, 40)).join(', ')}). D3, D4 and D9 are held for these SKUs, because the tool cannot tell which row belongs to which settlement line.`); }
  if (preview) {
    const feeSkus = new Set([...series.keys()].map((k) => k.split('\u0000')[0])); const miss = [...feeSkus].filter((x) => !prevBy.has(x));
    health.coverage = { ...(health.coverage ?? {}), settlementSkus: feeSkus.size, previewSkus: prevBy.size, settlementSkusMissingFromPreview: miss.length };
    if (feeSkus.size && miss.length === feeSkus.size) health.dataQuality.push(`None of the ${feeSkus.size} SKUs with fee lines in the settlement files appear in the Fee Preview file. It may belong to another account or marketplace, so D3, D4 and D9 will find nothing.`);
    else if (feeSkus.size && miss.length / feeSkus.size >= 0.5) health.dataQuality.push(`${miss.length} of ${feeSkus.size} SKUs with fee lines in the settlement files are not in the Fee Preview file. Checks that need the Fee Preview skip them.`);
    const pcur = [...new Set(preview.rows.map((r) => r.currency).filter(Boolean))]; if (pcur.length && curs.length && !pcur.some((c) => curs.includes(c))) health.dataQuality.push(`The Fee Preview is in ${pcur.join(', ')} but the settlement files are in ${curs.join(', ')}. Charged and expected fees are not compared across currencies.`);
    health.rulesRun.push('D4');
    if (!preview.columnsPresent.includes('expected-fulfillment-fee-per-unit') && !preview.columnsPresent.includes('expected-domestic-fulfilment-fee-per-unit')) health.rulesNotRun.push({ rules: ['D4'], reason: 'The Fee Preview file has no expected fulfilment fee column.' });
    else for (const [k, arr] of series) {
      const [sku, desc, cur] = k.split('\u0000'); if (!/perunit/i.test(desc.replace(/[^a-z]/gi, ''))) continue;
      const pr = prevBy.get(sku); if (ambigPrev.has(sku)) { unchecked.push({ rule: 'D4', sku, reason: 'This SKU is listed in the Fee Preview more than once with different marketplace or figures, so it is held.' }); continue; }
      if (!pr || pr.expectedFee == null) { unchecked.push({ rule: 'D4', sku, reason: 'This SKU is not in the Fee Preview file or has no expected fee.' }); continue; }
      if (pr.currency && pr.currency !== cur) { unchecked.push({ rule: 'D4', sku, reason: `Currency differs (settlement ${cur}, Fee Preview ${pr.currency}).` }); continue; }
      const lastSeg = (lastSegOf.get(k)?.rows) ?? [];
      if (lastSeg.length < p.minRun) { unchecked.push({ rule: 'D4', sku, reason: 'The latest fee level has fewer than ' + p.minRun + ' lines.' }); continue; }
      const lvl = lastSegOf.get(k).level; const gap = lvl - pr.expectedFee;
      if (gap >= Math.max(p.previewTolAbs, pr.expectedFee * p.previewTolPct / 100)) {
        const money = lastSeg.reduce((a, x) => a + x.q * (x.unit - pr.expectedFee) * (1 - x.refFrac), 0); const units = lastSeg.reduce((a, x) => a + x.q, 0);
        findings.push({ id: `D4:${sku}:${lastSeg[0].day}`, rule: 'D4', kind: 'charged_vs_preview', sku, firstDay: lastSeg[0].day, lastDay: lastSeg[lastSeg.length - 1].day, currency: cur, feeLine: desc, units, orders: new Set(lastSeg.map((x) => x.orderId)).size, baselinePerUnit: r4(pr.expectedFee), newPerUnit: r4(lvl), deltaPerUnit: r4(gap), money: r2(money), title: `${sku}: charged ${fmt(lvl)} per unit, Fee Preview expects ${fmt(pr.expectedFee)}`, formula: `sum over ${lastSeg.length} fee line(s) of units x (per-unit fee charged - Fee Preview ${pr.expectedFeeColumn} ${fmt(pr.expectedFee)}) = ${fmt(money, cur)}`, confidence: 'estimate-based', ...refList(lastSeg, lastSeg[0].file, p.maxRefs), refsFiles: [...new Set(lastSeg.map((x) => x.file))], doesNotProve: NOT_PROVE.D4, assumptions: ['The Fee Preview is an estimate and can be up to 72 hours old (Amazon documentation).', 'Column used: ' + pr.expectedFeeColumn + '. Fees for Pan-European or cross-border (EFN) sales are not compared.'], claimable: true });
      }
    }
  }
  let packV = null; const tierCross = [];
  if (input.rulePack != null && input.rulePack !== '') { const asOfDay = input.asOf || all.map((x) => x.day).filter(Boolean).sort().pop(); packV = validatePack(input.rulePack, asOfDay, mkts); if (packV.ok && packV.pack.currency && curs.length && !curs.includes(packV.pack.currency)) packV = { ok: false, reason: `The rule pack is in ${packV.pack.currency} but the settlement files are in ${curs.join(', ')}. Tier fees are not compared across currencies. It is held.` }; if (!packV.ok) health.rulesNotRun.push({ rules: ['D9'], reason: packV.reason }); }
  else health.rulesNotRun.push({ rules: ['D9'], reason: 'No dated, sourced size-tier table was loaded. No tier table is built in because none has been verified, so a tier change is not checked.' });
  if (preview && input.declared) {
    health.rulesRun.push('D3');
    const toCm = (v, u) => ({ cm: v, centimeters: v, centimetre: v, centimetres: v, in: v * 2.54, inch: v * 2.54, inches: v * 2.54 })[String(u).toLowerCase()];
    const toKg = (v, u) => ({ kg: v, kilograms: v, kilogram: v, g: v / 1000, grams: v / 1000, lb: v * 0.45359237, lbs: v * 0.45359237, pounds: v * 0.45359237, oz: v * 0.0283495231, ounces: v * 0.0283495231 })[String(u).toLowerCase()];
    for (const d of input.declared) {
      const sku = String(d.sku ?? ''); const pr = prevBy.get(sku);
      if (ambigPrev.has(sku)) { unchecked.push({ rule: 'D3', sku, reason: 'This SKU is listed in the Fee Preview more than once with different marketplace or figures, so it is held.' }); continue; }
      if (!pr) { unchecked.push({ rule: 'D3', sku, reason: 'This SKU is not in the Fee Preview file.' }); continue; }
      const dl = [d.longest, d.median, d.shortest].map((v) => toCm(Number(v), d.dimUnit)); const dw = toKg(Number(d.weight), d.weightUnit);
      const bad = dl.some((v) => v == null || !Number.isFinite(v) || v <= 0 || v > 300) || dw == null || !Number.isFinite(dw) || dw <= 0 || dw > 100;
      if (bad) { unchecked.push({ rule: 'D3', sku, reason: 'Your declared dimensions or weight are missing, use an unknown unit, or are outside a plausible range (sides up to 300 cm, weight up to 100 kg). Check the units.' }); continue; }
      const fl = [pr.longest, pr.median, pr.shortest].map((v) => (v == null ? null : toCm(v, pr.dimUnit))); const fw = pr.weight == null ? null : toKg(pr.weight, pr.weightUnit);
      if (fl.some((v) => v == null) || fw == null) { unchecked.push({ rule: 'D3', sku, reason: 'The Fee Preview row lacks dimensions, weight or a recognised unit.' }); continue; }
      const dsort = [...dl].sort((a, b) => b - a), fsort = [...fl].sort((a, b) => b - a);
      const rel = (a, b) => Math.abs(a - b) / b * 100; const diffs = [];
      const names = ['longest', 'median', 'shortest'];
      dsort.forEach((v, i) => { const e = rel(fsort[i], v); if (e > p.dimTolPct) diffs.push(`${names[i]} side: Fee Preview ${r2(fsort[i])} cm, yours ${r2(v)} cm`); });
      if (packV?.ok) { const tf = tierOf(packV.pack, fl, fw), td = tierOf(packV.pack, dl, dw); if (!tf || !td) unchecked.push({ rule: 'D9', sku, reason: 'The dimensions are outside every tier in the loaded rule pack, so no tier could be named.' }); else if (tf.name !== td.name) tierCross.push({ sku, tf, td }); }
      const we = rel(fw, dw); if (we > p.dimTolPct) diffs.push(`weight: Fee Preview ${r4(fw)} kg, yours ${r4(dw)} kg`);
      if (diffs.length) {
        const bigger = fw > dw || fsort[0] > dsort[0];
        findings.push({ id: `D3:${sku}`, rule: 'D3', kind: 'dimension_mismatch', sku, firstDay: null, currency: null, money: null, units: null, title: `${sku}: Amazon's dimensions or weight differ from yours`, formula: diffs.join('; ') + `. Tolerance ${p.dimTolPct}%.`, confidence: 'depends on your numbers', direction: bigger ? 'Amazon larger than yours (can raise the fee tier)' : 'Amazon smaller than yours', refs: [], refsTotal: 0, refsTruncated: false, doesNotProve: NOT_PROVE.D3, assumptions: ['Your declared values are taken as true.', 'A size tier or weight band can only be named if a dated tier table is loaded. None is loaded, so no money figure is given.'], claimable: false, linkedFees: findings.filter((f) => f.sku === sku && (f.rule === 'D1' || f.rule === 'D4')).map((f) => f.id) });
      }
    }
  } else if (preview) health.rulesNotRun.push({ rules: ['D3'], reason: 'No declared dimensions were provided.' });
  // ---- D9 size-tier crossing (needs a valid rule pack AND declared dimensions AND a Fee Preview). Estimate only, never claimable.
  if (packV?.ok && preview && input.declared) {
    health.rulesRun.push('D9'); const pk = packV.pack; const cur0 = pk.currency;
    for (const c of tierCross) {
      const rowsS = []; for (const [k, arr] of series) { const [sku, desc, cur] = k.split('\u0000'); if (sku === c.sku && /perunit/i.test(desc.replace(/[^a-z]/gi, '')) && (!cur0 || cur === cur0)) rowsS.push(...arr); }
      const delta = c.tf.fee - c.td.fee; const units = rowsS.reduce((a, x) => a + x.q, 0);
      const est = r2(units * delta);
      if (!(delta > 0)) { explained.push({ rule: 'D9', sku: c.sku, firstDay: null, text: `${c.sku}: the tier from your dimensions (${c.td.name}) costs the same or more than the Fee Preview tier (${c.tf.name}). Not flagged.` }); continue; }
      findings.push({ id: `D9:${c.sku}`, rule: 'D9', kind: 'tier_crossing', sku: c.sku, firstDay: rowsS.length ? rowsS.map((x) => x.day).sort()[0] : null, currency: cur0, units, orders: new Set(rowsS.map((x) => x.orderId)).size, money: null, extraMoney: est, title: `${c.sku}: Fee Preview puts it in "${c.tf.name}", your measurements put it in "${c.td.name}"`, formula: `tier from Fee Preview dimensions: ${c.tf.name} (fee ${fmt(c.tf.fee)}); tier from your dimensions: ${c.td.name} (fee ${fmt(c.td.fee)}); difference ${fmt(delta)} per unit x ${units} per-unit fee line unit(s) in these files = ${fmt(est)} if the Fee Preview tier applied to all of them (estimate, not a charge found in the file)`, confidence: 'depends on your numbers and the rule pack', claimable: false, ...refList(rowsS, rowsS[0]?.file ?? 0, p.maxRefs), refsFiles: [...new Set(rowsS.map((x) => x.file))], doesNotProve: NOT_PROVE.D9, assumptions: [`Tier table from rule pack "${pk.label || pk.id}", source: ${pk.source}, reviewed ${pk.reviewedOn}, expires ${pk.expiresOn}. Its values were entered by you and are not checked by this tool.`, 'Your declared dimensions are taken as true.', 'The Fee Preview shows the current state, not the dates Amazon began using it. The amount counts every per-unit fee line in the files.'], linkedFees: findings.filter((f) => f.sku === c.sku && (f.rule === 'D1' || f.rule === 'D4')).map((f) => f.id) });
    }
  }

  // ---- D5 referral rate
  const items = new Map();
  for (const x of all) { if (!x.sku || !x.orderId || x.t == null) continue; const key = x.orderId + '|' + x.orderItemCode + '|' + x.sku + '|' + x.currency; let it = items.get(key); if (!it) { it = { sku: x.sku, cur: x.currency, price: 0, comm: 0, qty: null, rows: [], t: x.t, day: x.day, order: x.orderId }; items.set(key, it); }
    if (x.desc === 'Principal' && x.amount > 0 && !/refund/i.test(x.type)) { it.price += x.amount; if (x.qty) it.qty = x.qty; it.rows.push(x); }
    if (x.desc === 'Commission' && x.amount < 0 && !/refund/i.test(x.type)) { it.comm += -x.amount; it.rows.push(x); it.t = Math.min(it.t, x.t); } }
  const rs = new Map(); for (const it of items.values()) { if (it.price <= 0 || it.comm <= 0 || !it.qty) continue; const k = it.sku + '\u0000' + it.cur; if (!rs.has(k)) rs.set(k, []); rs.get(k).push({ ...it, rate: it.comm / it.price * 100, unitPrice: it.price / it.qty }); }
  health.rulesRun.push('D5');
  for (const [k, arr] of rs) {
    const [sku, cur] = k.split('\u0000'); arr.sort((a, b) => a.t - b.t || (a.order < b.order ? -1 : 1));
    if (arr.length < p.minBase + p.minRun) { unchecked.push({ rule: 'D5', sku, reason: `Only ${arr.length} priced order line(s). At least ${p.minBase + p.minRun} are needed to see a rate step.` }); continue; }
    const near = (a, b) => Math.abs(a - b) < 0.3; let level = arr[0].rate, seg = [arr[0]]; const segs = []; let i = 1;
    while (i < arr.length) { const x = arr[i]; if (near(x.rate, level)) { seg.push(x); i++; continue; } let ok = i + p.minRun <= arr.length && Math.abs(x.rate - level) >= p.refStepPts; if (ok) for (let j = 1; j < p.minRun; j++) if (!near(arr[i + j].rate, x.rate)) { ok = false; break; } if (ok && seg.length >= p.minBase) { segs.push({ level, rows: seg }); seg = [x]; level = x.rate; i++; } else i++; }
    segs.push({ level, rows: seg });
    for (let s = 1; s < segs.length; s++) {
      const a = segs[s - 1], b = segs[s]; if (b.rows.length < p.minRun) continue;
      const pa = median(a.rows.map((x) => x.unitPrice)), pb = median(b.rows.map((x) => x.unitPrice));
      if (Math.abs(pb - pa) / pa * 100 > p.priceBandPct) { explained.push({ rule: 'D5', sku, firstDay: b.rows[0].day, text: `${sku}: the referral rate moved from ${r2(a.level)}% to ${r2(b.level)}% when the item price moved from ${fmt(pa)} to ${fmt(pb)}. Rates can change with price band, so this is listed but not flagged.` }); continue; }
      if (b.level < a.level) { explained.push({ rule: 'D5', sku, firstDay: b.rows[0].day, text: `${sku}: the referral rate went down from ${r2(a.level)}% to ${r2(b.level)}%. Not flagged.` }); continue; }
      const money = b.rows.reduce((acc, x) => acc + (x.comm - x.price * a.level / 100), 0); const rowsAll = b.rows.flatMap((x) => x.rows);
      findings.push({ id: `D5:${sku}:${b.rows[0].day}`, rule: 'D5', kind: 'referral_rate_step', sku, firstDay: b.rows[0].day, lastDay: b.rows[b.rows.length - 1].day, currency: cur, units: b.rows.reduce((x, y) => x + y.qty, 0), orders: b.rows.length, baselineRatePct: r2(a.level), newRatePct: r2(b.level), deltaPerUnit: null, money: r2(money), title: `${sku}: referral rate went from ${r2(a.level)}% to ${r2(b.level)}% on ${b.rows[0].day} at a similar price`, formula: `sum over ${b.rows.length} order line(s) of (commission charged - item price x ${r2(a.level)}%) = ${fmt(money, cur)}. Rate = commission / item price from the same order line (derived by this tool).`, confidence: b.rows.length >= 2 * p.minRun ? 'consistent' : 'limited', ...refList(rowsAll, rowsAll[0].file, p.maxRefs), refsFiles: [...new Set(rowsAll.map((x) => x.file))], doesNotProve: NOT_PROVE.D5, assumptions: ['Item price = Principal line; promotions and taxes are not separated.', 'Item price in the two periods is within ' + p.priceBandPct + '% (median unit price).'], claimable: true });
    }
  }

  // ---- D6 surcharge recompute (seller inputs required)
  const sc = input.surcharge;
  if (sc) {
    const okIn = sc.descPattern && Number.isFinite(Number(sc.ratePct)) && Number(sc.ratePct) > 0 && Number(sc.ratePct) <= 50 && /^\d{4}-\d{2}-\d{2}$/.test(sc.startDate) && sc.startDate >= '2000-01-01' && sc.startDate <= '2100-12-31' && !Number.isNaN(Date.parse(sc.startDate + 'T00:00:00Z')) && new Date(sc.startDate + 'T00:00:00Z').toISOString().slice(0, 10) === sc.startDate && sc.startDate && /^\d{4}-\d{2}-\d{2}$/.test(sc.startDate) && String(sc.source || '').trim().length >= 5;
    if (!okIn) health.rulesNotRun.push({ rules: ['D6'], reason: 'Surcharge check needs: a line description pattern, a rate, a start date (YYYY-MM-DD) and a source for the rate (a link or document name). The rate must be above 0 and at most 50 percent, and the date a real calendar day. The rate is never built in because it is not verified.' });
    else {
      health.rulesRun.push('D6'); const re = safePattern(sc.descPattern);
      if (!re) health.rulesNotRun.push({ rules: ['D6'], reason: 'The description pattern is not accepted (plain text, at most 80 characters, no nested or grouped repeats).' });
      else {
        const baseBy = new Map(); const seenBase = new Set(); for (const x of all) if (x.cls === 'fba_fee' && charge(x)) { const id = [x.type, x.orderId, x.orderItemCode, x.shipmentId, x.sku, x.desc, x.amount, x.day, x.currency].join('|'); if (seenBase.has(id)) continue; seenBase.add(id); const k = x.orderId + '|' + x.orderItemCode + '|' + x.currency; baseBy.set(k, (baseBy.get(k) || 0) + -x.amount); }
        const bySku = new Map();
        for (const x of all) { if (x.cls === 'fba_fee' || !charge(x) || !re.test(x.desc) || !x.sku || x.day == null || x.day < sc.startDate) continue; const base = baseBy.get(x.orderId + '|' + x.orderItemCode + '|' + x.currency); if (!base) continue; const exp = r2(base * Number(sc.ratePct) / 100); const gap = -x.amount - exp; if (Math.abs(gap) <= p.surchargeTolAbs) continue; if (!bySku.has(x.sku)) bySku.set(x.sku, []); bySku.get(x.sku).push({ ...x, exp, gap }); }
        for (const [sku, rows] of bySku) { const pos = rows.filter((x) => x.gap > 0); if (pos.length < 1) continue; const money = pos.reduce((a, x) => a + x.gap, 0); const cur = pos[0].currency;
          findings.push({ id: `D6:${sku}:${pos[0].day}`, rule: 'D6', kind: 'surcharge_mismatch', sku, firstDay: pos.map((x) => x.day).sort()[0], currency: cur, units: pos.reduce((a, x) => a + (x.qty || 0), 0) || null, orders: pos.length, money: r2(money), title: `${sku}: surcharge lines are higher than ${sc.ratePct}% of the FBA fees`, formula: `sum over ${pos.length} line(s) of (surcharge charged - ${sc.ratePct}% x FBA fee lines of the same order line) = ${fmt(money, cur)}. Rate ${sc.ratePct}% from ${sc.startDate}, source you gave: ${String(sc.source).slice(0, 200)} (unverified).`, confidence: 'depends on your inputs', ...refList(pos, pos[0].file, p.maxRefs), refsFiles: [...new Set(pos.map((x) => x.file))], doesNotProve: NOT_PROVE.D6, assumptions: ['Rate, start date and base (all FBA fee lines of the order line) come from you or the engine, not from Amazon.'], claimable: true }); }
      }
    }
  } else health.rulesNotRun.push({ rules: ['D6'], reason: 'No surcharge rate, start date and source were entered.' });

  // ---- D7 unclassified / unattributable
  health.rulesRun.push('D7');
  const unk = new Map();
  for (const x of all) { const un = x.cls === 'unclassified' || isOtherLike(x.desc); if (!un) continue; if (/^(order|refund)$/i.test(x.type) && x.cls !== 'unclassified') continue; const k = x.amountType + '\u0000' + x.desc + '\u0000' + x.currency; if (!unk.has(k)) unk.set(k, { rows: [], sum: 0, noRef: 0 }); const u = unk.get(k); u.rows.push(x); u.sum += x.amount; if (!x.orderId && !x.sku) u.noRef++; }
  const known = new Set(['promotion', 'shipping', 'tax', 'itemprice']);
  for (const [k, u] of unk) { const [at, d, cur] = k.split('\u0000'); if (u.rows.every((x) => /^(order|refund)$/i.test(x.type)) && !isOtherLike(d) && u.noRef === 0) continue; if (u.sum >= 0 && u.rows.length < 1) continue;
    findings.push({ id: `D7:${d || '(blank)'}:${u.rows[0].day ?? ''}`, rule: 'D7', kind: 'unclassified_lines', sku: null, firstDay: u.rows.map((x) => x.day).filter(Boolean).sort()[0] ?? null, currency: cur, units: null, orders: null, money: u.sum < 0 ? r2(-u.sum) : null, netAmount: r2(u.sum), title: `${u.rows.length} line(s) "${d || '(blank)'}" (${at || 'no type'}) total ${fmt(u.sum, cur)}${u.noRef ? `, ${u.noRef} without an order or SKU` : ''}`, formula: `sum of ${u.rows.length} line(s) = ${fmt(u.sum, cur)}. Lines without order-id and SKU cannot be linked to an order.`, confidence: 'listing only', ...refList(u.rows, u.rows[0].file, p.maxRefs), refsFiles: [...new Set(u.rows.map((x) => x.file))], doesNotProve: NOT_PROVE.D7, assumptions: ['The description is not in this tool\'s dictionary (unofficial list) or looks like a catch-all.'], claimable: false });
  }
  // ---- D8 duplicates
  health.rulesRun.push('D8'); const dk = new Map();
  for (const x of all) { if (!x.orderId || x.cls === 'unclassified' && !x.desc) continue; const k = [x.file < 0 ? '' : '', x.type, x.orderId, x.orderItemCode, x.shipmentId, x.adjustmentItemId, x.sku, x.amountType, x.desc, x.amount, x.day, x.qty, x.currency].join('|'); if (!dk.has(k)) dk.set(k, []); dk.get(k).push(x); }
  for (const arr of dk.values()) { if (arr.length < 2) continue; const x = arr[0]; if (x.cls === 'item_price' && !charge(x)) { /* identical item price lines also reported */ }
    const extra = arr.slice(1); const money = x.amount < 0 ? -x.amount * extra.length : null;
    findings.push({ id: `D8:${x.orderId}:${x.desc}:${x.line}`, rule: 'D8', kind: 'identical_lines', sku: x.sku || null, firstDay: x.day, currency: x.currency, units: null, orders: 1, money: money == null ? null : r2(money), title: `${x.orderId}: "${x.desc}" ${fmt(x.amount, x.currency)} appears ${arr.length} times with every field identical`, formula: `${arr.length} identical lines; if all but one were duplicates the amount would be ${money == null ? 'not a charge' : fmt(money, x.currency)}`, confidence: 'listing only', ...refList(arr, x.file, p.maxRefs), refsFiles: [...new Set(arr.map((y) => y.file))], doesNotProve: NOT_PROVE.D8, assumptions: ['Compared on type, order, item code, shipment, adjustment item, SKU, amount type, description, amount, posting day, quantity and currency.'], claimable: false });
  }
  // claim window (seller input only)
  if (input.claimWindow && (Number(input.claimWindow.days) > 3650 || Number(input.claimWindow.days) < 0)) health.dataQuality.push('The claim window you entered is outside 1 to 3650 days, so it was ignored.');
  if (input.claimWindow && Number(input.claimWindow.days) > 0 && Number(input.claimWindow.days) <= 3650 && input.claimWindow.asOf && String(input.claimWindow.source || '').trim()) {
    const asOfRaw = String(input.claimWindow.asOf); const asOfOk = /^\d{4}-\d{2}-\d{2}$/.test(asOfRaw) && asOfRaw >= '2000-01-01' && asOfRaw <= '2100-12-31' && new Date(asOfRaw + 'T00:00:00Z').toISOString().slice(0, 10) === asOfRaw; if (!asOfOk) health.dataQuality.push('The "as of" date for the claim window is not a real calendar day between 2000 and 2100, so the window was ignored.');
    const asOf = asOfOk ? Date.parse(asOfRaw + 'T00:00:00Z') : NaN; for (const f of findings) { if (!f.firstDay || !Number.isFinite(asOf)) continue; const age = (asOf - Date.parse(f.firstDay + 'T00:00:00Z')) / 86400000; f.deadline = { date: new Date(Date.parse(f.firstDay + 'T00:00:00Z') + Number(input.claimWindow.days) * 86400000).toISOString().slice(0, 10), daysLeft: Math.max(0, Math.floor(Number(input.claimWindow.days) - age)), windowPassed: Number(input.claimWindow.days) - age < 0, basis: `${input.claimWindow.days} days from the first posted date, a window you entered (source you gave: ${String(input.claimWindow.source).slice(0, 120)}). This tool does not know Amazon's real window.` }; if (age > Number(input.claimWindow.days)) f.windowNote = `Starts ${Math.floor(age)} days before ${input.claimWindow.asOf}, which is longer than the ${input.claimWindow.days}-day window you entered (source you gave: ${String(input.claimWindow.source).slice(0, 120)}). Part of this may fall outside it.`; }
  }
  { const bad = new Set(badFiles); for (const f of findings) { const fl = new Set([...(f.refs || []).map((r) => r.file), ...(f.refsFiles || [])]); if ([...fl].some((x) => bad.has(x))) { f.unreliable = true; f.claimable = false; f.confidence = 'not reliable: file does not add up'; f.assumptions = [...(f.assumptions || []), 'The settlement file these lines come from does not add up to its own stated total, so rows may be missing or unreadable. Not counted in totals.']; } } }
  // P2-4: without a readable summary total the file's completeness is unchecked, so its findings are shown but never claimable or added to totals
  if (unverifiedFiles.length) { const uv = new Set(unverifiedFiles); for (const f of findings) { if (f.unreliable) continue; const fl = new Set([...(f.refs || []).map((r) => r.file), ...(f.refsFiles || [])]); if (!fl.size || [...fl].some((x) => uv.has(x))) { f.unverified = true; f.claimable = false; f.confidence = 'not claimable: completeness of the file was not checked'; f.assumptions = [...(f.assumptions || []), 'The settlement file has no readable summary total, so the tool could not check that no rows are missing. Not counted in totals.']; } } }
  findings.sort((a, b) => (b.money ?? -1) - (a.money ?? -1) || (a.id < b.id ? -1 : 1));
  const totalsByCurrency = {}; for (const f of findings) if (f.claimable && f.money) totalsByCurrency[f.currency] = r2((totalsByCurrency[f.currency] || 0) + f.money);
  health.coverage = { ...(health.coverage ?? {}), rowsUsed: all.length, feeLinesUsed: fee.length, skusWithEnoughData: activeSkus.size, marketplaces: mkts, currencies: curs };
  return { ok: true, reliable: badFiles.length === 0 && unverifiedFiles.length === 0, completenessChecked: unverifiedFiles.length === 0, dataQuality: health.dataQuality, findings, explained, unchecked, health, params: p, totalsByCurrency, totalsNote: 'Totals add findings by currency. Findings can overlap (for example a step and a preview gap on the same SKU), so the sum can double count. Use the list, not the sum, for a case.' };
}
