// The report as the exports present it.
//  1. Order. The engine sorts findings by money, across currencies, so a 300 JPY finding can sit above
//     3.00 EUR and 1.98 GBP. Unlike units are never one ordered list: findings are grouped by
//     currency (alphabetical, no currency last) and keep the engine's order inside each group. The
//     number a finding carries names its files (evidence-<n>.csv); `rank_in_currency` is the position
//     that means something.
//  2. Marketplace. Each finding carries the marketplace its rows came from, so the claim checklist is
//     chosen for that marketplace and never borrowed from another.
// Both are idempotent, and neither changes a number, a claim state or a submit state.
import { marketplaceOf } from './marketplace.js';

const cur = (f) => String(f?.currency ?? '').toUpperCase();

export function orderByCurrency(findings) {
  const list = Array.isArray(findings) ? findings : [];
  const groups = [...new Set(list.map(cur))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a < b ? -1 : a > b ? 1 : 0));
  return groups.flatMap((g) => list.filter((f) => cur(f) === g));
}

/** `rank_in_currency` for each finding of an ordered list. */
export function rankInCurrency(ordered) {
  const seen = new Map();
  return ordered.map((f) => { const k = cur(f); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return n; });
}

export function exportView(report, book) {
  if (!report || !Array.isArray(report.findings)) return report;
  const findings = orderByCurrency(report.findings).map((f) => (f.marketplace || !book ? f : { ...f, marketplace: marketplaceOf(f, book) ?? undefined }));
  return { ...report, findings };
}
