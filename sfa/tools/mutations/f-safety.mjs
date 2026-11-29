// Mutation manifest. Each entry: id (global order, stable), m = [name, file, anchor text (must occur exactly once), replacement].
// Owner edits anchors here when moving code; the runner fails on an anchor that is not found exactly once.
export default [
  { id: 0, m: ['P2-3 quantifier cap raised to 8', 'src/rulepack.js', ').length > 2) return null;', ').length > 8) return null;'] },
  { id: 2, m: ['P2-2 pack without marketplacePattern accepted', 'src/rulepack.js', "if (!String(pack.marketplacePattern ?? '').trim()) return", "if (false) return"] },
  { id: 3, m: ['P2-2 unknown marketplace accepted', 'src/rulepack.js', 'if (!named.length) return', 'if (false) return'] },
  { id: 4, m: ['P2-3 nested-quantifier pattern accepted', 'src/rulepack.js', "if (/\\)\\s*(?:[*+]|\\{)/.test(s)) return null;", ''] },
  { id: 9, m: ['P3 tier order not validated', 'src/rulepack.js', 'for (let i = 1; i < tiers.length; i++) for (let j = 0; j < i; j++)', 'for (let i = 1; i < 1; i++) for (let j = 0; j < i; j++)'] },
  { id: 29, m: ['R3 rule pack expiry check off', 'src/rulepack.js', 'if (asOf > pack.expiresOn)', 'if (false)'] },
  { id: 30, m: ['R3 rule pack source requirement off', 'src/rulepack.js', "if (!String(pack.source ?? '').trim())", 'if (false)'] },
  { id: 31, m: ['R3 rule pack marketplace check off', 'src/rulepack.js', 'if (!named.some((m) => re.test(m)))', 'if (false)'] },
  { id: 32, m: ['R3 tier boundary float tolerance off', 'src/rulepack.js', 'const e = 1e-6;', 'const e = 0;'] },
];
