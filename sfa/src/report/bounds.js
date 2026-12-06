// Output size is bounded by a fixed budget, never by the input. A file with one row per SKU holds a rule for each SKU; the report prints the
// first part of that list and says, with the exact count, how many it left out. Nothing is dropped silently: counts and totals always cover
// everything, and only the per-entry detail is cut.
import { dataText } from './text.js';

/** report.md and the blind-spot list print this many held SKUs per rule, then "and N more, counted in report.json". */
export const MD_HELD_PER_RULE = 100;
/** report.json keeps this many full unchecked entries per rule; the counts for every entry are in uncheckedSummary. */
export const JSON_UNCHECKED_PER_RULE = 500;
/**
 * Findings that get their own detail: an evidence file, case text and checklist file, a full report.md section and a full report.json entry.
 * A finding past this rank is still in findings.csv, next-steps.csv, the totals and a compact report.json entry, with its exact figure and
 * state. One finding costs tens of KB across those files (its cited rows are quoted once per format), so the detail is what is bounded.
 */
export const DETAIL_FINDING_CAP = 250;
export const detailCapOf = (v) => (Number.isInteger(v) && v >= 0 ? v : DETAIL_FINDING_CAP);

/** Different reasons listed per rule in the summary; the rest are counted together. */
export const REASONS_PER_RULE = 20;

const ruleOf = (u) => (typeof u?.rule === 'string' && u.rule ? u.rule : '?');

/**
 * Group the engine's unchecked list by rule, in first-seen order. `index` is the entry's position in the engine's own list, so a positional
 * reference ("SKU 12") means the same thing wherever it prints.
 */
export function groupUnchecked(report) {
  const groups = new Map();
  (Array.isArray(report?.unchecked) ? report.unchecked : []).forEach((u, index) => {
    const rule = ruleOf(u); if (!groups.has(rule)) groups.set(rule, []);
    groups.get(rule).push({ u, index });
  });
  return groups;
}

/** Exact counts per rule and reason for the whole list, whatever is kept. */
export function uncheckedSummary(report, keepPerRule = JSON_UNCHECKED_PER_RULE) {
  const groups = groupUnchecked(report); const byRule = []; let total = 0, shown = 0;
  for (const [rule, items] of groups) {
    const counts = new Map();
    for (const { u } of items) { const k = dataText(u?.reason ?? 'No reason was given.', 300); counts.set(k, (counts.get(k) ?? 0) + 1); }
    const ordered = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const top = ordered.slice(0, REASONS_PER_RULE);
    const other = ordered.slice(REASONS_PER_RULE).reduce((a, x) => a + x[1], 0);
    const kept = Math.min(items.length, keepPerRule);
    byRule.push({ rule, total: items.length, shown: kept, reasons: top.map(([reason, count]) => ({ reason, count })), reasonsOther: other });
    total += items.length; shown += kept;
  }
  return { total, shown, byRule };
}

/** The first `keepPerRule` entries of each rule, in the engine's order, so report.json holds a bounded list. */
export function keptUnchecked(report, keepPerRule = JSON_UNCHECKED_PER_RULE) {
  const keep = new Set();
  for (const items of groupUnchecked(report).values()) for (const { index } of items.slice(0, keepPerRule)) keep.add(index);
  return (Array.isArray(report?.unchecked) ? report.unchecked : []).filter((_, i) => keep.has(i));
}

/** The whole bundle (every file before zipping) may not pass this many bytes. */
export const BUNDLE_BUDGET_BYTES = 100_000_000;

/** Thrown instead of building a bundle past the budget. It never cuts a file silently: either every file is written or none is. */
export class ExportBudgetError extends Error {
  constructor({ budget, bytes, files, findings }) {
    super(`The evidence bundle was not built: it would be larger than ${Math.round(budget / 1e6)} MB (${files} files and ${bytes} bytes so far, for ${findings} findings). Nothing was cut and nothing was left out silently: no bundle was made. The findings and totals on screen are complete. Run the audit on a shorter period or one marketplace at a time.`);
    this.name = 'ExportBudgetError';
    this.budget = budget; this.bytes = bytes; this.files = files; this.findings = findings;
  }
}
