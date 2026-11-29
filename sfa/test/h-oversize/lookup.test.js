// Oversize and selected-category lookup. Synthetic inputs only; every expected number is worked by hand from the verified rate-card data (cell values quoted in each test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { lookupOversizeFee as L, DATA, SUPP } from '../../src/oversize/lookup.js';

const base = { category: 'not_selected', chargeDate: '2026-11-10' };
const codes = (r) => r.reasons.map((x) => x.code);
const P6 = DATA['oversizeLocalPanEU_effective_2026-11-02_page6'], P7 = DATA['oversizeLocalPanEU_page7_nonpeak_and_peak'];

// ---------- data integrity
test('H1 the two oversize pages differ in exactly the one cell the data records as a conflict', () => {
  const diffs = [];
  P6.tiers.forEach((t, i) => {
    for (const kind of ['baseFee', 'plusPerKgAbove']) for (const col of ['UK', 'CEP', 'DE_only']) for (const sfx of ['_np', '_peak']) {
      const a = t[kind][col], b = P7.tiers[i][kind][col + sfx];
      assert.ok(typeof a === 'number' && typeof b === 'number', `${t.tier} ${kind} ${col}${sfx} present`);
      if (a !== b) diffs.push(`${t.tier}|${kind}|${col}${sfx}`);
    }
  });
  assert.deepEqual(diffs, ['Small oversize|plusPerKgAbove|UK_np', 'Small oversize|plusPerKgAbove|UK_peak']);
  assert.equal(DATA.conflictsInAmazonCard.length, 1);
  assert.equal(DATA.conflictsInAmazonCard[0].id, 'UK-small-oversize-per-kg');
});
test('H2 on page 7 the non-peak and peak oversize cells are equal everywhere', () => {
  for (const t of P7.tiers) for (const kind of ['baseFee', 'plusPerKgAbove']) for (const c of ['UK', 'CEP', 'DE_only']) assert.equal(t[kind][c + '_np'], t[kind][c + '_peak'], `${t.tier} ${kind} ${c}`);
  for (const b of P7.specialOversize.bands) for (const c of ['UK', 'DE_only']) assert.equal(b.fee[c + '_np'], b.fee[c + '_peak']);
});
test('H3 the UK-only data file agrees with the UK cells of the EU file, except the recorded conflict', () => {
  const uk = JSON.parse(readFileSync(new URL('../../src/oversize/data/uk-oversize-fba-fulfilment.json', import.meta.url), 'utf8'));
  assert.match(uk.conflict, /0\.25 on card page 6 and 0\.22 on page 7/);
  for (const t of uk.tiers.filter((x) => x.name !== 'Special oversize')) {
    const e = P6.tiers.find((x) => x.tier === t.name);
    const feeKey = Object.keys(t).find((k) => k.startsWith('fee_upTo_')), perKey = Object.keys(t).find((k) => k.startsWith('perKgAbove_'));
    assert.equal(t[feeKey], e.baseFee.UK, t.name);
    if (t.name !== 'Small oversize') assert.equal(t[perKey], e.plusPerKgAbove.UK, t.name);
    else assert.equal(t[perKey], 0.25);
  }
});
test('H4 the largest selected-category parcel equals the largest standard parcel in every shipped pack, so "oversize" means the same thing in both', () => {
  const root = new URL('../../src/rulepack/packs/', import.meta.url);
  let seen = 0;
  for (const mkt of readdirSync(root).filter((m) => !m.startsWith('.'))) for (const f of readdirSync(new URL(mkt + '/', root)).filter((n) => /^fba-fulfilment-standard/.test(n))) {
    const p = JSON.parse(readFileSync(new URL(`${mkt}/${f}`, root), 'utf8'));
    const sp = p.tiers.find((t) => t.name === 'Standard parcel'); if (!sp) continue;
    assert.deepEqual([sp.maxLongest, sp.maxMedian, sp.maxShortest, sp.maxWeight], [45, 34, 26, 11.9], `${mkt}/${f}`); seen++;
  }
  assert.ok(seen >= 5, 'packs were found and compared');
  const lp2 = DATA.selectedCategoriesLocalPanEU_page8_nonpeak.tiers.at(-1);
  assert.deepEqual([...lp2.boxCm, lp2.unitWeightMaxKg], [45, 34, 26, 11.9]);
});
test('H5 every number the lookup can print comes from the data: the supplement holds no fee rates', () => {
  assert.deepEqual(Object.keys(SUPP).filter((k) => /rate|fee/i.test(k)), []);
  assert.equal(SUPP.deOnlyNonCepSurchargeEur.amount, '0.26');
});

