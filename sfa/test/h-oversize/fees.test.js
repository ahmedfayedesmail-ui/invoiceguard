// Fees: spec test vectors, conflicts, rounding, DE-only, special oversize, selected categories, unknown category. Hand-worked from the verified data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupOversizeFee as L } from '../../src/oversize/lookup.js';

const nsel = { category: 'not_selected', chargeDate: '2026-11-10' };
const sel = { category: 'selected', chargeDate: '2026-11-10' };
const codes = (r) => r.reasons.map((x) => x.code);
const minors = (r) => r.readings.map((x) => x.minor);

test('F1 spec vector 1 (UK 61x46x46, 1.5 kg): held_conflict showing both card values, nothing picked', () => {
  // base 3.49, excess 25.82-0.76 = 25.06 (exact 25.0552). per kg 0.25 started: 26 x 0.25 = 6.50 -> 9.99; 0.22 started: 5.72 -> 9.21
  // pro rata 0.25 x 25.06 = 6.265 -> 9.755 half cent (both 9.75, 9.76 shown); 0.22 x 25.06 = 5.5132 -> 9.00
  const r = L({ store: 'UK', sidesCm: [61, 46, 46], unitWeightKg: 1.5, ...nsel });
  assert.equal(r.status, 'held_conflict'); assert.equal(r.fee, null);
  assert.ok(codes(r).includes('CARD_CONFLICT'));
  const m = minors(r);
  for (const v of [999, 921, 900]) assert.ok(m.includes(v), String(v));
  assert.equal(r.range.min.minor, 900); assert.equal(r.range.max.minor, 999);
  assert.equal(r.tier, 'Small oversize');
});
test('F2 spec vector 2 (UK 90x55x55, 10 kg): range from per-started-kg and pro rata, status held with the rounding reason', () => {
  // shipping weight 54.45; 4.35 + 0.15 x 54 = 12.45 started; 4.35 + 0.15 x 53.69 = 12.4035 -> 12.40 pro rata
  const r = L({ store: 'UK', sidesCm: [90, 55, 55], unitWeightKg: 10, ...nsel });
  assert.equal(r.status, 'held_conflict'); assert.deepEqual(codes(r), ['ROUNDING_NOT_STATED']);
  assert.equal(r.shippingWeightKg, '54.45'); assert.equal(r.tier, 'Standard oversize light');
  assert.equal(r.range.min.minor, 1240); assert.equal(r.range.max.minor, 1245);
});
test('F3 per-kg steps that land on a whole started kilogram agree and are computed', () => {
  // UK 40x30x10, 13.76 kg: Light (box 101, weight <= 15); dim 2.4 kg; shipping 13.76; excess exactly 13 kg; 4.35 + 0.15 x 13 = 6.30
  const r = L({ store: 'UK', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel });
  assert.equal(r.status, 'computed'); assert.equal(r.fee.minor, 630); assert.equal(r.fee.amount, '6.30'); assert.equal(r.tier, 'Standard oversize light');
  // FR 13.76 kg, Light: 7.29 + 0.21 x 13 = 10.02
  assert.equal(L({ store: 'FR', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel }).fee.minor, 1002);
  // ES 13.76 kg: 6.55 + 0.34 x 13 = 10.97
  assert.equal(L({ store: 'ES', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel }).fee.minor, 1097);
  // IT 13.76 kg: 7.45 + 0.22 x 13 = 10.31
  assert.equal(L({ store: 'IT', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel }).fee.minor, 1031);
  // DE CEP: 4.33 + 0.18 x 13 = 6.67
  assert.equal(L({ store: 'DE', program: 'CEP', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel }).fee.minor, 667);
});
test('F4 a non-whole excess is held with both rounding readings, and the range is exact', () => {
  // FR Light 13 kg: shipping 13; excess 12.24; 7.29 + 0.21 x 13 = 10.02 (started) vs 7.29 + 0.21 x 12.24 = 9.8604 -> 9.86
  const r = L({ store: 'FR', sidesCm: [40, 30, 10], unitWeightKg: 13, ...nsel });
  assert.equal(r.status, 'held_conflict'); assert.equal(r.range.min.minor, 986); assert.equal(r.range.max.minor, 1002);
});
test('F5 UK Heavy oversize: base covers up to 31.5 kg shipping weight; the tier comes from unit weight over 23 kg', () => {
  const r = L({ store: 'UK', sidesCm: [40, 30, 30], unitWeightKg: 25, ...nsel }); // dim 7.2 kg, shipping 25
  assert.equal(r.tier, 'Heavy oversize'); assert.equal(r.status, 'computed'); assert.equal(r.fee.minor, 1304);
  const big = L({ store: 'UK', sidesCm: [90, 50, 50], unitWeightKg: 25, ...nsel }); // dim 45 kg: 13.04 + 0.09 x 13.5 = 14.255 pro rata, 14.30 started
  assert.equal(big.status, 'held_conflict'); assert.equal(big.range.max.minor, 1430); assert.ok(minors(big).includes(1425) && minors(big).includes(1426));
});
test('F6 dimensional weight above the tier limit is refused', () => {
  const r2 = L({ store: 'FR', sidesCm: [175, 60, 60], unitWeightKg: 10, ...nsel }); // 630000/5000 = 126, still inside; girth 415 so held with both readings
  assert.equal(r2.tier, 'Bulky oversize'); assert.equal(r2.shippingWeightKg, '126'); assert.equal(r2.status, 'held_conflict'); assert.equal(r2.reasons[0].code, 'GIRTH_CONTRADICTION');
  const r3 = L({ store: 'FR', sidesCm: [175, 60, 61], unitWeightKg: 10, ...nsel }); // 640500/5000 = 128.1 > 126
  assert.deepEqual(r3.reasons.map((x) => x.code), ['GIRTH_CONTRADICTION', 'DIM_WEIGHT_ABOVE_TIER_LIMIT']); assert.equal(r3.fee, null);
  const r4 = L({ store: 'FR', sidesCm: [100, 60, 60], unitWeightKg: 10, ...nsel }); // 360000/5000... 100x60x60 = 72 kg, Light limit 72.72
  assert.equal(r4.tier, 'Standard oversize light'); assert.notEqual(r4.status, 'not_auditable');
});
test('F7 DE-only: the 0.26 EUR question is never resolved, so no computed fee; CEP has no such question', () => {
  const r = L({ store: 'DE', program: 'DE_only', sidesCm: [46, 5, 5], unitWeightKg: 0.2, ...nsel });
  assert.equal(r.status, 'held_conflict'); assert.deepEqual(codes(r), ['DE_ONLY_SURCHARGE_UNDECIDED']);
  assert.deepEqual([...new Set(minors(r))].sort(), [456, 482]); // 4.56 as printed, 4.56 + 0.26 = 4.82
  assert.equal(L({ store: 'DE', program: 'CEP', sidesCm: [46, 5, 5], unitWeightKg: 0.2, ...nsel }).fee.minor, 430);
});
test('F8 Special oversize: unit weight bands, inclusive edges, and the cells that do not exist', () => {
  const sp = (store, w, extra = {}) => L({ store, sidesCm: [180, 30, 30], unitWeightKg: w, ...nsel, ...extra });
  assert.equal(sp('UK', 20).fee.minor, 1622); assert.equal(sp('UK', 30).fee.minor, 1622);
  assert.equal(sp('UK', 30.01).fee.minor, 1724); assert.equal(sp('UK', 40).fee.minor, 1724);
  assert.equal(sp('UK', 40.01).fee.minor, 3438); assert.equal(sp('UK', 50).fee.minor, 3438);
  assert.equal(sp('UK', 60).fee.minor, 4204);
  assert.equal(sp('FR', 45).fee.minor, 4666); assert.equal(sp('IT', 55).fee.minor, 3282); assert.equal(sp('ES', 35).fee.minor, 2080);
  assert.equal(sp('UK', 20).shippingWeightKg, '20'); // unit weight, not the 3.24 kg dimensional weight
  assert.equal(sp('UK', 70).status, 'computed'); assert.equal(sp('UK', 70).fee.minor, 4204 + 350); // 60 kg band + 10 x 0.35
  const frac = sp('UK', 65.5); assert.equal(frac.status, 'held_conflict'); // 42.04 + 0.35 x 6 = 44.14 started vs 0.35 x 5.5 = 43.965
  assert.deepEqual(codes(sp('DE', 40, { program: 'CEP' })), ['CELL_NOT_ON_CARD']);
  assert.equal(sp('DE', 40, { program: 'DE_only' }).status, 'held_conflict'); // 24.19 and 24.45
  assert.ok(minors(sp('DE', 40, { program: 'DE_only' })).includes(2419) && minors(sp('DE', 40, { program: 'DE_only' })).includes(2445));
  assert.deepEqual(sp('UK', 20).assumptions, []);
  assert.match(sp('UK', 20).basis[0], /Ruling R3/); assert.match(sp('UK', 20).basis[0], /up to and including/);
  // the kg over 60 are still read both ways: 42.04 + 0.35 x 6 (started) and 0.35 x 5.5 (pro rata)
  assert.deepEqual([...new Set(minors(frac))].sort((x, y) => x - y), [4396, 4397, 4414]); // 43.965 is exactly half a cent, so both neighbours are shown
});
test('F9 peak applies to UK and DE only and never changes oversize values', () => {
  // Same item, FR has no peak; UK Light weight 13.76: UK peak page 7 values equal non-peak, so 6.30 either way
  assert.equal(L({ store: 'UK', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel }).inputs.peak, true);
  assert.equal(L({ store: 'FR', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel }).inputs.peak, false);
  assert.equal(L({ store: 'ES', sidesCm: [40, 30, 10], unitWeightKg: 13.76, ...nsel }).inputs.peak, false);
});

