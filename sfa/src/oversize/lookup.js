// EU/UK oversize and selected-category FBA fulfilment fee lookup (spec: docs/research/eu-oversize-lookup-spec.md).
// Every number comes from src/oversize/data/*.json. Where the card does not decide, the answer is held_conflict or not_auditable, never a guess.
// Pure and synchronous. Exact arithmetic (BigInt rationals), so a cent boundary is never decided by float noise.
import { readFileSync } from 'node:fs';

const load = (n) => JSON.parse(readFileSync(new URL('./data/' + n, import.meta.url), 'utf8'));
export const DATA = load('eu-oversize-and-selected-categories.json');
export const SUPP = load('supplement.json');
const P6 = DATA['oversizeLocalPanEU_effective_2026-11-02_page6'];
const P7 = DATA['oversizeLocalPanEU_page7_nonpeak_and_peak'];
const S8 = DATA['selectedCategoriesLocalPanEU_page8_nonpeak'];
const S9 = DATA['selectedCategoriesPeak_page9'];

// ---- exact rationals
const big = (x) => BigInt(x);
const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a || 1n; };
const R = (n, d = 1n) => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d); return { n: n / g, d: d / g }; };
function fromDecimal(x) {
  let s = typeof x === 'number' ? (Number.isFinite(x) ? String(x) : null) : typeof x === 'string' ? x.trim() : null;
  if (s === null) return null;
  if (/e/i.test(s) && typeof x === 'number') s = x.toFixed(12);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const f = m[2] ?? '';
  return R(big(m[1] + f), 10n ** big(f.length));
}
const add = (a, b) => R(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a, b) => R(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a, b) => R(a.n * b.n, a.d * b.d);
const div = (a, b) => R(a.n * b.d, a.d * b.n);
const cmp = (a, b) => { const l = a.n * b.d, r = b.n * a.d; return l < r ? -1 : l > r ? 1 : 0; };
const le = (a, b) => cmp(a, b) <= 0;
const lt = (a, b) => cmp(a, b) < 0;
const eq = (a, b) => cmp(a, b) === 0;
const max = (a, b) => (cmp(a, b) >= 0 ? a : b);
const ceilR = (a) => { const q = a.n / a.d; return a.n % a.d === 0n ? R(q) : R(q + 1n); };
const num = (x) => fromDecimal(x);
const ZERO = R(0n), ONE = R(1n);
// exact cents candidates: nearest cent half up; exactly half a cent gives both neighbours (the card does not state a rule)
function centsOf(v) {
  const c = mul(v, R(100n)); const fl = c.n / c.d; const rem = c.n - fl * c.d;
  if (rem === 0n) return [fl];
  const twice = rem * 2n;
  if (twice < c.d) return [fl];
  if (twice > c.d) return [fl + 1n];
  return [fl, fl + 1n];
}
const dec = (v, dp = 6) => { // decimal string, trimmed
  let n = v.n; const neg = n < 0n; if (neg) n = -n;
  const scale = 10n ** big(dp); const q = (n * scale) / v.d; let s = q.toString().padStart(dp + 1, '0');
  s = s.slice(0, s.length - dp) + '.' + s.slice(s.length - dp); s = s.replace(/\.?0+$/, '');
  return (neg ? '-' : '') + s;
};
const money = (minor, currency) => ({ currency, minor: Number(minor), amount: (minor < 0n ? '-' : '') + (minor < 0n ? -minor : minor) / 100n + '.' + String((minor < 0n ? -minor : minor) % 100n).padStart(2, '0') });

