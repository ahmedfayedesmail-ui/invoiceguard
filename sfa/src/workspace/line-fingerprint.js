// W1b: per-period line fingerprints for the .sfaws workspace. Computed at import from the parsed settlement
// rows (parseSettlement().rows) and stored inside the period snapshot entry, which MANIFEST.json already
// hash-covers: the workspace tamper check covers fingerprints with no new machinery.
//
// These are PSEUDONYMOUS line fingerprints, NOT anonymous data:
// - per line, the file keeps the amount in minor units, the currency, the marketplace, the posting day and the
//   file+line position in readable form;
// - the salt is stored in the same workspace file (per client), so anyone holding the file can TEST whether a
//   fully guessed line (all identity fields, including the order id) is present;
// - what is NOT stored is the text: order id, SKU, description, amount type. Those values cannot be read directly from
//   the hashes; a holder can still test guessed lines using the stored salt.
//
// Identity = the same fields as the office re-post check (src/office/repost.js): transaction type, order id,
// order item code, shipment id, marketplace, SKU, amount type, description, amount, quantity, currency. The
// posting day is deliberately NOT part of it: a re-post carries a later posting day in a later file. The
// preimage is a CANONICAL JSON ARRAY [algo, salt, ...fields], never delimiter-joined text, and the schema tag
// (v + algo) means a canonicalization change can never silently compare incompatible records: a reader refuses
// any version it does not know. A group forms only when the hash AND the independently stored minor-units
// string AND the currency all match, so a hash collision can never merge two different amounts.
//
// Money is exact: minor units are stored as decimal strings and summed as BigInt (values past 2^53 included).
// A line whose minor units are not a safe integer, a zero-minor line and a line without an order id are counted
// and never fingerprinted, the same rules as the rows path. A line with a blank shipment id AND a blank item
// code is flagged weak-identity: such a match is not enough identity for the primary lane (measured false groups on split orders) and is reported as ambiguous, without any excess figure.
import { sha256Hex } from '../report/sha256.js';
import { parseSettlement } from '../parse.js';
import { exponentOf } from '../contracts/currency.js';

export const FP_VERSION = 1;
export const FP_ALGO = 'sfaline-sha256-json-v1';

const enc = new TextEncoder();

/** The 11 canonical identity fields of one parsed settlement row, as JSON-safe strings. */
export function canonicalIdentity(x) {
  return [
    String(x.type ?? ''), String(x.orderId ?? ''), String(x.orderItemCode ?? ''), String(x.shipmentId ?? ''),
    String(x.marketplace ?? ''), String(x.sku ?? ''), String(x.amountType ?? ''), String(x.desc ?? ''),
    String(Number(x.amount)), String(x.qty ?? ''), String(x.currency ?? ''),
  ];
}

/** Full SHA-256 of the canonical preimage: [algo, salt, ...identity]. Hex, 64 chars. */
export async function lineHash(x, salt) {
  return sha256Hex(enc.encode(JSON.stringify([FP_ALGO, String(salt), ...canonicalIdentity(x)])));
}

const toMinorSafe = (v, cur) => { const m = Math.round(Number(v) * 10 ** exponentOf(cur)); return Number.isSafeInteger(m) ? m : null; };
/** A match on a blank shipment id AND a blank item code is not enough identity for the primary lane. */
export const weakIdentity = (x) => !String(x.shipmentId ?? '') && !String(x.orderItemCode ?? '');

/** The short public tag of a client's fingerprint key, stored on every period's fingerprints. Recomputing it
 * from the client record and finding a different tag means the period was edited or imported inconsistently.
 * The tag is not the key and cannot verify a single line: it only detects a mix of keys. */
export async function saltCheckOf(salt) { return (await sha256Hex(enc.encode(String(salt)))).slice(0, 8); }

/**
 * rows: parseSettlement().rows of one period (file/line set). salt: the client's hex salt.
 * files: [sha256 per settlement file, in row-file order], so an occurrence points at the stored input hash.
 * -> the fingerprint structure stored in the snapshot (schema-tagged; interned markets/currencies/days).
 */
export async function fingerprintsFromRows(rows, salt, { files = [] } = {}) {
  const markets = [], currencies = [], days = [];
  const ix = (arr, v) => { let i = arr.indexOf(v); if (i < 0) { arr.push(v); i = arr.length - 1; } return i; };
  const lines = [];
  let nonOrderRows = 0, unusableRows = 0, zeroMoneyRows = 0, seen = 0;
  for (const x of Array.isArray(rows) ? rows : []) {
    if (!x || typeof x !== 'object') { unusableRows++; continue; }
    seen++;
    if (!x.orderId) { nonOrderRows++; continue; } // account-level and summary lines repeat legitimately
    const minor = x.amount == null || !x.currency || !Number.isFinite(Number(x.amount)) ? null : toMinorSafe(x.amount, x.currency);
    if (minor === null) { unusableRows++; continue; }
    if (minor === 0) { zeroMoneyRows++; continue; } // a 0.00 line is never a possible duplicate (D4)
    lines.push([
      await lineHash(x, salt),
      ix(markets, String(x.marketplace ?? '')),
      ix(currencies, x.currency),
      String(minor),
      ix(days, typeof x.day === 'string' && x.day ? x.day : ''),
      Number.isInteger(x.file) ? x.file : 0,
      Number.isInteger(x.line) ? x.line : 0,
      weakIdentity(x) ? 1 : 0,
    ]);
  }
  return { v: FP_VERSION, algo: FP_ALGO, saltCheck: await saltCheckOf(salt), rows: seen, nonOrderRows, unusableRows, zeroMoneyRows, markets, currencies, days, files, lines };
}

/**
 * settlements: [{ text, sha256 }] in period-file order. Each file is parsed on its own; row.file is the
 * settlement index, so a stored occurrence resolves to files[file] and to a physical line of that file.
 */
export async function fingerprintsFromSources(settlements, salt) {
  const rows = []; const files = [];
  for (const [i, s] of settlements.entries()) {
    files.push(s.sha256);
    const p = parseSettlement(s.text);
    if (!p.ok) throw new Error('settlement source did not parse: ' + (p.error ?? 'unknown'));
    for (const r of p.rows) rows.push({ ...r, file: i });
  }
  return fingerprintsFromRows(rows, salt, { files });
}