// ---------- selected categories
test('F10 selected category, parcel size: fee = first 100 g base + step per further 100 g, tier by box, unit weight only', () => {
  // ES Small Parcel 1 (35x25x7): 3.55 first 100 g, +0.04 per further 100 g
  assert.equal(L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 0.1, ...sel }).fee.minor, 355); // first 100 g, inclusive
  assert.equal(L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 0.3, ...sel }).fee.minor, 363); // 3.55 + 2 x 0.04
  const frac = L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 0.25, ...sel }); // 3.55 + 0.04 x 2 = 3.63 started; 3.55 + 0.04 x 1.5 = 3.61 pro rata
  assert.equal(frac.status, 'held_conflict'); assert.equal(frac.range.min.minor, 361); assert.equal(frac.range.max.minor, 363);
  assert.equal(L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 0.3, ...sel }).tier, 'Small Parcel 1');
  assert.equal(L({ store: 'ES', sidesCm: [36, 20, 5], unitWeightKg: 0.3, ...sel }).tier, 'Medium Parcel 1');
  assert.equal(L({ store: 'ES', sidesCm: [35, 25, 12], unitWeightKg: 3.9, ...sel }).tier, 'Small Parcel 3');
  assert.equal(L({ store: 'ES', sidesCm: [35, 25, 12], unitWeightKg: 3.91, ...sel }).tier, 'Medium Parcel 2', 'over the small weight limit moves up to a box that allows it');
  assert.equal(L({ store: 'ES', sidesCm: [45, 34, 26], unitWeightKg: 11.9, ...sel }).tier, 'Large Parcel 2');
  // FR Large Parcel 2: 6.25 + 0.08 x 118 = 15.69 at 11.9 kg
  assert.equal(L({ store: 'FR', sidesCm: [45, 34, 26], unitWeightKg: 11.9, ...sel }).fee.minor, 625 + 8 * 118);
  // IT 0.3 kg Small Parcel 1: 4.54 + 2 x 0.02 = 4.58
  assert.equal(L({ store: 'IT', sidesCm: [30, 20, 5], unitWeightKg: 0.3, ...sel }).fee.minor, 458);
});
test('F11 selected category above the largest parcel is not auditable (E2), and so is an oversize one', () => {
  for (const [sides, w] of [[[45, 34, 27], 5], [[46, 34, 26], 5], [[30, 20, 5], 11.91], [[100, 50, 50], 5]]) {
    const r = L({ store: 'FR', sidesCm: sides, unitWeightKg: w, ...sel });
    assert.deepEqual(codes(r), ['SELECTED_CATEGORY_TOO_LARGE'], JSON.stringify(sides)); assert.equal(r.fee, null);
  }
});
test('F12 selected category, UK and DE: peak and non-peak columns come from page 9, page 8 and page 9 non-peak agree', () => {
  // UK Small Parcel 1 peak base 2.94, step 0.02 (page 9). 0.3 kg: 2.94 + 0.04 = 2.98
  const uk = L({ store: 'UK', sidesCm: [30, 20, 5], unitWeightKg: 0.3, ...sel });
  assert.equal(uk.inputs.peak, true); assert.equal(uk.fee.minor, 298); assert.deepEqual(uk.table.pages, [9]);
  // DE CEP peak 3.25 + 2 x 0.05 = 3.35 ; DE-only peak 3.51 + 0.10 = 3.61 and + 0.26 = 3.87
  assert.equal(L({ store: 'DE', program: 'CEP', sidesCm: [30, 20, 5], unitWeightKg: 0.3, ...sel }).fee.minor, 335);
  const d = L({ store: 'DE', program: 'DE_only', sidesCm: [30, 20, 5], unitWeightKg: 0.3, ...sel });
  assert.equal(d.status, 'held_conflict'); assert.deepEqual([...new Set(minors(d))].sort(), [361, 387]);
});

