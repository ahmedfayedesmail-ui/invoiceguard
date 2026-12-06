// B4b: cross-period duplicate re-post detection. Pure functions over parsed settlement rows (parseSettlement().rows),
// one array per period. The per-period audit's identical-lines check (D8) never looks across periods, so a
// settlement line re-posted in a later settlement is invisible to it; this check closes that gap at the office
// layer, where several periods sit side by side.
//
// What it reports is an observation of the office's own files, never a claim: every group is labelled
// possible_duplicate, carries the exact rows (file, line, day, file hash) in every period it was seen in, and its
// figure is class estimate_only. Nothing here is added to any confirmed total, and a repeated line is not proof of
// an error: two real events can post identical lines.
import { exponentOf } from '../contracts/currency.js';

// Identity of a settlement line as a transaction. Posting day and file are deliberately NOT part of it: a re-post
// carries a later posting day in a later file. The fields mirror the per-period identical-lines check, minus the
// posting day, plus the marketplace (periods of one office client can span marketplaces). The amount is canonicalised
// by a Number round-trip, so the string "-3.950" and the number -3.95 are the same line (R1 D5).
const identityOf = (x) => [
  String(x.type ?? ''), x.orderId, String(x.orderItemCode ?? ''), String(x.shipmentId ?? ''),
  String(x.marketplace ?? ''), String(x.sku ?? ''), String(x.amountType ?? ''), String(x.desc ?? ''),
  String(Number(x.amount)), String(x.qty ?? ''), x.currency,
].join('');

const toMinorSafe = (v, cur) => { const m = Math.round(Number(v) * 10 ** exponentOf(cur)); return Number.isSafeInteger(m) ? m : null; };

/** A match on a blank shipment id AND a blank item code is not enough identity for the primary lane (architect
 *  ruling after R1's measured 360 false groups on split orders): it is reported as ambiguous, with no figure. */
export const weakIdentityOf = (id) => !id.shipmentId && !id.orderItemCode;
export const AMBIGUOUS_REPOST_REASON = 'The shipment id and the item code are both blank on these lines, so the same line in two periods cannot be told apart from one shipment that posts in parts. These matches are listed for a person to check and carry no figure: they are counted nowhere.';

/**
 * periods: [{ periodId, order?, rows, fileSha256?: string|string[] (per file index) }]
 * -> { groups, totalsByCurrency, nonOrderRows, unusableRows, note }
 */
