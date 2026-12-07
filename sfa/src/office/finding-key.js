// B4: cross-period identity of a finding (ACCOUNTING-WORKFLOW 4.3). Pure functions, no I/O, no network.
//
// WHY NOT THE ENGINE id: every engine id embeds a first day (D1, D4, D5, D6, D7, D10). Measured on
// the synthetic corpus (sim/b4-key-stability.mjs): the same D4 finding got three different ids when only the
// audited window changed, so joining on `id` would show one problem as "removed" plus "added".
//
// findingKey = sha256(rule | marketplace | currency | sku | discriminator). The discriminator holds only
// values that describe the item, never a date derived from the audited window.
//
// Stability is a measured property per rule, recorded in KEY_VALIDATION below. A rule without a
// 'validated' entry is joined only as 'possible same item'.
import { sha256Bytes } from '../report/sha256.js';
import { exponentOf } from '../contracts/currency.js';

const enc = new TextEncoder();
const hexOf = (x) => (typeof x === 'string' ? x : Array.from(x, (b) => b.toString(16).padStart(2, '0')).join(''));
export const sha256Text = (s) => hexOf(sha256Bytes(enc.encode(s)));

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const minor = (v, cur) => { const n = num(v); return n == null ? '' : String(Math.round(n * 10 ** exponentOf(cur))); };
const pct = (v) => { const n = num(v); return n == null ? '' : String(Math.round(n * 2) / 2); }; // nearest 0.5 percentage point
const txt = (v) => String(v ?? '').normalize('NFC').trim().toLowerCase();

// THE FINDING'S IDENTITY ON ANY SURFACE IT REACHES US ON. An in-memory engine report carries `id`; the client file
// (report.json, which is what the office stores) carries `finding_key` and no engine id at all (F1). Reading `id` alone
// on a stored run gives '' for every finding, so every rule without a discriminator collapses onto one key.
export const findingIdentity = (f) => String(f?.finding_key ?? f?.id ?? '');

// What distinguishes one problem from another of the same rule on the same SKU. Date-free by construction,
// except where the event day IS the event (D2: a schedule change on another day is another event).
const DISCRIMINATOR = {
  D1: (f) => [txt(f.feeLine), minor(f.newPerUnit, f.currency)],
  D4: (f) => [txt(f.feeLine), minor(f.newPerUnit, f.currency)],
  D5: (f) => [pct(f.newRatePct)],
  // D2: the event is the day the account-wide change started, on the set of SKUs it was seen on. Two schedule
  // changes in one period pair no longer share one identity (C4-1). A wider window that adds member SKUs moves
  // the key; compare then labels the pair possibleSame, never changed.
  D2: (f) => [String(f.firstDay ?? ''), ...(Array.isArray(f.skus) ? [...new Set(f.skus.map(txt))].sort() : [])],
  D3: () => [],
  // D6: the yardstick is the seller-loaded rate. The rate source text is the only structured trace of it on the
  // finding, so it is in the key (C4-11). Limit: a rate change under an unchanged source string is not
  // distinguishable; closing that needs the rate and start date as fields on the finding (engine + golden change).
  D6: (f) => [txt(f.rateSource)],
  // D7: the engine groups lines by amount type, raw description, currency and hold reason; the key now carries
  // the same event-level fields instead of the human-facing label alone (C4-2).
  D7: (f) => [txt(f.descriptionLabel ?? ''), txt(f.descriptionName ?? ''), txt(f.amountType ?? ''), txt(f.missingForCheck ?? '')],
  D8: (f) => { const m = /^D8:([^:]*):([^:]*):(.*):(\d{4}-\d{2}-\d{2})?:(-?\d+)$/.exec(String(f.id ?? '')); return m ? [m[1], m[2], txt(m[3]), m[5]] : [findingIdentity(f)]; },
  D9: (f) => [txt(f.tierFromFeePreview), txt(f.tierFromYourMeasurements)],
  // D10: the event is the order line (order id + item code). The fee row's SKU and the file's currency are
  // incidental fields that flicker between files; they are out of the key (C4-3) and out of the key base below.
  D10: (f) => { const m = /^D10:(.*):(\d{4}-\d{2}-\d{2})?$/.exec(String(f.id ?? '')); if (!m) return [findingIdentity(f)]; const parts = m[1].split('|'); return [parts[0] ?? '', parts[1] ?? '']; },
};

// Most keys are scoped by marketplace, currency and SKU. D10 is the exception: its event is an order line and
// its SKU/currency come from an incidental fee row (C4-3), so its base is rule + marketplace only.
const BASE = {
  D10: (f) => ['D10', txt(f.marketplace)],
};

/** Measured stability per rule. Filled only from sim/b4-key-stability.mjs output; commit in `measuredOn`. */
export const KEY_VALIDATION = Object.freeze({
  D1: { status: 'validated', note: 'same key in every window that contains the earlier level; absent when the window lacks the baseline (see continuing). Validated on integer-minor levels only: sub-minor level jitter (aggregate drift near a half-minor boundary) flips the key, and the possibleSame tier is the safety net for that case (pinned by C4-10)' },
  D4: { status: 'validated', note: 'engine id moved with the window; the date-free key held. Same integer-minor limit as D1: sub-minor jitter flips the key, possibleSame is the safety net' },
  D5: { status: 'validated', note: 'rate rounded to 0.5 pp; a rate near a rounding edge falls back to possibleSame. Validated on integer-minor fee levels; sub-minor jitter does not move the rate key but can move the evidence behind it' },
  D8: { status: 'validated', note: 'line identity (order, item, fee, amount); day is part of the row, not the window. Validated on integer-minor amounts; sub-minor amount drift flips the key, possibleSame is the safety net' },
  D2: { status: 'unvalidated', note: 'discriminator is the event day plus the SKU set it was seen on (C4-1: two different schedule changes no longer share a key; engine-backed). Not yet measured on the multi-window stability corpus' },
  D3: { status: 'unvalidated', note: 'listing-only; discriminator empty' },
  D6: { status: 'unvalidated', note: 'discriminator is the seller-loaded rate source text (C4-11). A rate change under an unchanged source string is not distinguishable: needs rate and start date as finding fields (engine + golden change). No surcharge corpus across windows' },
  D7: { status: 'unvalidated', note: 'discriminator is amount type, raw description and hold reason, not the human label alone (C4-2). Two raw descriptions under one dictionary label still share a key' },
  D9: { status: 'unvalidated', note: 'needs a pack and a tier corpus across windows' },
  D10: { status: 'unvalidated', note: 'order-line identity; the fee row SKU and file currency are out of the key (C4-3). Not exercised across windows on the stability corpus' },
});

export function validationOf(rule) { return KEY_VALIDATION[rule]?.status ?? 'unvalidated'; }

/** -> { key, weakKey, rule, discriminator:string[], validation } */
export function findingKey(f) {
  const rule = String(f.rule ?? '');
  const d = (DISCRIMINATOR[rule] ?? ((x) => [findingIdentity(x).replace(/\d{4}-\d{2}-\d{2}/g, '')]))(f);
  const base = (BASE[rule] ?? ((x) => [rule, txt(x.marketplace), String(x.currency ?? ''), txt(x.sku)]))(f);
  return {
    key: sha256Text(base.concat(d).join('\u001f')),
    weakKey: sha256Text(base.join('\u001f')),
    rule, discriminator: d, validation: validationOf(rule),
  };
}
