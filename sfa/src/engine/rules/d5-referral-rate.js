// D5: referral rate step at a similar price.
import { r2, median, within, fmt, refList, NOT_PROVE, plainToken, pl, vb, RunMedian } from '../shared.js';
import { identityId } from '../identity.js';

export function runD5(c) {
  const { p, all } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  const items = new Map();
  for (const x of all) { if (!x.sku || !x.orderId || x.t == null) continue; const key = x.orderId + '|' + x.orderItemCode + '|' + x.sku + '|' + x.currency; let it = items.get(key); if (!it) { it = { sku: x.sku, cur: x.currency, mkt: x.marketplace ?? '', price: 0, comm: 0, qty: null, rows: [], t: x.t, day: x.day, order: x.orderId }; items.set(key, it); }
    if (x.cls === 'item_price' && x.desc === 'Principal' && x.amount > 0 && !/refund/i.test(x.type)) { it.price += x.amount; if (x.qty) it.qty = x.qty; it.rows.push(x); }
    if (x.cls === 'referral_fee' && x.desc === 'Commission' && x.amount < 0 && !/refund/i.test(x.type)) { it.comm += -x.amount; it.rows.push(x); it.t = Math.min(it.t, x.t); } }
  const rs = new Map(); for (const it of items.values()) { if (it.price <= 0 || it.comm <= 0 || !it.qty) continue; const k = it.sku + '\u0000' + it.cur + '\u0000' + it.mkt; /* a rate history is one SKU in one marketplace and currency */ if (!rs.has(k)) rs.set(k, []); rs.get(k).push({ ...it, rate: it.comm / it.price * 100, unitPrice: it.price / it.qty }); }
  health.rulesRun.push('D5');
  for (const [k, arr] of rs) {
    const [sku, cur, mkt] = k.split('\u0000'); arr.sort((a, b) => a.t - b.t || (a.order < b.order ? -1 : 1));
    if (arr.length < p.minBase + p.minRun) { unchecked.push({ rule: 'D5', sku, whatWouldUnlockIt: 'Upload settlement files that cover more of the period.', reason: `Only ${pl(arr.length, 'priced order line', 'priced order lines')}. At least ${p.minBase + p.minRun} are needed to see a rate step.` }); continue; }
    const near = (a, b) => Math.abs(a - b) < 0.3;
    // The level is the running median of the segment, never one row: a cent-rounded cheap first line (or any outlier)
    // must not pin the baseline (C8 MISS1/FP4). A step is judged on the candidate run's AGGREGATE rate
    // (sum of commissions over sum of prices): commission is charged in whole cents, so a per-line rate carries up to
    // half a cent of rounding and a nominal 0.5pt step can realize below 0.5pt on rounded lines. sig is the statistical
    // rounding noise (uniform half-cent, sd 0.289 cents, over the summed prices): flag only when the change is at least
    // 2 sigma above pure rounding noise AND within 3 sigma of the guaranteed threshold. A real change below the
    // threshold does not pass (C8 FP3); constant-rate rounding noise does not pass (C8 FP1).
    const sdOf = (rows) => { const sp = rows.reduce((a, y) => a + y.price, 0); return sp > 0 ? 0.00289 * Math.sqrt(rows.length) / sp * 100 : 0; }; // 0.00289 EUR = sd of uniform +-0.5 cent rounding
    // Establish the first level from the first minBase lines before judging any change: one outlier line (a cent-rounded
    // cheap line can read a full point off) must not pin the baseline, and with a bad level even real steps read as
    // 'near' and vanish silently (C8 MISS1).
    let rm = new RunMedian(); let seg = []; let i = 0;
    while (i < arr.length && seg.length < p.minBase) { seg.push(arr[i]); rm.add(arr[i].rate); i++; }
    let level = rm.median(); const segs = [];
    // A line inside the establishment window a full step away from the median means the change began before a
    // minBase baseline existed: re-enter it as a candidate (confirms stay blocked while the baseline is short),
    // which drives the honest 'not checked' note (B10) instead of a polluted level.
    const early = seg.filter((y) => Math.abs(y.rate - level) >= p.refStepPts);
    if (early.length) { seg = seg.filter((y) => Math.abs(y.rate - level) < p.refStepPts); rm = new RunMedian(); for (const y of seg) rm.add(y.rate); level = rm.median(); }
    const earlySet = new Set(early); const work = early.concat(arr.slice(i)); let wi = 0;
    // Boundary rows a step away whose run check fails are kept in 'skipped'; when a later row confirms the new level,
    // skipped rows near that level join its segment (contiguous: within the look-ahead window). Without this the
    // segment starts late, firstDay is wrong and the money misses the boundary rows (round 6: 0.5pt steps).
    const skipped = []; // { row, i }: boundary rows the look-ahead rejected, with their position
    while (wi < work.length) { const x = work[wi]; if (near(x.rate, level)) { seg.push(x); rm.add(x.rate); level = rm.median(); wi++; continue; }
    const runRows = work.slice(wi, wi + p.minRun); const runMed = runRows.length ? median(runRows.map((y) => y.rate)) : x.rate;
    const rp = runRows.reduce((a, y) => a + y.price, 0); const runAgg = rp > 0 ? runRows.reduce((a, y) => a + y.comm, 0) / rp * 100 : x.rate;
    const sig = sdOf(runRows) + sdOf(seg); const dAgg = Math.abs(runAgg - level);
    let ok = runRows.length >= p.minRun && dAgg >= 2 * sig && dAgg + 3 * sig >= p.refStepPts; if (ok) for (let j = 1; j < p.minRun; j++) if (!near(work[wi + j].rate, runMed)) { ok = false; break; } if (ok && seg.length >= p.minBase) { segs.push({ level, rows: seg }); const back = skipped.filter((y) => y.i > wi - 2 * p.minRun && !earlySet.has(y.row) && near(y.row.rate, runAgg)).map((y) => y.row); skipped.length = 0; seg = [...back, x]; rm = new RunMedian(); for (const y of seg) rm.add(y.rate); level = rm.median(); wi++; } else { skipped.push({ row: x, i: wi }); wi++; } }
    segs.push({ level, rows: seg });
    // Honesty notes for the two silent misses (B10): nothing below is money and nothing is a finding.
    // Earlier side short: the first rate level never reached minBase lines, so a later change can never be confirmed.
    { let lead = 0; while (lead < arr.length && near(arr[lead].rate, level)) lead++;
      const rest = arr.slice(lead);
      if (segs.length === 1 && lead < p.minBase && rest.some((y) => Math.abs(y.rate - level) >= p.refStepPts)) unchecked.push({ rule: 'D5', sku, whatWouldUnlockIt: 'Upload settlement files that cover more of the period.', reason: `The earlier referral rate has only ${pl(lead, 'priced order line', 'priced order lines')}. At least ${p.minBase} are needed before a change can be confirmed, so the later lines are not flagged.` }); }
    // Later side short: the rate changed on the last 1..(minRun-1) lines and nothing followed. An unconfirmed change: listed, never flagged.
    { let t = 0; while (t < arr.length - 1 && !near(arr[arr.length - 1 - t].rate, level) && Math.abs(arr[arr.length - 1 - t].rate - level) >= p.refStepPts && near(arr[arr.length - 1 - t].rate, arr[arr.length - 1].rate)) t++;
      if (t >= 1 && t < p.minRun && seg.length >= p.minBase) unchecked.push({ rule: 'D5', sku, whatWouldUnlockIt: 'Upload settlement files that cover more of the period, so the new rate has at least ' + p.minRun + ' lines.', reason: `The referral rate changed on the last ${pl(t, 'priced order line', 'priced order lines')} of the file. That is too few lines to confirm a change, so it is listed as an unconfirmed change and not flagged.` }); }
    for (let s = 1; s < segs.length; s++) {
      const a = segs[s - 1], b = segs[s]; if (b.rows.length < p.minRun) continue;
      const pa = median(a.rows.map((x) => x.unitPrice)), pb = median(b.rows.map((x) => x.unitPrice));
      if (Math.abs(pb - pa) / pa * 100 > p.priceBandPct) { explained.push({ rule: 'D5', sku, firstDay: b.rows[0].day, text: `${plainToken(sku, 'One SKU')}: the referral rate moved from ${r2(a.level)}% to ${r2(b.level)}% when the item price moved from ${fmt(pa)} to ${fmt(pb)}. Rates can change with price band, so this is listed but not flagged.` }); continue; }
      if (b.level < a.level) { explained.push({ rule: 'D5', sku, firstDay: b.rows[0].day, text: `${plainToken(sku, 'One SKU')}: the referral rate went down from ${r2(a.level)}% to ${r2(b.level)}%. Not flagged.` }); continue; }
      // Baseline rate for money: commission = price x rate rounded to cents, so the rates consistent with every
      // baseline line form an interval; its midpoint is the MLE under uniform rounding noise (the same model the
      // step check's sigma uses). The per-line median can sit a cent-quantum off the true rate and the error
      // multiplies by every post-step line (eval seed 228). Median fallback when outliers empty the interval.
      const lo = Math.max(...a.rows.map((x) => (x.comm - 0.005) / x.price * 100)); const hi = Math.min(...a.rows.map((x) => (x.comm + 0.005) / x.price * 100));
      const baseR = r2(lo <= hi ? (lo + hi) / 2 : a.level);
      // Money: Amazon charges whole cents, so the counterfactual baseline commission is rounded per line, like the
      // charge it replaces (corpus seed 1002: unrounded accumulation drifts up to half a cent per line).
      const rc = (v) => Math.round((v + 1e-9) * 100) / 100; // 1e-9 absorbs float representation error at the half-cent boundary (39.9 x 15% = 5.984999... must round like the charge's integer-cent arithmetic)
      const money = b.rows.reduce((acc, x) => acc + (x.comm - rc(x.price * baseR / 100)), 0); const rowsAll = b.rows.flatMap((x) => x.rows);
      findings.push({ id: identityId('D5', [sku, b.rows[0].day]), marketplace: mkt || null, rule: 'D5', kind: 'referral_rate_step', sku, firstDay: b.rows[0].day, lastDay: b.rows[b.rows.length - 1].day, currency: cur, units: b.rows.reduce((x, y) => x + y.qty, 0), orders: b.rows.length, baselineRatePct: baseR, newRatePct: r2(b.level), deltaPerUnit: null, money: r2(money), title: `${plainToken(sku, 'One SKU')}: referral rate went from ${baseR}% to ${r2(b.level)}% on ${b.rows[0].day} at a similar price`, formula: `sum over ${pl(b.rows.length, 'order line', 'order lines')} of (commission charged - item price x ${baseR}% rounded to cents, as the charge would have been) = ${fmt(money, cur)}. Rate = commission / item price from the same order line (derived by this tool).`, confidence: b.rows.length >= 2 * p.minRun ? 'consistent' : 'limited', ...refList(rowsAll, rowsAll[0].file, p.maxRefs), refsFiles: [...new Set(rowsAll.map((x) => x.file))], doesNotProve: NOT_PROVE.D5, assumptions: ['Item price = Principal line; promotions and taxes are not separated.', 'Item price in the two periods is within ' + p.priceBandPct + '% (median unit price).'], proposal: 'review', referralCategoryStatus: 'not_determinable', referralCategory: null });
    }
  }

  return { findings, explained, unchecked, health };
}
