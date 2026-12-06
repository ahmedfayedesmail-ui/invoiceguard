// W1: wires the cross-period duplicate re-post check (src/office/repost.js, B4b, verified by F2 and the held-out
// oracle) into the office layer. Until this module existed the check had no caller in src or web.
//
// repostScan(clients) reads the office workspace shape the portfolio queue already reads
// ({ clients: [{ clientId, label?, market?, periods: [{ periodId, order?, market?, rows?, fileSha256? }] }] })
// and runs crossPeriodReposts once per client-market over every period that carries parsed settlement rows
// (parseSettlement().rows). A period without rows cannot take part in a cross-period line comparison; it is
// counted in periodsWithoutRows, never silently skipped.
//
// W1b: a period can instead carry lineFingerprints (src/workspace/line-fingerprint.js: pseudonymous, per-client
// salted, schema-tagged), which is what the .sfaws Mode A workspace stores at import. Fingerprint periods of one
// client are compared by hash equality, and a group forms only when the hash AND the independently stored
// minor-units string AND the currency all match, so a hash collision can never merge two different amounts
// (collisions are split and counted). The line text (order id, SKU, description) is not available on this path:
// the item names the file hashes and line numbers for a person to check, and says so.
//
// A period that can take part in neither path is NEVER silent: fingerprintStatus 'missing_legacy' (saved before
// fingerprints existed), 'error' (could not be computed at import) and 'salt_mismatch' (does not match the
// client's key) land in notCheckable with a plain reason; anything else without rows counts periodsWithoutRows.
// A malformed client entry is counted and skipped; a failure inside one client's scan lands in notCheckable and
// never takes the rest of the workspace (or the portfolio queue's money lanes) down with it.
//
// What comes out is an observation, never a claim: every item is labelled possible_duplicate, carries class
// estimate_only, lists the exact rows (file, line, day, file hash) in every period, and its figure is an exact
// BigInt number of minor units per currency. Repost money is never added to a claimable, needs-review, estimate
// or any other total: the only sums here live in totalsByCurrency of this result, kept apart by construction.
// Matches whose lines carry neither a shipment id nor an item code are listed apart in `ambiguous`, with their
// reason and NO figure of any kind (architect ruling after R1's measured false groups on split orders).
import { crossPeriodReposts, AMBIGUOUS_REPOST_REASON } from './repost.js';
import { exponentOf } from '../contracts/currency.js';
import { clean } from '../report/text.js';
import { FP_ALGO, FP_VERSION } from '../workspace/line-fingerprint.js';

export const REPOST_NOTE = 'Possible cross-period re-posts: the same settlement line seen in more than one period. Every figure here is an estimate only, not claimable, and is never added to a money total. Two real events can post identical lines, so the rows in both periods are shown for a person to check.';
export const LEGACY_REASON = 'this period was saved before line fingerprints existed, so the cross-period duplicate check cannot compare it; import the period again to check it';

/** Exact decimal string for a BigInt number of minor units (values past 2^53 included). Deterministic, no Intl. */
export function formatMinorBig(minor, currency) {
  if (typeof minor !== 'bigint') return '';
  const e = exponentOf(currency);
  const neg = minor < 0n;
  const s = String(neg ? -minor : minor);
  if (!e) return (neg ? '-' : '') + s;
  const p = s.padStart(e + 1, '0');
  return (neg ? '-' : '') + p.slice(0, -e) + '.' + p.slice(-e);
}

const str = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const bigAbs = (m) => (m < 0n ? -m : m);