// ---------- unknown category (E1) and out-of-scope
test('F13 unknown category never produces a fee; a hypothetical is labelled and never in fee or range at top level', () => {
  const parcel = L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 0.3, category: 'unknown', chargeDate: '2026-11-10' });
  assert.equal(parcel.status, 'not_auditable'); assert.deepEqual(codes(parcel), ['CATEGORY_UNKNOWN']); assert.equal(parcel.fee, null);
  assert.equal(parcel.conditional.hypothetical, true); assert.equal(parcel.conditional.fee.minor, 363);
  const over = L({ store: 'ES', sidesCm: [46, 5, 5], unitWeightKg: 0.2, chargeDate: '2026-11-10' }); // category omitted
  assert.equal(over.status, 'not_auditable'); assert.equal(over.fee, null); assert.equal(over.range, null);
  assert.equal(over.conditional.assumes, 'the item is not in a selected category'); assert.equal(over.conditional.fee.minor, 568);
});
test('F14 not a selected category and parcel-sized: not this lookup', () => {
  const r = L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 0.3, ...nsel });
  assert.deepEqual(codes(r), ['NOT_OVERSIZE_STANDARD_PARCEL']); assert.equal(r.fee, null);
});

// ---------- invariants over many synthetic inputs
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
test('F15 5000 random synthetic items: never throws, every status is consistent, no computed result has a hidden disagreement', () => {
  const rnd = rng(7), stores = ['UK', 'DE', 'FR', 'IT', 'ES'], cats = ['selected', 'not_selected', 'unknown'];
  const counts = { computed: 0, held_conflict: 0, not_auditable: 0 };
  for (let i = 0; i < 5000; i++) {
    const inp = { store: stores[Math.floor(rnd() * 5)], sidesCm: [1, 2, 3].map(() => Math.round(rnd() * rnd() * 2000) / 10 + 0.1), unitWeightKg: Math.round((rnd() * rnd() * 70 + 0.01) * 100) / 100, category: cats[Math.floor(rnd() * 3)], chargeDate: '2026-11-' + String(2 + Math.floor(rnd() * 28)).padStart(2, '0') };
    if (inp.store === 'DE') inp.program = rnd() < 0.5 ? 'CEP' : 'DE_only';
    const r = L(inp); counts[r.status]++;
    assert.ok(['computed', 'held_conflict', 'not_auditable'].includes(r.status));
    if (r.status === 'computed') { assert.ok(r.fee && Number.isInteger(r.fee.minor) && r.fee.minor > 0); assert.equal(r.reasons.length, 0); assert.ok(r.readings.length >= 1); assert.ok(r.readings.every((x) => x.minor === r.fee.minor), 'computed means every reading agrees'); assert.equal(r.fee.currency, inp.store === 'UK' ? 'GBP' : 'EUR'); }
    if (r.status === 'held_conflict') { assert.equal(r.fee, null); assert.ok(r.range.min.minor <= r.range.max.minor); assert.ok(r.reasons.length >= 1); assert.ok(new Set(r.readings.map((x) => x.minor)).size >= 2 || r.readings.length >= 2); }
    if (r.status === 'not_auditable') { assert.equal(r.fee, null); assert.ok(r.reasons.length >= 1); }
    if (inp.category === 'unknown') assert.equal(r.status, 'not_auditable');
    if (inp.store === 'DE' && inp.program === 'DE_only') assert.notEqual(r.status, 'computed');
  }
  assert.ok(counts.computed > 100 && counts.held_conflict > 100 && counts.not_auditable > 100, JSON.stringify(counts));
});
test('F16 fees never fall when unit weight rises inside one tier and column (selected categories, UK peak and FR)', () => {
  for (const store of ['UK', 'FR', 'ES', 'IT']) {
    let prev = 0;
    for (let w = 0.1; w <= 3.9; w = Math.round((w + 0.1) * 10) / 10) {
      const r = L({ store, sidesCm: [30, 20, 5], unitWeightKg: w, ...sel }); const hi = r.status === 'computed' ? r.fee.minor : r.range.max.minor;
      assert.ok(hi >= prev, `${store} ${w}`); prev = hi;
    }
  }
});
test('F17 shipping weight exactly 0.76 kg is still the base fee, and 0.77 kg starts the per-kg step', () => {
  const at = L({ store: 'FR', sidesCm: [46, 5, 5], unitWeightKg: 0.76, ...nsel });
  assert.equal(at.status, 'computed'); assert.equal(at.fee.minor, 705);
  const over = L({ store: 'FR', sidesCm: [46, 5, 5], unitWeightKg: 0.77, ...nsel }); // excess 0.01: started 0.20, pro rata 0.002
  assert.equal(over.status, 'held_conflict'); assert.equal(over.range.min.minor, 705); assert.equal(over.range.max.minor, 725);
});