// ---- result helpers
const REASON_TEXT = {
  ITEM_SIZE_UNKNOWN: 'The settlement file does not carry the item size or weight, and none was supplied from Fee Preview or the seller, so no oversize or selected-category fee can be worked out.',
  INPUT_INVALID: 'An input is missing or not a plain positive number or a valid value.',
  STORE_NOT_SUPPORTED: 'Only UK, DE, FR, IT and ES are supported by this lookup.',
  PROGRAM_UNKNOWN: 'For Germany the lookup needs to know whether the unit is in the Central Europe Programme (CEP) or DE-only.',
  DATE_INVALID: 'The charge date is missing or not a real date (YYYY-MM-DD).',
  DATE_BEFORE_CARD: 'The charge is dated before 2026-11-02, the date the card read here took effect. Oversize and selected-category rates changed on 2025-12-15 and 2026-02-01 and those tables are not read.',
  DATE_AFTER_CARD_WINDOW: 'Peak window ended, next rate card not read. This lookup prices charges from 2026-11-02 to 2027-01-14, the end of the peak window; the card itself states no end date.',
  NETWORK_NOT_SUPPORTED: 'Only local and pan-European fulfilment is read. European Fulfilment Network and Remote Fulfilment columns are not used.',
  CATEGORY_UNKNOWN: 'Whether the item is in a selected category is not known. Amazon assigns it per item and the lookup never guesses it.',
  SELECTED_CATEGORY_TOO_LARGE: 'A selected-category item above the Large Parcel 2 box or 11.9 kg has no table in the verified data.',
  NOT_OVERSIZE_STANDARD_PARCEL: 'The item fits a parcel tier and is not a selected category, so the standard fulfilment pack applies, not this lookup.',
  GIRTH_CONTRADICTION: 'The card\'s Bulky or Heavy oversize row and its Special oversize girth test (girth over 360 cm, girth = longest + 2 x (median + shortest)) cannot both hold for this item. Both fees are shown, neither is picked.',
  TIER_AMBIGUOUS_WITHIN_UNCERTAINTY: 'The unit weight is within the stated measurement uncertainty of a tier cut, and the tier changes across it.',
  DIM_WEIGHT_ABOVE_TIER_LIMIT: 'The dimensional weight is above the highest dimensional weight the card states for this tier.',
  CELL_NOT_ON_CARD: 'The card has no value for this store and tier (for example CEP has no Special oversize column).',
  CARD_CONFLICT: 'Amazon\'s own card gives two different values for a cell this result uses (UK Small oversize per kg above 760 g is +0.25 on page 6 and +0.22 on page 7). Both are shown, neither is picked.',
  ROUNDING_NOT_STATED: 'The card does not say whether per-kg or per-100 g steps count per started unit or pro rata, and the two readings differ by at least a cent.',
  DE_ONLY_SURCHARGE_UNDECIDED: 'Card footnote 5 adds 0.26 EUR per unit for German fulfilment centres outside CEP, and the card does not say whether the DE-only column already includes it. Both readings are shown.',
  DIM_WEIGHT_ROUNDING_NOT_STATED: 'The card does not say how dimensional weight is rounded and the readings differ by at least a cent.'
};
const reason = (code, extra) => ({ code, text: REASON_TEXT[code], ...(extra ? { detail: extra } : {}) });
const TABLE = (pages) => ({ document: SUPP.document, url: SUPP.url, effective: SUPP.effectiveFrom, pages });
const refuse = (codes, base = {}) => ({ status: 'not_auditable', fee: null, range: null, readings: [], reasons: codes.map((c) => (typeof c === 'string' ? reason(c) : c)), excludes: SUPP.excludedAddOns, ...base });

function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const STORES = ['UK', 'DE', 'FR', 'IT', 'ES'];
const CUR = { UK: 'GBP', DE: 'EUR', FR: 'EUR', IT: 'EUR', ES: 'EUR' };

// ---- cell candidates: every value the card gives for one cell (page 6 and, for UK/CEP/DE_only, page 7). More than one distinct value is a card conflict.
const P7COLS = new Set(['UK', 'CEP', 'DE_only']);
function distinct(vals) { const out = []; for (const v of vals) { if (v === undefined || v === null) return null; const r = num(v); if (!out.some((o) => eq(o, r))) out.push(r); } return out; }
function oCell(getter6, getter7, col, peak) {
  const vals = [getter6(col)];
  if (P7COLS.has(col)) vals.push(getter7(col + (peak ? '_peak' : '_np')));
  return distinct(vals);
}
const tierByName = (name) => P6.tiers.find((t) => t.tier === name);
const tier7 = (name) => P7.tiers.find((t) => t.tier === name);

