// W3 mutations (owner: W3 source verification). Each caught only by test/w3-source/*.
export default [
  { id: 734, m: ['W3 D9 prices every row with one pack (period ignored)', 'src/engine/rules/d9-tier-crossing.js', 'const sel = packFor({ day: x.day, marketplace: c.store });', 'const sel = packFor({ day: cand[0].day, marketplace: c.store });'] },
  { id: 735, m: ['W3 D9 does not hold a row whose pack is missing', 'src/engine/rules/d9-tier-crossing.js', 'if (!sel.ok || (sel.pack.currency', 'if (!sel.ok && false || (sel.pack.currency'] },
  { id: 736, m: ['W3 packFor always uses the first pack', 'src/engine/derive/pack.js', 'const packFor = (row) => selectPack(eligible.map((p) => ({ ...p, feeType: \'fulfilment\' })), row);', 'const packFor = (row) => selectPack(eligible.slice(0, 1).map((p) => ({ ...p, feeType: \'fulfilment\' })), row);'] },
  { id: 738, m: ['W3 D9 reads a storage pack as a fulfilment table', 'src/engine/derive/pack.js', 'typeof p === \'object\' && isFulfilmentPack(p) && fresh(p));', 'typeof p === \'object\' && fresh(p));'] },
  { id: 739, m: ['W3 two fulfilment tables of different types are not a clash', 'src/engine/derive/pack.js', '({ ...p, feeType: \'fulfilment\' })), row);', '({ ...p })), row);'] },
  { id: 740, m: ['W3 undated per-unit lines are left out of D9 silently', 'src/engine/rules/d9-tier-crossing.js', 'if (undated) unchecked.push', 'if (false) unchecked.push'] },
  { id: 741, m: ['W3 clash is reported as no pack covering', 'src/engine/derive/pack.js', 'else if (clash) packV', 'else if (false) packV'] },
  { id: 742, m: ['W3 an expired expiresOn-only pack still prices early rows', 'src/engine/derive/pack.js', 'p.validFrom != null || p.validTo != null || validatePack(p, asOf0, mkts).ok', 'true'] },
  { id: 743, m: ['W3 fulfilment type needs exact spelling', 'src/engine/derive/pack.js', "t === '' || t.includes('fulfil')", "t === '' || t === 'fulfilment' || t.startsWith('fba fulfilment')"] },
  { id: 744, m: ['W3 unmatched fulfilment-like table is dropped without a note', 'src/engine/derive/pack.js', 'if (has) for (const q of packs)', 'if (false) for (const q of packs)'] },
  { id: 745, m: ['W3 other-marketplace per-unit lines left out silently', 'src/engine/rules/d9-tier-crossing.js', 'if (other) unchecked.push', 'if (false) unchecked.push'] },
];
