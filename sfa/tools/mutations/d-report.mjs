// Mutation manifest. Each entry: id (global order, stable), m = [name, file, anchor text (must occur exactly once), replacement].
// Owner edits anchors here when moving code; the runner fails on an anchor that is not found exactly once.
// Workstream D: the exports. The v2 anchors live in src/report/*, not in the legacy src/export.js facade.
export default [
  { id: 22, m: ['S8 csv total rows off', 'src/report/findings-csv.js', 'for (const [cur, b] of Object.entries(resolved.byCurrency)) {', 'for (const [cur, b] of []) {'] },
  { id: 23, m: ['S8 markdown total off', 'src/report/report-md.js', 'for (const cur of currencies) {', 'for (const cur of []) {'] },
  { id: 24, m: ['CSV formula neutralisation off', 'src/report/text.js', 's = "\'" + s;', 's = s;'] },
  { id: 38, m: ['an estimate is written into the claimable total column', 'src/report/findings-csv.js', "['estimate', 'total_estimate']", "['estimate', 'total_claimable']"] },
  { id: 39, m: ['a cited row that cannot be shown is no longer fatal', 'src/report/integrity.js', "if (!line.ok) issues.push(issue('fatal', 'REF_NOT_FOUND'", "if (false) issues.push(issue('fatal', 'REF_NOT_FOUND'"] },
  { id: 40, m: ['a money mismatch on a claimable finding is no longer fatal', 'src/report/integrity.js', "if (rep.status === 'mismatch' && (state === 'claimable' || state === 'needs_review'))", 'if (false)'] },
  { id: 41, m: ['the markdown export reads the clock', 'src/report/report-md.js', 'if (opts.generatedAt) L.push(`Generated at: ${opts.generatedAt}`);', 'L.push(`Generated at: ${new Date().toISOString()}`);'] },
];
