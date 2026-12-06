// D7: unclassified or unattributable lines (listing only).
import { r2, fmt, refList, NOT_PROVE, plainToken, fileWording, pl, vb } from '../shared.js';
import { isOtherLike } from '../../dictionary.js';
import { VALUE_SETS } from '../../ingest/value-sets.js';
import { sumText } from '../../report/money.js';
import { identityId } from '../identity.js';
// Our own list of description names. A description that matches one is ours to print (the canonical spelling from the list, never the seller's text). Anything else is the seller's file and is never printed.
const OURS = new Map(VALUE_SETS.amountDescription.map((e) => [String(e.value ?? '').trim().toLowerCase().replace(/\s+/g, ' '), String(e.value)]));
const ourName = (d) => OURS.get(String(d ?? '').trim().toLowerCase().replace(/\s+/g, ' ')) ?? null;

export function runD7(c) {
  const { p, all } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D7');
  const unk = new Map();
  for (const x of all) { const un = x.cls === 'unclassified' || isOtherLike(x.desc) || x.skipWhy; if (!un) continue; if (/^(order|refund)$/i.test(x.type) && x.cls !== 'unclassified' && !x.skipWhy) continue; const k = x.amountType + '\u0000' + x.desc + '\u0000' + x.currency + '\u0000' + (x.skipWhy ?? ''); if (!unk.has(k)) unk.set(k, { rows: [], sum: 0, noRef: 0 }); const u = unk.get(k); u.rows.push(x); u.sum += x.amount; if (!x.orderId && !x.sku) u.noRef++; }
  const known = new Set(['promotion', 'shipping', 'tax', 'itemprice']);
  // Prose never carries file text that is not a plain token: such a description or amount type is named by its position among the sorted distinct ones, so the reference does not depend on file order.
  const odd = (i) => [...new Set([...unk.keys()].map((k) => k.split('\u0000')[i]))].filter((v) => plainToken(v, null) === null && v !== '').sort();
  const oddD = odd(1), oddA = odd(0); const sayD = (v) => (v === '' ? '(blank)' : plainToken(v, 'description ' + (oddD.indexOf(v) + 1))); const sayA = (v) => (v === '' ? 'no type' : plainToken(v, 'amount type ' + (oddA.indexOf(v) + 1)));
  for (const [k, u] of unk) { const [at, d, cur, why] = k.split('\u0000'); if (!why && u.rows.every((x) => /^(order|refund)$/i.test(x.type)) && !isOtherLike(d) && u.noRef === 0 && !/fee/i.test(at)) continue; /* an unrecognised FEE line is always listed with its amount: when we cannot name the fee we cannot run a fee rule on it, and the money must still be visible */ if (u.sum >= 0 && u.rows.length < 1) continue;
    // The id carries every component the group is built from - amount type, raw description, currency, hold reason and first day - because
    // two groups that differ in any of them are two findings. Before this, description and day alone collided them onto one id and one key.
    // NOTE (security review, round 2): the finding id embeds the RAW description, unbounded and unsanitised (pre-existing). Consumers must treat ids as data and print them only through idToken()/dataText().
    findings.push(withRepeat(u, { id: identityId('D7', [d || '(blank)', at, cur, why ?? '', u.rows.map((x) => x.day).filter(Boolean).sort()[0] ?? '']), rule: 'D7', amountType: at, amountTypeLabel: sayA(at), descriptionLabel: sayD(d), fileWording: plainToken(d, null) === null ? fileWording(d) : null, descriptionSource: ourName(d) ? 'our_dictionary' : 'seller_file', descriptionName: ourName(d), missingForCheck: why === 'no_sku' ? 'no_sku' : why === 'no_quantity' ? 'no_quantity' : why === 'no_date' ? 'no_date' : null, lineCount: u.rows.length, linesWithoutOrderOrSku: u.noRef, kind: 'unclassified_lines', listingKind: why ? 'known_line_not_checkable' : u.rows.every((x) => x.dictKnown === true) ? 'known_not_audited' : 'not_in_list', sku: null, firstDay: u.rows.map((x) => x.day).filter(Boolean).sort()[0] ?? null, currency: cur, units: null, orders: null, money: u.sum < 0 ? r2(-u.sum) : null, netAmount: r2(u.sum), title: `${pl(u.rows.length, 'line', 'lines')} "${sayD(d)}" (${sayA(at)})${why === 'no_sku' ? ' with no SKU' : why === 'no_quantity' ? ' with no quantity' : why === 'no_date' ? ' with no usable date' : ''} total ${fmt(u.sum, cur)}${u.noRef ? `, ${u.noRef} without an order or SKU` : ''}`, formula: `sum of ${pl(u.rows.length, 'line', 'lines')} = ${fmt(u.sum, cur)}. Lines without order-id and SKU cannot be linked to an order.`, confidence: 'listing only', ...refList(u.rows, u.rows[0].file, p.maxRefs), refsFiles: [...new Set(u.rows.map((x) => x.file))], doesNotProve: NOT_PROVE.D7, assumptions: [u.rows.every((x) => x.dictKnown === true) ? 'This is a line type in the observed list, and no check in this version covers it.' : 'The description is not in the observed list of values (not authoritative) or looks like a catch-all.'], proposal: 'listing' }));
  }
  { // One plain note: how many lines sit in type/description pairs we have not seen in other sellers' reports. Only plain tokens are printed; anything else is "a value not shown here".
    const pairs = new Map(); let held = 0, total = 0;
    for (const x of all) { total++; if (x.dictKnown !== false) continue; held++; const k = String(x.amountType ?? '') + '\u0000' + String(x.desc ?? ''); pairs.set(k, (pairs.get(k) ?? 0) + 1); }
    if (held) {
      // A pair is named only when both values can be printed as themselves: a plain token as it is, or a short
      // plain phrase (fileWording). A value we cannot print is never replaced by a placeholder inside this note;
      // the note says how many of the most frequent pairs it could not name, so the seller knows they exist.
      const show = (v) => plainToken(v, null) ?? fileWording(v);
      const top = [...pairs].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
      const named = [], unnamed = [];
      for (const [k, n] of top) { const [t, d] = k.split('\u0000'); const a = show(t), b = show(d); if (a && b) named.push(`${a} | ${b} (${pl(n, 'line', 'lines')})`); else unnamed.push(n); }
      const namedText = named.length ? ` Most frequent: ${named.join('; ')}.` : '';
      const unnamedText = !unnamed.length ? '' : named.length
        ? ` ${unnamed.length} of the ${pl(top.length, 'most frequent pair', 'most frequent pairs')} ${vb(unnamed.length, 'is', 'are')} not named here, because the values cannot be printed safely.`
        : ` ${unnamed.length === 1 ? 'The most frequent pair is' : `The ${unnamed.length} most frequent pairs are`} not named here, because the values cannot be printed safely.`;
      health.dataQuality.push(`${held} of ${total} lines (${Math.round(100 * held / total)}%) have an amount type and description pair not seen in other sellers' reports, so they are kept as unclassified and no fee rule ran on them.${namedText}${unnamedText} This is a limit of our list, not a finding about the lines.`);
    }
  }
  return { findings, explained, unchecked, health };
}

// Lines with no order id that also sit in another uploaded file are counted in each file. The listed figure may include them, so the finding says how many lines and how much (a field, never a verdict).
function withRepeat(u, f) {
  const rep = u.rows.filter((x) => x.repeatedElsewhere); if (!rep.length) return f;
  const amount = Math.round(rep.reduce((a, x) => a + Math.abs(x.amount) * 100, 0)) / 100;
  return { ...f, possibleRepeat: { lines: rep.length, amount }, assumptions: [...(f.assumptions ?? []), `${rep.length} of these lines have no order id and also appear in another file you uploaded, so the listed amount may count ${rep.length === 1 ? 'it' : 'them'} twice (${sumText(amount, f.currency)} of it).`] };
}