/** The fingerprint path: one client's periods that carry schema-tagged line fingerprints. Pure. */
function scanFingerprintPeriods(c, fps) {
  const out = { items: [], ambiguous: [], totalsByCurrency: {}, nonOrderRows: 0, unusableRows: 0, zeroMoneyRows: 0, sameFileRows: 0, hashCollisions: 0, notCheckable: [], periodsScanned: 0 };
  const list = [...fps];
  if (list.length && list.every((p) => Number.isFinite(p.order))) list.sort((a, b) => a.order - b.order);
  const valid = [];
  for (const p of list) {
    const fp = p.lineFingerprints;
    const bad = !fp || fp.v !== FP_VERSION || fp.algo !== FP_ALGO || !Array.isArray(fp.lines) || !Array.isArray(fp.markets) || !Array.isArray(fp.currencies) || !Array.isArray(fp.days) || fp.lines.some((l) => !Array.isArray(l) || l.length !== 8);
    if (bad) { out.notCheckable.push({ clientId: c.clientId, periodId: p?.periodId ?? null, reason: 'the line fingerprints of this period are in a format this version cannot read; import the period again to check it' }); continue; }
    valid.push(p);
  }
  // Every period of one client must carry the same key tag; a period that differs was edited or imported
  // inconsistently and is never compared against the others.
  const base = valid.length ? valid[0].lineFingerprints.saltCheck : null;
  const usable = [];
  for (const p of valid) {
    if (p.lineFingerprints.saltCheck !== base) out.notCheckable.push({ clientId: c.clientId, periodId: p.periodId, reason: 'the fingerprint key of this period differs from the other periods of this client; the file was edited or the period was imported inconsistently' });
    else usable.push(p);
  }
  out.periodsScanned = usable.length;
  const byH = new Map();
  const fileFirstPeriod = new Map(); // file hash -> earliest period id: the same file under two period ids is a duplicate import, not a re-post
  for (const p of usable) {
    const fp = p.lineFingerprints;
    out.nonOrderRows += fp.nonOrderRows ?? 0; out.unusableRows += fp.unusableRows ?? 0; out.zeroMoneyRows += fp.zeroMoneyRows ?? 0;
    for (const l of fp.lines) {
      const [h, mi, ci, minorStr, di, fileIx, lineNo, w] = l;
      const fileSha = Array.isArray(fp.files) ? (fp.files[fileIx] ?? null) : null;
      let effPeriod = p.periodId;
      if (fileSha != null) {
        const first = fileFirstPeriod.get(fileSha);
        if (first === undefined) fileFirstPeriod.set(fileSha, p.periodId);
        else if (first !== p.periodId) { effPeriod = first; out.sameFileRows++; }
      }
      let e = byH.get(h);
      if (!e) byH.set(h, e = { h, occurrences: [] });
      e.occurrences.push({ periodId: effPeriod, file: Number.isInteger(fileIx) ? fileIx : 0, line: lineNo, day: fp.days[di] || null, fileSha256: fileSha, market: fp.markets[mi] ?? '', currency: fp.currencies[ci] ?? '', minor: String(minorStr), w: w ? 1 : 0 });
    }
  }
  for (const e of byH.values()) {
    // Collision guard: hash AND minor units AND currency (and market) must agree, else these are different lines.
    const buckets = new Map();
    for (const o of e.occurrences) { const k = [o.market, o.currency, o.minor].join('\u001f'); let b = buckets.get(k); if (!b) buckets.set(k, b = []); b.push(o); }
    if (buckets.size > 1) out.hashCollisions += buckets.size - 1;
    for (const occs of buckets.values()) {
      const pids = [...new Set(occs.map((o) => o.periodId))];
      if (pids.length < 2) continue;
      const first = pids[0];
      const repeats = occs.filter((o) => o.periodId !== first).length;
      const o0 = occs[0];
      const minor = BigInt(o0.minor);
      const sameDay = occs.every((o) => o.day && o.day === occs[0].day);
      const rows = occs.map((o) => ({ periodId: o.periodId, file: o.file, line: o.line, day: o.day, fileSha256: o.fileSha256 }));
      const basis = 'Compared on a per-client salted fingerprint of transaction type, order, item code, shipment, SKU, amount type, description, amount, quantity, marketplace and currency. The line text itself is not stored in the workspace: open the named files and compare the named lines. Posting day and file are deliberately not compared: a re-post has a later posting day in a later file.';
      if (occs.some((o) => o.w)) {
        out.ambiguous.push({
          kind: 'repost', ambiguous: true, via: 'fingerprint', key: ['repost-ambiguous', c.clientId, o0.market, 'fp', e.h].join('\u001f'),
          clientId: c.clientId, clientLabel: c.label ?? null, market: o0.market,
          label: 'possible_duplicate', state: 'estimate_only', orderId: null, sku: null, currency: o0.currency,
          periods: pids, sameDay, occurrences: rows, reason: AMBIGUOUS_REPOST_REASON,
          text: clean(`A settlement line appears in ${pids.length} periods (${pids.join(', ')}), ${occs.length} lines in total (identified by a privacy-preserving fingerprint). ${AMBIGUOUS_REPOST_REASON}`, 600),
        });
        continue;
      }
      const excess = bigAbs(minor) * BigInt(repeats);
      out.items.push({
        kind: 'repost', via: 'fingerprint', key: ['repost', c.clientId, o0.market, 'fp', e.h].join('\u001f'),
        clientId: c.clientId, clientLabel: c.label ?? null, market: o0.market,
        label: 'possible_duplicate', state: 'estimate_only', orderId: null, sku: null, currency: o0.currency,
        periods: pids, sameDay, occurrences: rows,
        direction: minor < 0n ? 'charge' : 'credit', excessMinor: excess, basis,
        text: clean(`The same settlement line appears in ${pids.length} periods (${pids.join(', ')}), ${occs.length} lines in total. The line is identified by a privacy-preserving fingerprint, so its order and SKU are not shown: open the named files and compare the named lines. If every appearance after the first period is a re-post, the repeated amount is ${formatMinorBig(excess, o0.currency)} ${o0.currency}. This is not a confirmed duplicate: two real events can post identical lines, so the rows in both periods are shown for a person to check.${sameDay ? ' Even the posting day is identical in every period.' : ''}`, 600),
      });
      const t = (out.totalsByCurrency[o0.currency] ??= { possibleExcessMinor: 0n, groups: 0, class: 'estimate_only' });
      t.possibleExcessMinor += excess; t.groups += 1;
    }
  }
  return out;
}