function normalise(input) {
  const bad = (why) => ({ error: refuse([reason('INPUT_INVALID', why)]) });
  if (!input || typeof input !== 'object') return bad('input must be an object');
  const { store, sidesCm, unitWeightKg, chargeDate } = input;
  if (!STORES.includes(store)) return { error: refuse([store === undefined ? reason('INPUT_INVALID', 'store missing') : reason('STORE_NOT_SUPPORTED', String(store).slice(0, 20))]) };
  if ((sidesCm === undefined || sidesCm === null) && (unitWeightKg === undefined || unitWeightKg === null)) return { error: refuse(['ITEM_SIZE_UNKNOWN'], { store }) };
  if (!Array.isArray(sidesCm) || sidesCm.length !== 3) return bad('sidesCm must be three numbers');
  const sides = sidesCm.map((s) => (typeof s === 'string' || typeof s === 'number' ? fromDecimal(s) : null));
  if (sides.some((s) => !s || s.n === 0n)) return bad('each side must be a positive decimal number');
  sides.sort((a, b) => cmp(b, a));
  const w = typeof unitWeightKg === 'string' || typeof unitWeightKg === 'number' ? fromDecimal(unitWeightKg) : null;
  if (!w || w.n === 0n) return bad('unitWeightKg must be a positive decimal number');
  let unc = ZERO;
  if (input.unitWeightUncertaintyKg !== undefined) { unc = fromDecimal(input.unitWeightUncertaintyKg); if (!unc) return bad('unitWeightUncertaintyKg must be a non-negative decimal number'); }
  if (!validDate(chargeDate)) return { error: refuse(['DATE_INVALID']) };
  const category = input.category ?? 'unknown';
  if (!['selected', 'not_selected', 'unknown'].includes(category)) return bad('category must be selected, not_selected or unknown');
  if (input.network !== undefined && input.network !== 'local') return { error: refuse(['NETWORK_NOT_SUPPORTED']) };
  let program = null;
  if (store === 'DE') { if (input.program === 'CEP' || input.program === 'DE_only') program = input.program; else return { error: refuse(['PROGRAM_UNKNOWN']) }; }
  if (chargeDate > SUPP.validTo.date) return { error: refuse(['DATE_AFTER_CARD_WINDOW'], { table: TABLE([]) }) };
  if (chargeDate < SUPP.effectiveFrom) return { error: refuse(['DATE_BEFORE_CARD'], { table: TABLE([]) }) };
  const peak = SUPP.peak.stores.includes(store) && chargeDate >= SUPP.peak.from && chargeDate <= SUPP.peak.to;
  return { store, sides, w, unc, category, program, peak, chargeDate };
}

const inputsEcho = (n) => ({ store: n.store, sortedSidesCm: n.sides.map((s) => dec(s)), unitWeightKg: dec(n.w), program: n.program, category: n.category, chargeDate: n.chargeDate, peak: n.peak });

// ---- weight and box helpers
const fitsBox = (sides, box) => sides.every((s, i) => le(s, num(box[i])));
function dimReadings(sides) {
  const raw = div(mul(mul(sides[0], sides[1]), sides[2]), num(SUPP.dimensionalWeightDivisor));
  const c = mul(raw, R(100n)); const fl = R(c.n / c.d);
  const nearest = eq(c, fl) ? fl : ((c.n - fl.n * c.d) * 2n >= c.d ? add(fl, ONE) : fl);
  const up = ceilR(c);
  const list = [{ label: 'dim weight exact', v: raw }, { label: 'dim weight rounded to 0.01 kg', v: div(nearest, R(100n)) }, { label: 'dim weight rounded up to 0.01 kg', v: div(up, R(100n)) }];
  return list;
}