// ---------- inputs
test('H6 invalid inputs are refused, never coerced', () => {
  const ok = { store: 'UK', sidesCm: [46, 5, 5], unitWeightKg: 0.2, ...base };
  assert.equal(L(ok).status, 'computed');
  for (const bad of [null, 'x', {}, { ...ok, store: 'NL' }, { ...ok, store: undefined }, { ...ok, sidesCm: [46, 5] }, { ...ok, sidesCm: [46, 5, 0] }, { ...ok, sidesCm: [46, 5, -1] }, { ...ok, sidesCm: [46, 5, NaN] }, { ...ok, sidesCm: [46, 5, Infinity] }, { ...ok, sidesCm: [46, 5, '5,5'] }, { ...ok, sidesCm: [46, 5, null] }, { ...ok, sidesCm: [46, 5, true] }, { ...ok, unitWeightKg: 0 }, { ...ok, unitWeightKg: -1 }, { ...ok, unitWeightKg: NaN }, { ...ok, unitWeightKg: '1e3' }, { ...ok, unitWeightKg: undefined }, { ...ok, category: 'maybe' }, { ...ok, unitWeightUncertaintyKg: 'x' }]) {
    const r = L(bad);
    assert.equal(r.status, 'not_auditable', JSON.stringify(bad));
    assert.equal(r.fee, null);
    assert.ok(['INPUT_INVALID', 'STORE_NOT_SUPPORTED'].includes(codes(r)[0]), JSON.stringify(bad));
  }
});
test('H7 dates: missing, impossible, before the card and after its window are refused', () => {
  const ok = { store: 'ES', sidesCm: [46, 5, 5], unitWeightKg: 0.2, ...base };
  for (const d of [undefined, '', '2026-02-30', '2026-13-01', '10/11/2026', '2026-11-1', 20261110]) assert.deepEqual(codes(L({ ...ok, chargeDate: d })), ['DATE_INVALID'], String(d));
  assert.deepEqual(codes(L({ ...ok, chargeDate: '2026-11-01' })), ['DATE_BEFORE_CARD']);
  assert.deepEqual(codes(L({ ...ok, chargeDate: '2025-12-14' })), ['DATE_BEFORE_CARD']);
  assert.equal(L({ ...ok, chargeDate: '2026-11-02' }).status, 'computed');
  assert.equal(L({ ...ok, chargeDate: '2027-01-14' }).status, 'computed');
  assert.deepEqual(codes(L({ ...ok, chargeDate: '2027-01-15' })), ['DATE_AFTER_CARD_WINDOW']);
  // R2: the end is the researcher's peak-window choice and the text says so; it never claims the card ends then
  const after = L({ ...ok, chargeDate: '2027-01-15' }).reasons[0].text;
  assert.match(after, /^Peak window ended, next rate card not read\./); assert.match(after, /card itself states no end date/);
  assert.match(SUPP.validTo.what, /Chosen by the research owner/); assert.match(SUPP.validTo.what, /no end date/);
});
test('H8 Germany needs the programme; other networks are not read', () => {
  const de = { store: 'DE', sidesCm: [46, 5, 5], unitWeightKg: 0.2, ...base };
  assert.deepEqual(codes(L(de)), ['PROGRAM_UNKNOWN']);
  assert.deepEqual(codes(L({ ...de, program: 'both' })), ['PROGRAM_UNKNOWN']);
  assert.deepEqual(codes(L({ ...de, program: 'CEP', network: 'EFN' })), ['NETWORK_NOT_SUPPORTED']);
  assert.deepEqual(codes(L({ ...de, program: 'CEP', network: 'remote' })), ['NETWORK_NOT_SUPPORTED']);
});