export function crossPeriodReposts(periods) {
  const byId = new Map();
  let nonOrderRows = 0, unusableRows = 0, zeroMoneyRows = 0, sameFileRows = 0;
  // The same file stored under two period ids is a duplicate import, not a cross-period re-post (R1 D3): a row
  // whose file hash was already seen under an earlier period is counted with that earlier period.
  const fileFirstPeriod = new Map();
  // Periods carry an optional chronological `order`; when every period has one, the earliest is the original (stable sort).
  const list = [...(periods ?? [])];
  if (list.length && list.every((p) => Number.isFinite(p.order))) list.sort((a, b) => a.order - b.order);
  for (const p of list) {
    const sha = (i) => (Array.isArray(p.fileSha256) ? p.fileSha256[i] : p.fileSha256) ?? null;
    for (const x of p.rows ?? []) {
      if (!x || typeof x !== 'object') { unusableRows++; continue; } // a malformed row is counted, never thrown on (R1 D6)
      // A line without an order id is never a re-post: summary and account-level lines repeat legitimately.
      if (!x.orderId) { nonOrderRows++; continue; }
      const minor = x.amount == null || !x.currency || !Number.isFinite(Number(x.amount)) ? null : toMinorSafe(x.amount, x.currency);
      if (minor === null) { unusableRows++; continue; }
      if (minor === 0) { zeroMoneyRows++; continue; } // a 0.00 line is never a possible duplicate (R1 D4)
      const s = sha(x.file ?? 0);
      let effPeriod = p.periodId;
      if (s != null) {
        const first = fileFirstPeriod.get(s);
        if (first === undefined) fileFirstPeriod.set(s, p.periodId);
        else if (first !== p.periodId) { effPeriod = first; sameFileRows++; }
      }
      const k = identityOf(x);
      let e = byId.get(k);
      if (!e) byId.set(k, e = { identity: { type: String(x.type ?? ''), orderId: x.orderId, orderItemCode: x.orderItemCode ?? '', shipmentId: x.shipmentId ?? '', marketplace: x.marketplace ?? '', sku: x.sku ?? '', amountType: x.amountType ?? '', desc: x.desc ?? '', qty: x.qty ?? null, currency: x.currency, amountMinor: minor }, occurrences: [] });
      e.occurrences.push({ periodId: effPeriod, file: x.file ?? 0, line: x.line, day: x.day ?? null, fileSha256: s });
    }
  }
  const groups = [], ambiguousGroups = [];
  for (const e of byId.values()) {
    const pids = [...new Set(e.occurrences.map((o) => o.periodId))];
    if (pids.length < 2) continue; // identical lines inside one period are the per-period audit's job (D8), not this check
    const first = pids[0];
    const repeats = e.occurrences.filter((o) => o.periodId !== first).length;
    const sameDay = e.occurrences.every((o) => o.day && o.day === e.occurrences[0].day);
    const id = e.identity;
    const abs = Math.abs(id.amountMinor);
    const fmt = (m) => (m / 10 ** exponentOf(id.currency)) + ' ' + id.currency;
    const group = {
      ...id,
      label: 'possible_duplicate',
      class: 'estimate_only',
      periods: pids,
      sameDay,
      occurrences: e.occurrences,
      possibleExcessMinor: repeats * abs,
      direction: id.amountMinor < 0 ? 'charge' : 'credit',
      basis: 'Compared on transaction type, order, item code, shipment, SKU, amount type, description, amount, quantity, marketplace and currency. Posting day and file are deliberately not compared: a re-post has a later posting day in a later file.',
      text: `Order ${id.orderId}: the same line appears in ${pids.length} periods (${pids.join(', ')}), ${e.occurrences.length} lines in total. If every appearance after the first period is a re-post, the repeated amount is ${fmt(repeats * abs)}. This is not a confirmed duplicate: two real events can post identical lines, so the rows in both periods are shown for a person to check.${sameDay ? ' Even the posting day is identical in every period.' : ''}`,
    };
    // Architect ruling: blank shipment id AND blank item code is insufficient identity for the primary lane.
    // The match is listed apart, as ambiguous, and carries no figure of any kind.
    if (weakIdentityOf(id)) {
      const { amountMinor, possibleExcessMinor, ...rest } = group;
      ambiguousGroups.push({ ...rest, reason: AMBIGUOUS_REPOST_REASON, text: `A line appears in ${pids.length} periods (${pids.join(', ')}), ${e.occurrences.length} lines in total. ${AMBIGUOUS_REPOST_REASON}` });
      continue;
    }
    groups.push(group);
  }
  groups.sort((a, b) => identityOf(a).localeCompare(identityOf(b)) || 0);
  ambiguousGroups.sort((a, b) => identityOf(a).localeCompare(identityOf(b)) || 0);
  const totalsByCurrency = {};
  for (const g of groups) { const c = (totalsByCurrency[g.currency] ??= { possibleExcessMinor: 0, groups: 0, class: 'estimate_only' }); c.possibleExcessMinor += g.possibleExcessMinor; c.groups++; }
  return {
    groups,
    ambiguous: ambiguousGroups,
    totalsByCurrency,
    nonOrderRows,
    unusableRows,
    zeroMoneyRows,
    sameFileRows,
    note: 'Possible cross-period re-posts: the same settlement line seen in more than one period. Every figure here is an estimate only, not claimable, and is never added to a money total. Lines inside one period are the per-period audit\'s identical-lines check and are not repeated here. Matches whose lines carry neither a shipment id nor an item code are listed apart as ambiguous, without a figure.',
  };
}