// ---- oversize tier choice. Tier by box and UNIT weight (never dimensional weight). Inclusive "up to" per E4.
function oversizeTier(n, w) {
  const SO = P6.specialOversize;
  if (lt(num(SO.unitWeightOverKg), w) || lt(num(SO.longestSideOverCm), n.sides[0])) return 'Special oversize';
  const small = tierByName('Small oversize'), light = tierByName('Standard oversize light'), heavy = tierByName('Standard oversize heavy'), large = tierByName('Standard oversize large'), bulky = tierByName('Bulky oversize'), heavyO = tierByName('Heavy oversize');
  if (lt(num(heavyO.unitWeightOverKg), w)) return heavyO.tier;
  if (fitsBox(n.sides, small.boxCm) && le(w, num(small.unitWeightMaxKg))) return small.tier;
  if (fitsBox(n.sides, light.boxCm)) { if (le(w, num(light.unitWeightMaxKg))) return light.tier; return heavy.tier; }
  if (fitsBox(n.sides, large.boxCm)) return large.tier;
  return bulky.tier;
}
const parcelTiers = () => SUPP.selectedCategoryTierOrder.map((name) => S8.tiers.find((t) => t.tier === name));
const largestParcel = () => { const t = parcelTiers().at(-1); return { box: t.boxCm, kg: num(t.unitWeightMaxKg) }; };
const fitsParcel = (sides, w) => { const p = largestParcel(); return fitsBox(sides, p.box) && le(w, p.kg); };

// readings combine: [{label, value(rational EUR/GBP)}]
function finish(n, base, readings, extraReasons, tierName, table, shipping) {
  const cur = CUR[n.store];
  const cents = new Set(); const rows = [];
  for (const r of readings) { for (const c of centsOf(r.value)) { cents.add(c); rows.push({ label: r.label, ...money(c, cur) }); } }
  const sorted = [...cents].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const out = { ...base, store: n.store, inputs: inputsEcho(n), tier: tierName, table, excludes: SUPP.excludedAddOns, readings: dedupeRows(rows), ...shipping };
  if (extraReasons.length === 0 && sorted.length === 1) return { ...out, status: 'computed', fee: money(sorted[0], cur), range: null, reasons: [] };
  const reasons = extraReasons.length ? extraReasons : [reason('ROUNDING_NOT_STATED')];
  return { ...out, status: 'held_conflict', fee: null, range: { currency: cur, min: money(sorted[0], cur), max: money(sorted.at(-1), cur) }, reasons };
}
const dedupeRows = (rows) => { const s = new Set(); return rows.filter((r) => { const k = r.label + '|' + r.minor; if (s.has(k)) return false; s.add(k); return true; }); };

// DE-only surcharge readings: every reading is also computed with the 0.26 add-on
function withDeOnly(n, readings, reasons) {
  if (!(n.store === 'DE' && n.program === 'DE_only')) return readings;
  reasons.push(reason('DE_ONLY_SURCHARGE_UNDECIDED'));
  const s = num(SUPP.deOnlyNonCepSurchargeEur.amount);
  return readings.flatMap((r) => [{ label: r.label + ', DE_only column as printed', value: r.value }, { label: r.label + ', DE_only column plus 0.26 EUR non-CEP surcharge', value: add(r.value, s) }]);
}