// ---------- tier choice (E4, E5): box and UNIT weight, sorted sides, inclusive
const tierOf = (sides, w, store = 'FR') => L({ store, sidesCm: sides, unitWeightKg: w, ...base }).tier;
test('H9 tier boundaries are inclusive and use unit weight, with sides sorted first', () => {
  assert.equal(tierOf([46, 61, 46], 1.76), 'Small oversize');
  assert.equal(tierOf([61, 46, 46], 1.77), 'Standard oversize light');
  assert.equal(tierOf([62, 46, 46], 1.0), 'Standard oversize light');
  assert.equal(tierOf([46, 47, 61], 1.0), 'Standard oversize light', 'median 47 over 46');
  assert.equal(tierOf([60, 101, 60], 15), 'Standard oversize light');
  assert.equal(tierOf([101, 60, 60], 15.01), 'Standard oversize heavy');
  assert.equal(tierOf([101, 60, 60], 23), 'Standard oversize heavy');
  assert.equal(tierOf([101, 60, 60], 23.01), 'Heavy oversize');
  assert.equal(tierOf([102, 60, 60], 10), 'Standard oversize large');
  assert.equal(tierOf([120, 60, 60], 23), 'Standard oversize large');
  assert.equal(tierOf([121, 60, 60], 23), 'Bulky oversize'); // held on girth (H12) but the row is still reported
  assert.equal(tierOf([120, 61, 60], 10), 'Bulky oversize');
  assert.equal(tierOf([175, 60, 60], 23), 'Bulky oversize');
  assert.equal(tierOf([175, 60, 60], 23.01), 'Heavy oversize');
  assert.equal(tierOf([175, 60, 60], 31.5), 'Heavy oversize');
  assert.equal(tierOf([175, 60, 60], 31.51), 'Special oversize');
  assert.equal(tierOf([175.1, 20, 20], 1), 'Special oversize');
  assert.equal(tierOf([30, 20, 10], 13), 'Standard oversize light', 'fits a parcel box but over 11.9 kg');
});
test('H10 the tier is never chosen by dimensional weight', () => {
  // 61 x 46 x 46, 0.5 kg: dimensional weight 25.8 kg. Unit weight decides the tier (Small oversize), not the 25.8 kg.
  const r = L({ store: 'FR', sidesCm: [61, 46, 46], unitWeightKg: 0.5, ...base });
  assert.equal(r.tier, 'Small oversize');
  assert.deepEqual(r.shippingWeightKgReadings, ['25.8152', '25.82'], 'dimensional weight 129076 / 5000, exact and rounded to 0.01');
});
test('H11 a tier cut inside the stated measurement uncertainty is not decided', () => {
  const r = L({ store: 'FR', sidesCm: [101, 60, 60], unitWeightKg: 15, unitWeightUncertaintyKg: 0.05, ...base });
  assert.deepEqual(codes(r), ['TIER_AMBIGUOUS_WITHIN_UNCERTAINTY']); assert.equal(r.fee, null);
  assert.equal(L({ store: 'FR', sidesCm: [101, 60, 60], unitWeightKg: 15, unitWeightUncertaintyKg: 0, ...base }).tier, 'Standard oversize light', 'default is no tolerance (E4)');
  assert.equal(L({ store: 'FR', sidesCm: [101, 60, 60], unitWeightKg: 12, unitWeightUncertaintyKg: 0.05, ...base }).tier, 'Standard oversize light');
});
test('H12 girth over 360 (longest + 2 x (median + shortest)) holds a Bulky or Heavy item with both readings, inside or outside the derived 175x60x60 box', () => {
  // R's worked case: UK 150x60x60, 20 kg. Girth 150 + 240 = 390. Dimensional weight 108 kg.
  // Bulky: 10.20 + 0.24 x 108 = 36.12 per started kg, 10.20 + 0.24 x 107.24 = 35.9376 -> 35.94 pro rata. Special oversize by unit weight 20 kg: 16.22.
  const r = L({ store: 'UK', sidesCm: [150, 60, 60], unitWeightKg: 20, ...base });
  assert.equal(r.status, 'held_conflict'); assert.equal(r.fee, null);
  assert.equal(r.reasons[0].code, 'GIRTH_CONTRADICTION'); assert.equal(r.reasons[0].detail, 'girth 390 cm');
  assert.equal(r.tier, 'Bulky oversize'); assert.equal(r.alternativeTier, 'Special oversize'); assert.equal(r.shippingWeightKg, '108');
  const m = r.readings.map((x) => x.minor);
  for (const v of [3612, 3594, 1622]) assert.ok(m.includes(v), String(v));
  assert.equal(r.range.min.minor, 1622); assert.equal(r.range.max.minor, 3612);
  assert.ok(r.readings.some((x) => /Special oversize by unit weight/.test(x.label)) && r.readings.some((x) => /Bulky oversize by shipping weight/.test(x.label)));
  // at exactly 360 (Standard oversize large, 120x60x60) there is no contradiction; at 361 there is
  assert.notEqual(L({ store: 'FR', sidesCm: [120, 60, 60], unitWeightKg: 10, ...base }).reasons[0]?.code, 'GIRTH_CONTRADICTION');
  assert.equal(L({ store: 'FR', sidesCm: [121, 60, 60], unitWeightKg: 10, ...base }).reasons[0].code, 'GIRTH_CONTRADICTION');
  // Heavy oversize (23 to 31.5 kg) with girth over 360 is held too; Special by weight or longest side is not (those alternatives need no girth)
  assert.equal(L({ store: 'FR', sidesCm: [150, 60, 60], unitWeightKg: 25, ...base }).reasons[0].code, 'GIRTH_CONTRADICTION');
  assert.equal(L({ store: 'FR', sidesCm: [150, 60, 60], unitWeightKg: 35, ...base }).tier, 'Special oversize');
  assert.equal(L({ store: 'FR', sidesCm: [180, 60, 60], unitWeightKg: 10, ...base }).tier, 'Special oversize');
  // one reading missing means no half answer: CEP has no Special oversize cell
  const cep = L({ store: 'DE', program: 'CEP', sidesCm: [150, 60, 60], unitWeightKg: 20, ...base });
  assert.equal(cep.status, 'not_auditable'); assert.deepEqual(cep.reasons.map((x) => x.code), ['GIRTH_CONTRADICTION', 'CELL_NOT_ON_CARD']); assert.deepEqual(cep.readings, []);
});
// ---------- fees: base only (no rounding question)
test('H13 at or below 0.76 kg shipping weight the fee is the base fee, computed, for every store and column', () => {
  const sides = [46, 5, 5], w = 0.2; // Small oversize by box; dimensional weight 1150 / 5000 = 0.23 kg
  const exp = { UK: ['UK', 349, 'GBP'], FR: ['FR', 705, 'EUR'], IT: ['IT', 721, 'EUR'], ES: ['ES', 568, 'EUR'] };
  for (const [store, [, minor, cur]] of Object.entries(exp)) {
    const r = L({ store, sidesCm: sides, unitWeightKg: w, ...base });
    assert.equal(r.status, 'computed', store); assert.equal(r.fee.minor, minor, store); assert.equal(r.fee.currency, cur);
    assert.equal(r.tier, 'Small oversize'); assert.equal(r.shippingWeightKg, '0.23'); assert.deepEqual(r.reasons, []);
  }
  const cep = L({ store: 'DE', program: 'CEP', sidesCm: sides, unitWeightKg: w, ...base });
  assert.equal(cep.status, 'computed'); assert.equal(cep.fee.minor, 430);
});
test('H14 the UK Small oversize conflict only bites when the per-kg cell is used', () => {
  const inUse = L({ store: 'UK', sidesCm: [50, 10, 10], unitWeightKg: 0.5, chargeDate: '2026-11-10', category: 'not_selected' }); // 50x10x10 / 5000 = 1 kg, over 0.76
  assert.equal(inUse.status, 'held_conflict'); assert.ok(codes(inUse).includes('CARD_CONFLICT'));
  const unused = L({ store: 'UK', sidesCm: [46, 5, 5], unitWeightKg: 0.2, chargeDate: '2026-11-10', category: 'not_selected' });
  assert.equal(unused.status, 'computed'); assert.equal(unused.fee.minor, 349);
});

