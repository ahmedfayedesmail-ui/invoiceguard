// D7: unclassified or unattributable lines (listing only).
import { r2, fmt, refList, NOT_PROVE } from '../shared.js';
import { isOtherLike } from '../../dictionary.js';

export function runD7(c) {
  const { p, all } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D7');
  const unk = new Map();
  for (const x of all) { const un = x.cls === 'unclassified' || isOtherLike(x.desc); if (!un) continue; if (/^(order|refund)$/i.test(x.type) && x.cls !== 'unclassified') continue; const k = x.amountType + '\u0000' + x.desc + '\u0000' + x.currency; if (!unk.has(k)) unk.set(k, { rows: [], sum: 0, noRef: 0 }); const u = unk.get(k); u.rows.push(x); u.sum += x.amount; if (!x.orderId && !x.sku) u.noRef++; }
  const known = new Set(['promotion', 'shipping', 'tax', 'itemprice']);
  for (const [k, u] of unk) { const [at, d, cur] = k.split('\u0000'); if (u.rows.every((x) => /^(order|refund)$/i.test(x.type)) && !isOtherLike(d) && u.noRef === 0 && !/fee/i.test(at)) continue; /* an unrecognised FEE line is always listed with its amount: when we cannot name the fee we cannot run a fee rule on it, and the money must still be visible */ if (u.sum >= 0 && u.rows.length < 1) continue;
    findings.push({ id: `D7:${d || '(blank)'}:${u.rows[0].day ?? ''}`, rule: 'D7', kind: 'unclassified_lines', sku: null, firstDay: u.rows.map((x) => x.day).filter(Boolean).sort()[0] ?? null, currency: cur, units: null, orders: null, money: u.sum < 0 ? r2(-u.sum) : null, netAmount: r2(u.sum), title: `${u.rows.length} line(s) "${d || '(blank)'}" (${at || 'no type'}) total ${fmt(u.sum, cur)}${u.noRef ? `, ${u.noRef} without an order or SKU` : ''}`, formula: `sum of ${u.rows.length} line(s) = ${fmt(u.sum, cur)}. Lines without order-id and SKU cannot be linked to an order.`, confidence: 'listing only', ...refList(u.rows, u.rows[0].file, p.maxRefs), refsFiles: [...new Set(u.rows.map((x) => x.file))], doesNotProve: NOT_PROVE.D7, assumptions: ['The description is not in this tool\'s dictionary (unofficial list) or looks like a catch-all.'], proposal: 'listing' });
  }
  return { findings, explained, unchecked, health };
}