const girthOf = (n) => add(n.sides[0], mul(R(2n), add(n.sides[1], n.sides[2])));
function oversizeFee(n, forced = null) {
  const col = n.store === 'UK' ? 'UK' : n.store === 'DE' ? (n.program === 'CEP' ? 'CEP' : 'DE_only') : n.store;
  const stepOf = (w) => oversizeTier(n, w);
  let tierName = forced ?? stepOf(n.w);
  if (!forced && tierName !== 'Special oversize' && lt(num(P6.specialOversize.orGirthOverCm), girthOf(n))) return girthContradiction(n, tierName);
  if (!forced && n.unc.n > 0n) {
    const lo = sub(n.w, n.unc), hi = add(n.w, n.unc);
    const tl = lt(ZERO, lo) ? stepOf(lo) : stepOf(n.w), th = stepOf(hi);
    if (tl !== tierName || th !== tierName) return refuse(['TIER_AMBIGUOUS_WITHIN_UNCERTAINTY'], { store: n.store, inputs: inputsEcho(n), tier: null });
  }
  const reasons = [];
  const tblPages = [6, 7];
  const cellFail = () => refuse([reason('CELL_NOT_ON_CARD', `${col} / ${tierName}`)], { store: n.store, inputs: inputsEcho(n), tier: tierName, table: TABLE(tblPages) });
  if (tierName === 'Special oversize') {
    const SO6 = P6.specialOversize, SO7 = P7.specialOversize;
    const bands = SO6.bands.map((b, i) => ({ upTo: num(b.upToKg), cands: oCell((c) => b.fee[c], (c) => SO7.bands[i].fee[c], col, n.peak) }));
    const over = oCell((c) => SO6.plusPerKgOver60[c], (c) => SO7.plusPerKgOver60[c], col, n.peak);
    if (bands.some((b) => !b.cands) || !over) return cellFail();
    const shipping = { shippingWeightKg: dec(n.w), shippingWeightBasis: 'unit weight (card footnote 4: special oversize uses unit weight)' };
    let cands; const last = bands.at(-1);
    if (le(n.w, last.upTo)) { const b = bands.find((x) => le(n.w, x.upTo)); cands = b.cands.map((v) => [`band up to ${dec(b.upTo)} kg`, v]); }
    else {
      const ex = sub(n.w, last.upTo);
      cands = [];
      for (const bf of last.cands) for (const pk of over) { cands.push(['over 60 kg, prorata', add(bf, mul(pk, ex))]); cands.push(['over 60 kg, per started kg', add(bf, mul(pk, ceilR(ex)))]); }
    }
    const rs = cands.map(([l, v]) => ({ label: l, value: v }));
    const used = le(n.w, last.upTo) ? [bands.find((x) => le(n.w, x.upTo))] : [last];
    if (used.some((b) => b.cands.length > 1) || (!le(n.w, last.upTo) && over.length > 1)) reasons.push(reason('CARD_CONFLICT'));
    const finalRs = withDeOnly(n, rs, reasons);
    const res = finish(n, {}, finalRs, reasons, tierName, TABLE(tblPages), shipping);
    res.assumptions = [];
    res.basis = ['Special oversize bands are read from the card as over the previous band and up to and including this band (card rows <= 30, 40, 50, 60 kg, ascending). Above 60 kg the fee is the 60 kg band fee plus the per-kg amount times (unit weight - 60), the same layout as every other tier\'s "above the threshold" row. Ruling R3, 2026-11-29. Rounding of the kilograms over 60 is not stated by the card, so both readings are shown.'];
    return res;
  }
  const t6 = tierByName(tierName), t7 = tier7(tierName);
  const baseC = oCell((c) => t6.baseFee[c], (c) => t7.baseFee[c], col, n.peak);
  const perC = oCell((c) => t6.plusPerKgAbove[c], (c) => t7.plusPerKgAbove[c], col, n.peak);
  if (!baseC || !perC) return cellFail();
  const thr = num(t6.baseFeeUpToShippingWeightKg);
  const dims = dimReadings(n.sides);
  const dimMax = num(t6.dimWeightMaxKg);
  const swList = []; // distinct shipping weights with label
  for (const d of dims) { const sw = max(n.w, d.v); if (lt(dimMax, sw)) return refuse(['DIM_WEIGHT_ABOVE_TIER_LIMIT'], { store: n.store, inputs: inputsEcho(n), tier: tierName, table: TABLE(tblPages) }); if (!swList.some((x) => eq(x.sw, sw))) swList.push({ sw, label: n.w && eq(sw, n.w) ? 'shipping weight = unit weight' : d.label }); }
  let rs = [];
  for (const { sw, label } of swList) {
    if (le(sw, thr)) { for (const b of baseC) rs.push({ label: `${label} (${dec(sw)} kg): base fee only`, value: b }); continue; }
    const ex = sub(sw, thr);
    for (const b of baseC) for (const p of perC) { rs.push({ label: `${label} (${dec(sw)} kg): per started kg, step ${dec(p)}`, value: add(b, mul(p, ceilR(ex))) }); rs.push({ label: `${label} (${dec(sw)} kg): pro rata, step ${dec(p)}`, value: add(b, mul(p, ex)) }); }
  }
  const usesPer = swList.some((x) => lt(thr, x.sw));
  if (baseC.length > 1 || (usesPer && perC.length > 1)) reasons.push(reason('CARD_CONFLICT'));
  rs = withDeOnly(n, rs, reasons);
  const shipping = swList.length === 1 ? { shippingWeightKg: dec(swList[0].sw) } : { shippingWeightKg: null, shippingWeightKgReadings: swList.map((x) => dec(x.sw)) };
  return finish(n, {}, rs, reasons, tierName, TABLE(tblPages), shipping);
}

