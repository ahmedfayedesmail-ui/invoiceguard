// Mutation manifest. Each entry: id (global order, stable), m = [name, file, anchor text (must occur exactly once), replacement].
// Owner edits anchors here when moving code; the runner fails on an anchor that is not found exactly once.
export default [
  { id: 22, m: ['S8 csv total rows off', 'src/export.js', 'for (const [cur, v] of Object.entries(report.totalsByCurrency ?? {})) lines.push(', 'for (const [cur, v] of []) lines.push('] },
  { id: 23, m: ['S8 markdown total off', 'src/export.js', 'if (report.ok) { const t = Object.entries', 'if (false) { const t = Object.entries'] },
  { id: 24, m: ['CSV formula neutralisation off', 'src/export.js', 'if (/^[=+\\-@]/.test(s) || /^[\\s]*[=+\\-@]/.test(s))', 'if (false)'] },
];
