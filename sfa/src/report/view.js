// The report as the exports present it.
//  1. Order. The engine sorts findings by money, across currencies, so a 300 JPY finding can sit above
//     3.00 EUR and 1.98 GBP. Unlike units are never one ordered list: findings are grouped by
//     currency (alphabetical, no currency last) and keep the engine's order inside each group. The
//     number a finding carries names its files (evidence-<n>.csv); `rank_in_currency` is the position
//     that means something.
//  2. Marketplace. Each finding carries the marketplace its rows came from, so the claim checklist is
//     chosen for that marketplace and never borrowed from another.
// Both are idempotent, and neither changes a number, a claim state.
import { marketplaceOf } from './marketplace.js';
import { storeNameOf } from '../engine/market.js';
import { hasRouteFiles } from './claim-checklist.js';
import { reasonCodesOf, claimStateOf } from './state.js';
import { claimChecklist, windowSettled } from './claim-checklist.js';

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

/**
 * The filing axis (state.js) is set here, once, from what this report knows. Nothing the engine sent under the old submit names
 * or under these names is kept, so there is one spelling and one source.
 */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The window the seller entered has passed, by the engine's own verdict or by the date this report is generated (never the clock). */
function windowPassed(f, generatedAt) {
  const d = f?.deadline;
  if (!d) return false;
  if (d.windowPassed === true) return true;
  const gen = String(generatedAt ?? '').slice(0, 10);
  return ISO_DAY.test(String(d.date ?? '')) && ISO_DAY.test(gen) && d.date < gen;
}
// The words for each routeStatus. They are fixed here, say only what the pages we hold state, and never promise payment.
export const ROUTE_LABELS = Object.freeze({
  loaded: 'Route stated in the Amazon pages we hold',
  not_found: 'No route found in the Amazon pages we hold',
  unstated: 'Route not checked for this store',
  held: 'No route is shown while this is in needs review',
});
export function withFilingAxis(f, ctx = {}) {
  const { submitState: _s, submitBlockers: _b, filingState: _fs, filingBlockers: _fb, routeStatus: _rs, routeLabel: _rl, ...rest0 } = f;
  // routeStatus is set here with the filing axis and nowhere else: loaded (a route is stated), not_found (we looked, found none),
  // unstated (we do not say: an unverified store, an unknown marketplace, or a finding with no money figure). The page prints this field.
  const cl = claimChecklist(rest0, {});
  // The engine's numeric daysLeft decides past-window inside the engine and is never carried into an export: no day count reaches a bundle.
  const { daysLeft: _dl, ...deadlineRest } = rest0.deadline && typeof rest0.deadline === 'object' ? rest0.deadline : {};
  // One value feeds filingState, report.md and the deadline object: past by the engine's verdict or by the report date, written back so report.json cannot disagree with itself.
  const passed = windowPassed(rest0, ctx.generatedAt);
  const rest = { ...rest0, ...(rest0.deadline && typeof rest0.deadline === 'object' ? { deadline: passed ? { ...deadlineRest, windowPassed: true } : deadlineRest } : {}), ...(Array.isArray(rest0.claimHold) && rest0.claimHold.some((h) => h?.code !== 'HELD_NO_ROUTE') ? { routeStatus: 'held', routeLabel: ROUTE_LABELS.held } : { routeStatus: cl.routeStatus, routeLabel: ROUTE_LABELS[cl.routeStatus] ?? ROUTE_LABELS.unstated }) };
  if (claimStateOf(rest) !== 'claimable') return { ...rest, filingState: 'not_claimable', filingBlockers: [] };
  if (windowPassed(rest, ctx.generatedAt)) return { ...rest, filingState: 'past_window', filingBlockers: reasonCodesOf(rest).filter((r) => String(r.code).startsWith('HELD_')).map((r) => ({ code: r.code, text: r.text ?? '' })) };
  const held = reasonCodesOf(rest).filter((r) => String(r.code).startsWith('HELD_'));
  // Fail closed: a window date with no readable report date cannot be judged past or open, so the money is held, never ready.
  if (rest.deadline?.date && !ISO_DAY.test(String(ctx.generatedAt ?? '').slice(0, 10))) return { ...rest, filingState: 'held', filingBlockers: [...held.map((r) => ({ code: r.code, text: r.text ?? '' })), { code: 'HELD_REPORT_DATE_UNREADABLE', text: 'The date this report was built is missing, so we cannot tell whether the window you entered has passed.' }] };
  if (held.length) return { ...rest, filingState: 'held', filingBlockers: held.map((r) => ({ code: r.code, text: r.text ?? '' })) };
  if (!cl.loaded || !hasRouteFiles(rest)) return { ...rest, filingState: 'no_route_stated', filingBlockers: [] };
  // The route is stated but the store's deadline is not: the ready figure carries that in the same sentence.
  return { ...rest, filingState: 'ready', filingBlockers: [], deadlineUnconfirmed: !windowSettled(cl) };
}

export function exportView(report, book, ctx = {}) {
  if (!report || !Array.isArray(report.findings)) return report;
  const findings = orderByCurrency(report.findings)
    .map((f) => (f.marketplace || !book ? f : { ...f, marketplace: storeNameOf(marketplaceOf(f, book)) ?? undefined }))
    .map((f) => withFilingAxis(f, ctx));
  return { ...report, findings };
}