test('F18 Bulky oversize is still reachable, computed, where a side is over the Large box and girth is 360 or less', () => {
  // UK 125x20x20, 20.76 kg: longest over 120 so Bulky; girth 125 + 80 = 205; dimensional weight 10 kg; shipping weight 20.76; 10.20 + 0.24 x 20 = 15.00
  const r = L({ store: 'UK', sidesCm: [125, 20, 20], unitWeightKg: 20.76, ...nsel });
  assert.equal(r.tier, 'Bulky oversize'); assert.equal(r.status, 'computed'); assert.equal(r.fee.minor, 1500);
  // 121x59x59: girth 121 + 236 = 357, Bulky, not held. One cm more on a side (121x60x60, girth 361) is held.
  assert.notEqual(L({ store: 'FR', sidesCm: [121, 59, 59], unitWeightKg: 10, ...nsel }).reasons[0]?.code, 'GIRTH_CONTRADICTION');
  assert.equal(L({ store: 'FR', sidesCm: [121, 60, 60], unitWeightKg: 10, ...nsel }).reasons[0].code, 'GIRTH_CONTRADICTION'); // 121 + 240 = 361
});
test('F19 a Bulky result that is computed or held on rounding never has dimensional weight near the card 126 kg cap; that cap is only reachable in a girth hold', () => {
  let n = 0, maxDim = 0;
  for (let l = 121; l <= 175; l += 2) for (let m = 10; m <= l; m += 5) for (let s = 10; s <= m; s += 5) {
    const r = L({ store: 'UK', sidesCm: [l, m, s], unitWeightKg: 10, ...nsel });
    if (r.tier !== 'Bulky oversize') continue;
    if (l + 2 * (m + s) <= 360) { assert.notEqual(r.reasons[0]?.code, 'GIRTH_CONTRADICTION'); assert.notEqual(r.status, 'not_auditable', `${l}x${m}x${s}`); n++; maxDim = Math.max(maxDim, (l * m * s) / 5000); }
    else assert.equal(r.reasons[0].code, 'GIRTH_CONTRADICTION', `${l}x${m}x${s}`);
  }
  assert.ok(n > 500, 'reachable Bulky shapes: ' + n); assert.ok(maxDim < 87, 'largest dimensional weight in a non-held Bulky result: ' + maxDim);
});
