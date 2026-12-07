// What the progress card says. Pure. Never a percentage: stage events have no reliable denominator, and a bar that jumps or sticks is worse than a label.
const isN = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const fmt = (n) => Number(n).toLocaleString('en-US');
/** detail: { stage, rule?, rulesDone?, rulesTotal?, rows?, rowsTotal? }. Any field can be missing. */
export function progressText(detail, fallback = '') {
  const d = detail ?? {}; const parts = [];
  if (isN(d.rulesDone) && isN(d.rulesTotal) && d.rulesTotal > 0 && d.rulesDone <= d.rulesTotal) parts.push(`rule ${fmt(d.rulesDone)} of ${fmt(d.rulesTotal)}${typeof d.rule === 'string' && /^D\d$/.test(d.rule) ? ` (${d.rule})` : ''}`);
  if (isN(d.rows) && isN(d.rowsTotal) && d.rowsTotal > 0 && d.rows <= d.rowsTotal) parts.push(`${fmt(d.rows)} of ${fmt(d.rowsTotal)} rows`);
  return parts.length ? parts.join(', ') : fallback;
}