// Ruling R1 (2026-11-29): girth over 360 cm and a Bulky or Heavy tier cannot both hold. Show both fees, pick neither.
function girthContradiction(n, tierName) {
  const g = girthOf(n);
  const a = oversizeFee(n, tierName), b = oversizeFee(n, 'Special oversize');
  const base = { store: n.store, inputs: inputsEcho(n), tier: tierName, alternativeTier: 'Special oversize', table: TABLE([6, 7]), excludes: SUPP.excludedAddOns };
  const rs = [...a.readings.map((r) => ({ ...r, label: `as ${tierName} by shipping weight: ${r.label}` })), ...b.readings.map((r) => ({ ...r, label: `as Special oversize by unit weight: ${r.label}` }))];
  const sub = [...a.reasons, ...b.reasons].filter((r) => r.code !== 'GIRTH_CONTRADICTION');
  const head = reason('GIRTH_CONTRADICTION', `girth ${dec(g)} cm`);
  if (!a.readings.length || !b.readings.length) return { ...base, status: 'not_auditable', fee: null, range: null, readings: [], reasons: [head, ...[a, b].filter((x) => !x.readings.length).flatMap((x) => x.reasons)] };
  const cents = rs.map((r) => BigInt(r.minor)).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)), cur = CUR[n.store];
  const seen = new Set(); const reasons = [head, ...sub.filter((r) => !seen.has(r.code) && seen.add(r.code))];
  return { ...base, status: 'held_conflict', fee: null, range: { currency: cur, min: money(cents[0], cur), max: money(cents.at(-1), cur) }, readings: rs, reasons, shippingWeightKg: a.shippingWeightKg ?? null, ...(a.shippingWeightKgReadings ? { shippingWeightKgReadings: a.shippingWeightKgReadings } : {}), shippingWeightBasis: 'Bulky or Heavy reading: greater of unit and dimensional weight; Special oversize reading: unit weight' };
}

function selectedFee(n) {
  const col8 = n.store === 'DE' ? (n.program === 'CEP' ? 'CEP' : 'DE_nonCEE') : n.store;
  const col9 = n.store === 'DE' ? (n.program === 'CEP' ? 'CEP' : 'DE_only') : n.store;
  const tier = parcelTiers().find((t) => fitsBox(n.sides, t.boxCm) && le(n.w, num(t.unitWeightMaxKg)));
  if (!tier) return refuse(['SELECTED_CATEGORY_TOO_LARGE'], { store: n.store, inputs: inputsEcho(n) });
  const t9 = S9.tiers.find((t) => t.tier === tier.tier);
  const cell = (field) => {
    const vals = [tier[field][col8]];
    if (['UK', 'DE'].includes(n.store)) vals.push(t9[field][col9 + (n.peak ? '_peak' : '_np')]);
    // peak value is only on page 9; non-peak is on both pages and must agree
    if (n.peak && ['UK', 'DE'].includes(n.store)) return distinct([vals[1]]);
    return distinct(vals);
  };
  const baseC = cell('baseFeeFirst100g'), perC = cell('plusPerAdditional100g');
  const pages = n.peak ? [9] : (['UK', 'DE'].includes(n.store) ? [8, 9] : [8]);
  if (!baseC || !perC) return refuse([reason('CELL_NOT_ON_CARD', `${col8} / ${tier.tier}`)], { store: n.store, inputs: inputsEcho(n), tier: tier.tier, table: TABLE(pages) });
  const reasons = [];
  const hundred = R(1n, 10n);
  const units = div(n.w, hundred); // number of 100 g units in the unit weight
  const further = lt(ONE, units) ? sub(units, ONE) : ZERO;
  let rs = [];
  for (const b of baseC) for (const p of perC) {
    if (further.n === 0n) rs.push({ label: 'first 100 g only', value: b });
    else { rs.push({ label: `per started 100 g, step ${dec(p)}`, value: add(b, mul(p, ceilR(further))) }); rs.push({ label: `pro rata, step ${dec(p)}`, value: add(b, mul(p, further)) }); }
  }
  if (baseC.length > 1 || (further.n !== 0n && perC.length > 1)) reasons.push(reason('CARD_CONFLICT'));
  rs = withDeOnly(n, rs, reasons);
  const res = finish(n, {}, rs, reasons, tier.tier, TABLE(pages), { shippingWeightKg: dec(n.w), shippingWeightBasis: 'unit weight (card footnote 4)' });
  res.assumptions = ['Tier rule is a reading, not stated by the card: the first tier in card order (Small Parcel 1 to Large Parcel 2) whose box fits the sorted sides and whose unit weight limit holds. Checked by the research owner over 54,920 size and weight combinations: wherever two or more tiers fit, the first fit is also the cheapest. Ruling R4, 2026-11-29.'];
  return res;
}

