// D6: surcharge recompute from seller inputs.
import { r2, fmt, refList, NOT_PROVE, plainToken, pl, vb } from '../shared.js';
import { safePattern } from '../../rulepack.js';
import { identityId } from '../identity.js';

export function runD6(c) {
  const { p, input, all, charge, fee } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  const sc = input.surcharge;
  if (sc) {
    const okIn = sc.descPattern && Number.isFinite(Number(sc.ratePct)) && Number(sc.ratePct) > 0 && Number(sc.ratePct) <= 50 && /^\d{4}-\d{2}-\d{2}$/.test(sc.startDate) && sc.startDate >= '2000-01-01' && sc.startDate <= '2100-12-31' && !Number.isNaN(Date.parse(sc.startDate + 'T00:00:00Z')) && new Date(sc.startDate + 'T00:00:00Z').toISOString().slice(0, 10) === sc.startDate && sc.startDate && /^\d{4}-\d{2}-\d{2}$/.test(sc.startDate) && String(sc.source || '').trim().length >= 5;
    if (!okIn) health.rulesNotRun.push({ rules: ['D6'], whatWouldUnlockIt: 'Enter the line description pattern, the rate, the start date and where the rate came from.', reason: 'Surcharge check needs: a line description pattern, a rate, a start date (YYYY-MM-DD) and a source for the rate (a link or document name). The rate must be above 0 and at most 50 percent, and the date a real calendar day. The rate is never built in because it is not verified.' });
    else {
      health.rulesRun.push('D6'); const re = safePattern(sc.descPattern);
      if (!re) health.rulesNotRun.push({ rules: ['D6'], whatWouldUnlockIt: 'Enter a plain-text pattern of at most 80 characters.', reason: 'The description pattern is not accepted (plain text, at most 80 characters, no nested or grouped repeats).' });
      else {
        const baseBy = new Map(); const seenBase = new Set(); for (const x of all) if (x.cls === 'fba_fee' && charge(x)) { const id = [x.type, x.orderId, x.orderItemCode, x.shipmentId, x.sku, x.desc, x.amount, x.day, x.currency].join('|'); if (seenBase.has(id)) continue; seenBase.add(id); const k = x.orderId + '|' + x.orderItemCode + '|' + x.currency; baseBy.set(k, (baseBy.get(k) || 0) + -x.amount); }
        if ((c.mkts ?? []).length > 1) { const n = `The surcharge rate you entered (${Number(sc.ratePct)}%) was applied to every marketplace in the files: ${c.mkts.join(', ')}. If it applies to only some of them, the surcharge check is wrong for the others.`; health.dataQuality.push(n); health.notes.push(n); }
        // The fee-basis lines (fulfilment fee charges) behind each surcharge line, as data: the same order item and currency the expected amount was computed from.
        const basisBy = new Map(); { const seen = new Set(); for (const x of all) if (x.cls === 'fba_fee' && charge(x)) { const k = x.orderId + '|' + x.orderItemCode + '|' + x.currency, id = x.file + ':' + x.line; if (seen.has(id)) continue; seen.add(id); if (!basisBy.has(k)) basisBy.set(k, []); basisBy.get(k).push({ file: x.file, line: x.line, amount: x.amount }); } }
        const basisOf = (rows) => { const out = [], seen = new Set(); for (const x of rows) for (const b of basisBy.get(x.orderId + '|' + x.orderItemCode + '|' + x.currency) ?? []) { const id = b.file + ':' + b.line; if (!seen.has(id)) { seen.add(id); out.push(b); } } return { basisRows: out.slice(0, p.maxRefs), basisRowsTotal: out.length, basisRowsTruncated: out.length > p.maxRefs }; };
        const bySku = new Map();
        for (const x of all) { if (x.cls === 'fba_fee' || !charge(x) || !re.test(x.desc) || !x.sku || x.day == null || x.day < sc.startDate) continue; const base = baseBy.get(x.orderId + '|' + x.orderItemCode + '|' + x.currency); if (!base) continue; const exp = r2(base * Number(sc.ratePct) / 100); const gap = -x.amount - exp; if (Math.abs(gap) <= p.surchargeTolAbs) continue; const gkey = x.sku + '\u0000' + x.currency + '\u0000' + (x.marketplace ?? ''); if (!bySku.has(gkey)) bySku.set(gkey, []); bySku.get(gkey).push({ ...x, exp, gap }); /* one group per SKU, currency and marketplace: money is never added across currencies */ }
        const multi = new Set([...bySku.keys()].map((k) => k.split('\u0000')[0])).size < bySku.size;
        for (const [gk, rows] of bySku) { const [sku, , gmkt] = gk.split('\u0000'); const pos = rows.filter((x) => x.gap > 0); if (pos.length < 1) continue; const money = pos.reduce((a, x) => a + x.gap, 0); const cur = pos[0].currency;
          findings.push({ rateSource: String(sc.source).slice(0, 200), id: identityId('D6', [sku, pos.map((x) => x.day).sort()[0], ...(multi ? [cur, gmkt] : [])]), marketplace: gmkt || null, rule: 'D6', ...basisOf(pos), kind: 'surcharge_mismatch', sku, firstDay: pos.map((x) => x.day).sort()[0], currency: cur, units: pos.reduce((a, x) => a + (x.qty || 0), 0) || null, orders: pos.length, money: r2(money), title: `${plainToken(sku, 'One SKU')}: surcharge lines are higher than ${sc.ratePct}% of the FBA fees`, formula: `sum over ${pl(pos.length, 'line', 'lines')} of (surcharge charged - ${sc.ratePct}% x FBA fee lines of the same order line) = ${fmt(money, cur)}. Rate ${sc.ratePct}% from ${sc.startDate}, source you gave: shown in rateSource (unverified).`, confidence: 'depends on your inputs', ...refList(pos, pos[0].file, p.maxRefs), refsFiles: [...new Set(pos.map((x) => x.file))], doesNotProve: NOT_PROVE.D6, assumptions: ['Rate, start date and base (all FBA fee lines of the order line) come from you or the engine, not from Amazon.'], proposal: 'claim' }); }
      }
    }
  } else health.rulesNotRun.push({ rules: ['D6'], whatWouldUnlockIt: 'Enter the surcharge rate, the start date and the source of the rate to run this check.', reason: 'No surcharge rate, start date and source were entered.' });
  return { findings, explained, unchecked, health };
}
