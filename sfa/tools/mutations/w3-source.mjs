// W3 mutations (owner: W3 source verification). Each caught only by test/w3-source/*.
export default [
  { id: 734, m: ['W3 D9 prices every row with one pack (period ignored)', 'src/engine/rules/d9-tier-crossing.js', 'const sel = packFor({ day: x.day, marketplace: c.store });', 'const sel = packFor({ day: cand[0].day, marketplace: c.store });'] },
  { id: 735, m: ['W3 D9 does not hold a row whose pack is missing', 'src/engine/rules/d9-tier-crossing.js', 'if (!sel.ok || (sel.pack.currency', 'if (!sel.ok && false || (sel.pack.currency'] },
  { id: 736, m: ['W3 packFor always uses the first pack', 'src/engine/derive/pack.js', 'const packFor = (row) => selectPack(packs, row);', 'const packFor = (row) => selectPack(packs.slice(0, 1), row);'] },
];