// Ruling R5: limits are inclusive with no tolerance (E4). A value exactly on a cut is computed and flagged; Amazon measures the packaged item.
function cutNotes(n) {
  const boxes = [...P6.tiers, ...S8.tiers].map((t) => t.boxCm).filter((b) => Array.isArray(b) && b.length === 3 && b.every((x) => typeof x === 'number'));
  boxes.push([P6.specialOversize.longestSideOverCm]);
  const weights = [...P6.tiers, ...S8.tiers].flatMap((t) => [t.unitWeightMaxKg, t.unitWeightOverKg]).filter((x) => typeof x === 'number');
  weights.push(P6.specialOversize.unitWeightOverKg);
  const hits = [];
  if (weights.some((x) => eq(num(x), n.w))) hits.push(`unit weight ${dec(n.w)} kg`);
  n.sides.forEach((sd, i) => { if (boxes.some((b) => b[i] !== undefined && eq(num(b[i]), sd))) hits.push(`${i === 0 ? 'longest' : i === 1 ? 'median' : 'shortest'} side ${dec(sd)} cm`); });
  return hits.length ? [`The declared ${hits.join(' and ')} sit exactly on a published limit. Limits are inclusive and no tolerance is applied, so the fee is computed as stated. Amazon measures the packaged item, so a different measured value can change the tier.`] : [];
}

export function lookupOversizeFee(input) {
  const n = normalise(input);
  if (n.error) return n.error;
  const out = lookupCore(n);
  if (out.status !== 'not_auditable') out.notes = cutNotes(n);
  return out;
}
function lookupCore(n) {
  const parcel = fitsParcel(n.sides, n.w);
  const tag = (r, extra) => ({ ...r, ...extra });
  if (n.category === 'selected') return parcel ? selectedFee(n) : refuse(['SELECTED_CATEGORY_TOO_LARGE'], { store: n.store, inputs: inputsEcho(n) });
  if (n.category === 'not_selected') return parcel ? refuse(['NOT_OVERSIZE_STANDARD_PARCEL'], { store: n.store, inputs: inputsEcho(n) }) : oversizeFee(n);
  // unknown category (E1): never choose. Show the one number that would apply if the assumption were true, labelled hypothetical.
  const hypo = parcel ? selectedFee(n) : oversizeFee(n);
  const out = refuse(['CATEGORY_UNKNOWN'], { store: n.store, inputs: inputsEcho(n) });
  if (hypo.status !== 'not_auditable') out.conditional = tag({ hypothetical: true, assumes: parcel ? 'the item is in a selected category' : 'the item is not in a selected category' }, { status: hypo.status, tier: hypo.tier, fee: hypo.fee, range: hypo.range });
  return out;
}
export const _internals = { REASON_TEXT, P6, P7, S8, S9 };
