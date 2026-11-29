// D5: referral rate step at a similar price.
import { r2, median, within, fmt, refList, NOT_PROVE, plainToken, pl, vb } from '../shared.js';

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
    const near = (a, b) => Math.abs(a - b) < 0.3; let level = arr[0].rate, seg = [arr[0]]; const segs = []; let i = 1;
    while (i < arr.length) { const x = arr[i]; if (near(x.rate, level)) { seg.push(x); i++; continue; } let ok = i + p.minRun <= arr.length && Math.abs(x.rate - level) >= p.refStepPts; if (ok) for (let j = 1; j < p.minRun; j++) if (!near(arr[i + j].rate, x.rate)) { ok = false; break; } if (ok && seg.length >= p.minBase) { segs.push({ level, rows: seg }); seg = [x]; level = x.rate; i++; } else i++; }
    segs.push({ level, rows: seg });
    for (let s = 1; s < segs.length; s++) {
      const a = segs[s - 1], b = segs[s]; if (b.rows.length < p.minRun) continue;
      const pa = median(a.rows.map((x) => x.unitPrice)), pb = median(b.rows.map((x) => x.unitPrice));
      if (Math.abs(pb - pa) / pa * 100 > p.priceBandPct) { explained.push({ rule: 'D5', sku, firstDay: b.rows[0].day, text: `${plainToken(sku, 'One SKU')}: the referral rate moved from ${r2(a.level)}% to ${r2(b.level)}% when the item price moved from ${fmt(pa)} to ${fmt(pb)}. Rates can change with price band, so this is listed but not flagged.` }); continue; }
      if (b.level < a.level) { explained.push({ rule: 'D5', sku, firstDay: b.rows[0].day, text: `${plainToken(sku, 'One SKU')}: the referral rate went down from ${r2(a.level)}% to ${r2(b.level)}%. Not flagged.` }); continue; }
      const money = b.rows.reduce((acc, x) => acc + (x.comm - x.price * a.level / 100), 0); const rowsAll = b.rows.flatMap((x) => x.rows);
      findings.push({ id: `D5:${sku}:${b.rows[0].day}`, marketplace: mkt || null, rule: 'D5', kind: 'referral_rate_step', sku, firstDay: b.rows[0].day, lastDay: b.rows[b.rows.length - 1].day, currency: cur, units: b.rows.reduce((x, y) => x + y.qty, 0), orders: b.rows.length, baselineRatePct: r2(a.level), newRatePct: r2(b.level), deltaPerUnit: null, money: r2(money), title: `${plainToken(sku, 'One SKU')}: referral rate went from ${r2(a.level)}% to ${r2(b.level)}% on ${b.rows[0].day} at a similar price`, formula: `sum over ${pl(b.rows.length, 'order line', 'order lines')} of (commission charged - item price x ${r2(a.level)}%) = ${fmt(money, cur)}. Rate = commission / item price from the same order line (derived by this tool).`, confidence: b.rows.length >= 2 * p.minRun ? 'consistent' : 'limited', ...refList(rowsAll, rowsAll[0].file, p.maxRefs), refsFiles: [...new Set(rowsAll.map((x) => x.file))], doesNotProve: NOT_PROVE.D5, assumptions: ['Item price = Principal line; promotions and taxes are not separated.', 'Item price in the two periods is within ' + p.priceBandPct + '% (median unit price).'], proposal: 'review', referralCategoryStatus: 'not_determinable', referralCategory: null });
    }
  }

  return { findings, explained, unchecked, health };
}