/**
 * clients: the office workspace client list (see header).
 * -> { items, ambiguous, totalsByCurrency, periodsScanned, periodsWithoutRows, nonOrderRows, unusableRows,
 *      zeroMoneyRows, sameFileRows, hashCollisions, notCheckable, skippedClients, note }
 * items[].excessMinor and totalsByCurrency[].possibleExcessMinor are BigInt: exact at any size.
 * ambiguous[] carries no figure of any kind.
 */
export function repostScan(clients) {
  const items = [], ambiguous = [], notCheckable = [];
  const totalsByCurrency = {};
  let periodsScanned = 0, periodsWithoutRows = 0, nonOrderRows = 0, unusableRows = 0, zeroMoneyRows = 0, sameFileRows = 0, hashCollisions = 0, skippedClients = 0;
  for (const c of Array.isArray(clients) ? clients : []) {
    if (!c || typeof c !== 'object') { skippedClients++; continue; } // a malformed client entry is counted, never thrown on
    try {
      // Group the client's row-carrying periods by market. A re-post is a per-market observation (the line
      // identity itself carries the marketplace, so periods of different markets are never compared).
      const byMarket = new Map(); const fpPeriods = [];
      for (const p of c.periods ?? []) {
        if (!p || typeof p !== 'object') continue;
        if (Array.isArray(p.rows)) {
          const m = typeof p.market === 'string' && p.market ? p.market : (typeof c.market === 'string' ? c.market : '');
          const list = byMarket.get(m); if (list) list.push(p); else byMarket.set(m, [p]);
        } else if (p.lineFingerprints) fpPeriods.push(p);
        else if (p.fingerprintStatus === 'missing_legacy') notCheckable.push({ clientId: c.clientId ?? null, periodId: p.periodId ?? null, reason: LEGACY_REASON });
        else if (p.fingerprintStatus === 'error') notCheckable.push({ clientId: c.clientId ?? null, periodId: p.periodId ?? null, reason: 'the line fingerprints could not be computed at import' + (p.fingerprintNote ? ' (' + clean(String(p.fingerprintNote), 160) + ')' : '') + '; import the period again to check it' });
        else if (p.fingerprintStatus === 'salt_mismatch') notCheckable.push({ clientId: c.clientId ?? null, periodId: p.periodId ?? null, reason: 'the line fingerprints do not match this client\'s key; the file was edited or damaged after it was saved' });
        else if (p.fingerprintStatus === 'pruned') notCheckable.push({ clientId: c.clientId ?? null, periodId: p.periodId ?? null, reason: 'this period was reduced to a summary by retention and its line fingerprints were discarded with it; import the period again to check it' });
        else periodsWithoutRows += 1;
      }
      for (const [market, ps] of byMarket) {
        periodsScanned += ps.length;
        const r = crossPeriodReposts(ps.map((p) => ({ periodId: p.periodId, order: p.order, rows: p.rows, fileSha256: p.fileSha256 })));
        nonOrderRows += r.nonOrderRows; unusableRows += r.unusableRows; zeroMoneyRows += r.zeroMoneyRows ?? 0; sameFileRows += r.sameFileRows ?? 0;
        for (const g of r.groups) {
          // repeats = every appearance after the first period's appearances; excess = repeats x |line|, exact.
          const first = g.periods[0];
          const repeats = g.occurrences.filter((o) => o.periodId !== first).length;
          const excess = BigInt(Math.abs(g.amountMinor)) * BigInt(repeats);
          const key = ['repost', c.clientId, market, g.type, g.orderId, g.orderItemCode, g.shipmentId, g.sku, g.amountType, g.desc, String(g.amountMinor), String(g.qty ?? ''), g.currency].join('\u001f');
          items.push({
            kind: 'repost', key,
            clientId: c.clientId, clientLabel: c.label ?? null, market,
            label: 'possible_duplicate', state: 'estimate_only',
            orderId: g.orderId, sku: g.sku ?? null, currency: g.currency,
            periods: g.periods, sameDay: g.sameDay, occurrences: g.occurrences,
            direction: g.direction, excessMinor: excess,
            basis: g.basis, text: clean(g.text, 600),
          });
          const t = (totalsByCurrency[g.currency] ??= { possibleExcessMinor: 0n, groups: 0, class: 'estimate_only' });
          t.possibleExcessMinor += excess;
          t.groups += 1;
        }
        for (const g of r.ambiguous ?? []) {
          ambiguous.push({
            kind: 'repost', ambiguous: true, key: ['repost-ambiguous', c.clientId, market, g.type, g.orderId, g.orderItemCode, g.shipmentId, g.sku, g.amountType, g.desc, String(g.qty ?? ''), g.currency].join('\u001f'),
            clientId: c.clientId, clientLabel: c.label ?? null, market,
            label: 'possible_duplicate', state: 'estimate_only', orderId: g.orderId ?? null, sku: g.sku ?? null, currency: g.currency,
            periods: g.periods, sameDay: g.sameDay, occurrences: g.occurrences,
            reason: g.reason, text: clean(g.text, 600),
          });
        }
      }
      if (fpPeriods.length) {
        const r = scanFingerprintPeriods(c, fpPeriods);
        periodsScanned += r.periodsScanned;
        nonOrderRows += r.nonOrderRows; unusableRows += r.unusableRows; zeroMoneyRows += r.zeroMoneyRows; sameFileRows += r.sameFileRows; hashCollisions += r.hashCollisions;
        notCheckable.push(...r.notCheckable);
        items.push(...r.items); ambiguous.push(...r.ambiguous);
        for (const [cur, t] of Object.entries(r.totalsByCurrency)) {
          const g = (totalsByCurrency[cur] ??= { possibleExcessMinor: 0n, groups: 0, class: 'estimate_only' });
          g.possibleExcessMinor += t.possibleExcessMinor; g.groups += t.groups;
        }
      }
    } catch (e) {
      notCheckable.push({ clientId: c.clientId ?? null, periodId: null, reason: 'the cross-period duplicate check failed for this client (' + clean(String(e?.message ?? e), 120) + '); the rest of the workspace was still checked' });
    }
  }
  items.sort((a, b) => str(a.clientId, b.clientId) || str(a.market, b.market) || str(a.key, b.key));
  ambiguous.sort((a, b) => str(a.clientId, b.clientId) || str(a.market ?? '', b.market ?? '') || str(a.key, b.key));
  return { items, ambiguous, totalsByCurrency, periodsScanned, periodsWithoutRows, nonOrderRows, unusableRows, zeroMoneyRows, sameFileRows, hashCollisions, notCheckable, skippedClients, note: REPOST_NOTE };
}
