// Claim-by clock per finding. The window (a number of days) is NEVER known here: the caller supplies one per market, with its source.
// A window is shown as a date only when it is official-read, has an https source, a review date and a sane day count. Anything else shows "window not verified" and no date.
// Pure: the caller supplies asOf (YYYY-MM-DD). Nothing here reads a clock, a file or the network, and nothing here writes a finding.
import { findingKey } from './findings.js';

const MAX_DAYS = 3650;
export const isHttps = (u) => { try { return typeof u === 'string' && new URL(u).protocol === 'https:'; } catch { return false; } };
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** YYYY-MM-DD -> days since epoch, or null when it is not a real calendar day. */
export function dayNumber(s) {
  const m = typeof s === 'string' ? DAY.exec(s) : null; if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]); const d = new Date(t);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return Math.round(t / 86400000);
}
export const dayText = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

/** { ok, why }. `sources` (optional) is the repo's eu-market-sources document: the window's sourceId must be a claim there, official-read, listing the market. */
export function windowStatus(w, market, sources) {
  const no = (why) => ({ ok: false, why });
  if (!w || typeof w !== 'object' || Array.isArray(w)) return no('no_window');
  if (w.market !== market) return no('other_market');
  if (w.status !== 'official-read') return no('source_not_official_read');
  if (!Number.isInteger(w.days) || w.days < 1 || w.days > MAX_DAYS) return no('bad_day_count');
  if (!isHttps(w.source)) return no('no_source');
  if (dayNumber(w.reviewedOn) === null) return no('no_review_date');
  if (sources) {
    const c = (sources.claims ?? []).find((x) => x.id === w.sourceId);
    if (!c) return no('source_id_unknown'); if (c.status !== 'official-read') return no('source_not_official_read'); if (!(c.markets ?? []).includes(market)) return no('source_other_market');
  }
  return { ok: true };
}
const NOT_VERIFIED = 'Claim-by window not verified for this market. No date is shown.';
/** -> { status: 'not_verified'|'no_anchor'|'open'|'past', text, why?, deadlineDay?, daysLeft?, windowDays?, source? } */
export function claimClock({ market, window: w, anchorDay, asOf, sources } = {}) {
  const ws = windowStatus(w, market, sources);
  if (!ws.ok) return { status: 'not_verified', why: ws.why, text: NOT_VERIFIED };
  const a = dayNumber(anchorDay); const now = dayNumber(asOf);
  if (now === null) throw new TypeError('claim clock: asOf must be a calendar day YYYY-MM-DD supplied by the caller');
  if (a === null) return { status: 'no_anchor', text: 'Claim-by window is verified, but the start date unknown for this item. No date is shown.', windowDays: w.days, source: w.source };
  const dl = a + w.days; const left = dl - now; const deadlineDay = dayText(dl);
  const text = left < 0 ? `Claim-by date ${deadlineDay} has passed (${-left} ${-left === 1 ? 'day' : 'days'} ago).` : left === 0 ? `Claim-by date ${deadlineDay}: last day.` : `Claim-by date ${deadlineDay}: ${left} ${left === 1 ? 'day' : 'days'} to go.`;
  return { status: left < 0 ? 'past' : 'open', deadlineDay, daysLeft: left, windowDays: w.days, source: w.source, text };
}
/** Map findingKey -> clock for every finding in the run. anchors: { [findingKey]: 'YYYY-MM-DD' } supplied by the caller (the date the window counts from). */
export function clocksFor({ run, market, window: w, anchors = {}, asOf, sources }) {
  const m = new Map();
  for (const f of run.report?.findings ?? []) { const k = findingKey(f); m.set(k, claimClock({ market, window: w, anchorDay: anchors[k], asOf, sources })); }
  return m;
}