test('H15 a declared value exactly on a limit is computed inclusively and flagged, never refused and never given a tolerance (R5)', () => {
  const on = L({ store: 'FR', sidesCm: [101, 60, 60], unitWeightKg: 15, ...base });
  assert.equal(on.tier, 'Standard oversize light'); assert.notEqual(on.status, 'not_auditable');
  assert.equal(on.notes.length, 1); assert.match(on.notes[0], /unit weight 15 kg and longest side 101 cm/); assert.match(on.notes[0], /Amazon measures the packaged item/);
  const off = L({ store: 'FR', sidesCm: [100, 59, 59], unitWeightKg: 14.9, ...base });
  assert.deepEqual(off.notes, []);
  assert.match(L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 3.9, category: 'selected', chargeDate: '2026-11-10' }).notes[0], /unit weight 3\.9 kg/);
  assert.equal(L({ store: 'FR', sidesCm: [101, 60, 60], unitWeightKg: 15, unitWeightUncertaintyKg: 0, ...base }).tier, 'Standard oversize light');
});
test('H16 the selected-category tier rule is labelled as a reading in the output (R4)', () => {
  const r = L({ store: 'ES', sidesCm: [30, 20, 5], unitWeightKg: 0.3, category: 'selected', chargeDate: '2026-11-10' });
  assert.match(r.assumptions[0], /^Tier rule is a reading, not stated by the card/); assert.match(r.assumptions[0], /54,920/);
});

test('H17 the supplement describes girth from the published definition and does not call 175x60x60 the card\'s box (R6)', () => {
  const g = JSON.stringify(SUPP.girth);
  assert.match(SUPP.girth.definition, /longest side \+ 2 x \(median side \+ shortest side\)/);
  assert.doesNotMatch(g, /card's own Bulky box/); assert.match(g, /derived, not on the card/);
  assert.equal(SUPP.girth.note, undefined);
  assert.deepEqual(Object.keys(SUPP).filter((k) => /rate|fee/i.test(k)), []);
});

test('H18 a girth hold with a stated weight uncertainty still shows both readings when the tier does not change', () => {
  const r = L({ store: 'UK', sidesCm: [150, 60, 60], unitWeightKg: 20, unitWeightUncertaintyKg: 0.05, ...base });
  assert.equal(r.status, 'held_conflict'); assert.equal(r.reasons[0].code, 'GIRTH_CONTRADICTION');
  assert.equal(r.range.min.minor, 1622); assert.equal(r.range.max.minor, 3612);
});
