// Mutation manifest. Each entry: id (global order, stable), m = [name, file, anchor text (must occur exactly once), replacement].
// Owner edits anchors here when moving code; the runner fails on an anchor that is not found exactly once.
export default [
  { id: 8, m: ['P3 absurd years accepted', 'src/parse.js', 'if (y < 2000 || y > 2100) return', 'if (false) return'] },
  { id: 13, m: ['S9 cut-off last line guard off', 'src/parse.js', 'if (end > 1 && lastCells.length < header.length - 1', 'if (false && end > 1 && lastCells.length < header.length - 1'] },
  { id: 14, m: ['S1 reconciliation never reports a mismatch', 'src/parse.js', "else reconcile.push({ settlementId: id, status: 'mismatch', expected", "else reconcile.push({ settlementId: id, status: 'ok', expected"] },
  { id: 15, m: ['S1 reconciliation tolerance huge', 'src/parse.js', 'Math.abs(b.raw - exp) <= 1)', 'Math.abs(b.raw - exp) <= 1e9)'] },
  { id: 16, m: ['S5 duplicate collapse off', 'src/parse.js', 'for (const ix of b.dupIdx) drop.add(ix);', ''] },
  { id: 36, m: ['R3 wrong-encoding refusal off', 'src/parse.js', "text.slice(0, 4000).includes('\\u0000')", 'false'] },
];
