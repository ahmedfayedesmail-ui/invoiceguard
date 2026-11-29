// derive/calendar: the fee-change calendar (docs/research/data/fee-change-events.json via src/data/fee-calendar-data.js).
// A step in a fulfilment fee line is labelled a published change only when ALL of these hold:
//   the event says explainsStep true and does not say amountsAvailable false; its date, marketplace and fee type match;
//   its scope can be established from a settlement file (which carries no size tier, no category, no delivery type);
//   and the size of the step equals the size the event publishes (ratePct).
// An event that cannot clear all of that is never used to excuse a step. If it still falls inside the step's window the finding says a
// scheduled change falls in this window, that the file cannot show whether it applies, and it is held (never a claim).
// Pure: no clock, no I/O. Event wording is never parsed; only structured fields are read.
import { FEE_CALENDAR } from '../../data/fee-calendar-data.js';
import { marketCode } from './windows.js';
import { median, r2, plainToken } from '../shared.js';

/** Days after an event date in which a step can still be that event's first posted line (posting lags the shipment). */
export const CALENDAR_LAG_DAYS = 7;
/** Allowed gap, in percentage points, between a step and the percentage an event publishes. */
export const CALENDAR_PCT_TOL_PTS = 0.3;

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** Only these descriptions are known fulfilment lines (docs/research/data/settlement-value-sets.json). Anything else: no calendar verdict. */
const FULFILMENT_LINES = new Set(['fbaperunitfulfillmentfee', 'fbaperorderfulfillmentfee']);
export const isFulfilmentLine = (desc) => FULFILMENT_LINES.has(norm(desc));
const FULFILMENT_EVENT_TYPES = new Set(['fba_fulfilment', 'fba_fulfilment_parcel', 'fba_fulfilment_peak', 'fuel_logistics_surcharge', 'unspecified_non_parcel']);
const structuredSizeScoped = (ev) => { const t = ev.scopeStructured?.sizeTiers; return t != null && t !== 'all' && t !== 'not_applicable'; };
const SIZE_SCOPED = (ev) => structuredSizeScoped(ev) || (ev.feeTypes ?? []).some((t) => /parcel|peak/.test(t)) || (ev.appliesToSizes?.length ?? 0) > 0 || (ev.excludes?.length ?? 0) > 0 || (ev.exclusions?.length ?? 0) > 0;
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);

/** The percentage the whole line moves when this event applies, from structured fields only. null if the event publishes none. */
export function publishedStepPct(ev) {
  const rate = ev.published?.ratePct ?? ev.ratePct; if (typeof rate !== 'number') return null;
  const pv = ev.published?.previousRatePct ?? ev.previousRatePct; const prev = typeof pv === 'number' ? pv : 0;
  return ((1 + rate / 100) / (1 + prev / 100) - 1) * 100;
}

/**
 * eventsFor({ markets, day, pct, desc }) -> { explained: [ev], held: [{ev, why}], noted: [] }
 * markets: marketplace codes of the cited rows (empty or with unknowns: pass unknownMarket true).
 */
/** One code per cause. The seller-facing sentence is generated from the code and its numbers here and nowhere else, so two causes can never reach one string. */
export const CALENDAR_CODES = {
  CAL_NOT_CLASSIFIED: { state: 'held', text: () => 'Amazon published a change on this date, but whether it applies to a plain fulfilment fee line is not recorded, so it is not used to explain this step. Held, not counted in totals, until that is known.' },
  CAL_MARKET_UNKNOWN: { state: 'held', text: () => 'The cited rows come from marketplaces this change does not cover, or a marketplace could not be read, so it is not used to explain this step. Held, not counted in totals, until the marketplace is known.' },
  CAL_NO_RATE_PUBLISHED: { state: 'held', text: () => 'Amazon published no rate or per-item amount for this change (or it was not read), so the step cannot be compared with anything. Held, not counted in totals, until the amounts are known.' },
  CAL_SCOPE_SIZE_UNKNOWN: { state: 'held', text: (x) => `This change applies only to some size tiers or delivery types${x.excludes?.length ? ' (not to ' + x.excludes.join('; ') + ')' : ''}${x.rangePct ? `, and some of them step by ${x.rangePct[0]}% to ${x.rangePct[1]}%, which includes this step of ${x.observedPct}%` : ''}. A settlement file carries no size tier or delivery type, so the file cannot show whether it applies to this item. Held, not counted in totals, until the size tier and delivery type are known.` },
  CAL_RATE_MISMATCH: { state: 'needs_review', text: (x) => `The published change is about ${x.publishedPct}%, but the step here is ${x.observedPct == null ? 'of unknown size' : x.observedPct + '%'}, so the published change does not account for it. That is not proof of an overcharge, because our rate packs are narrower than Amazon's full schedule. Shown for review, not counted in your totals.` },
  CAL_TIER_STEP_NOT_PUBLISHED: { state: 'needs_review', text: (x) => `No size tier is published to step by ${x.observedPct}% on this change (published steps run from ${x.rangePct[0]}% to ${x.rangePct[1]}% by tier and weight band, from the rate packs we hold), so the published change does not account for it. That is not proof of an overcharge, because our rate packs are narrower than Amazon's full schedule. Shown for review, not counted in your totals.` },
};
const cause = (code, x = {}) => ({ code, why: CALENDAR_CODES[code].text(x) });

export function eventsFor({ markets, unknownMarket = false, day, pct, desc, events = FEE_CALENDAR.events }) {
  const out = { explained: [], held: [], mismatched: [], line: isFulfilmentLine(desc) };
  if (!out.line || !day) return out;
  for (const ev of events) {
    // 1. Scope first: is this event about this kind of fee, in this marketplace, on this date? If not it is irrelevant: no hold, no note.
    if (!(ev.feeTypes ?? []).some((t) => FULFILMENT_EVENT_TYPES.has(t))) continue; // referral, storage, claim-window events are not about this line
    if (ev.kind === 'claim_window_not_fee' || ev.kind === 'peak_ends') continue;
    if (ev.direction === 'decrease' || ev.direction === 'tighter') continue; // an upward step is not a decrease
    if (ev.explainsPlainFbaStep === false) continue; // MCF, Buy with Prime, referral, storage, claim-window and unread events: not about a plain fulfilment line
    const lag = dayDiff(day, ev.date);
    if (lag < 0 || lag > CALENDAR_LAG_DAYS) continue;
    const evM = new Set(ev.marketplaces ?? []);
    const inAll = markets.length > 0 && !unknownMarket && markets.every((m) => evM.has(m));
    const inSome = markets.some((m) => evM.has(m)) || (unknownMarket && !markets.length);
    if (!inAll && !inSome) continue; // event is about other marketplaces: it does not touch this step at all
    const base = { id: ev.id, date: ev.date, what: ev.what, sources: ev.sources, lagDays: lag };
    const hold = (code, x) => out.held.push({ ...base, ...cause(code, x) });
    const report = (code, x) => out.mismatched.push({ ...base, ...cause(code, x), ...x });
    if (ev.explainsPlainFbaStep !== true || ev.explainsStep !== true) { hold('CAL_NOT_CLASSIFIED'); continue; }
    if (!inAll) { hold('CAL_MARKET_UNKNOWN'); continue; }
    const sizeScoped = SIZE_SCOPED(ev); const sizeX = { excludes: ev.excludes ?? ev.scopeStructured?.excludes };
    // 2. Direction: only an increase can account for an upward step. A mixed or restructure event with no rate can only hold, and only where the event says so.
    if (ev.direction !== 'increase') { if (ev.mayHoldWithoutRate === true) hold('CAL_NO_RATE_PUBLISHED'); continue; }
    if ((ev.published?.amountsAvailable ?? ev.amountsAvailable) === false) { hold('CAL_NO_RATE_PUBLISHED'); continue; }
    // 3. Amount: compare the step with what the event publishes. A mismatch is a finding, never a hold.
    const exp = publishedStepPct(ev);
    if (exp != null) {
      const match = typeof pct === 'number' && Math.abs(pct - exp) <= CALENDAR_PCT_TOL_PTS;
      if (!match) { report('CAL_RATE_MISMATCH', { publishedPct: r2(exp), observedPct: typeof pct === 'number' ? r2(pct) : null }); continue; }
      if (sizeScoped) { hold('CAL_SCOPE_SIZE_UNKNOWN', { ...sizeX, observedPct: r2(pct) }); continue; }
      out.explained.push({ ...base, expectedPct: r2(exp), observedPct: r2(pct) }); continue;
    }
    // 4. No single rate. Amounts held in rate packs give a range of per-tier steps: a step outside it is not any tier's step, inside it the tier is unknown.
    const range = ev.derivedStepRange?.byMarketplace;
    if (range && typeof pct === 'number' && markets.every((m) => range[m])) {
      const lo = Math.min(...markets.map((m) => range[m].minPct)), hi = Math.max(...markets.map((m) => range[m].maxPct));
      if (pct < lo - CALENDAR_PCT_TOL_PTS || pct > hi + CALENDAR_PCT_TOL_PTS) { report('CAL_TIER_STEP_NOT_PUBLISHED', { observedPct: r2(pct), rangePct: [lo, hi] }); continue; }
      hold('CAL_SCOPE_SIZE_UNKNOWN', { ...sizeX, observedPct: r2(pct), rangePct: [lo, hi] }); continue;
    }
    hold(sizeScoped ? 'CAL_SCOPE_SIZE_UNKNOWN' : 'CAL_NO_RATE_PUBLISHED', { ...sizeX, observedPct: typeof pct === 'number' ? r2(pct) : null });
  }
  return out;
}

function finMarkets(f, rowAt) {
  const set = new Set(); let unknown = false;
  for (const r of f.refs ?? []) { const row = rowAt.get(r.file + ':' + r.line); const m = row ? marketCode(row.marketplace) : null; if (m) set.add(m); else unknown = true; }
  if (!(f.refs ?? []).length) unknown = true;
  return { markets: [...set].sort(), unknown };
}

/** Engine stage after D1 and D2: removes steps a published change explains (to c.explained), holds the ones it cannot settle. */
export function applyFeeCalendar(c) {
  const { findings, explained, all } = c; const rowAt = new Map(); for (const r of all ?? []) rowAt.set(r.file + ':' + r.line, r);
  const globalPct = c.globalMembers?.size ? median([...c.globalMembers].map((s) => s.pct)) : null;
  for (let i = findings.length - 1; i >= 0; i--) {
    const f = findings[i]; if (f.rule !== 'D1' && f.rule !== 'D2') continue;
    const { markets, unknown } = finMarkets(f, rowAt);
    const pct = f.rule === 'D1' && f.baselinePerUnit ? (f.newPerUnit - f.baselinePerUnit) / f.baselinePerUnit * 100 : f.rule === 'D2' ? globalPct : null;
    const desc = f.rule === 'D1' ? f.feeLine : [...(c.globalMembers ?? [])][0]?.desc;
    const v = eventsFor({ markets, unknownMarket: unknown, day: f.firstDay, pct, desc });
    if (v.explained.length) {
      const ev = v.explained[0];
      explained.push({ rule: f.rule, sku: f.sku, firstDay: f.firstDay, calendarEventId: ev.id, text: `${f.sku == null ? 'Most of your items' : plainToken(f.sku, 'One SKU in your file')}: the fee line stepped on ${plainToken(f.firstDay, 'a day in your file')} by ${ev.observedPct}%. That matches the change Amazon published for ${ev.date} (${ev.what}; expected about ${ev.expectedPct}%; source ${ev.sources[0]}). Treated as a published change, not an error. It is Amazon's own announcement, so confirm it in Seller Central.`, calendar: { verdict: 'explained_by_published_change', event: ev } });
      findings.splice(i, 1); continue;
    }
    if (v.held.length) {
      const text = `A scheduled Amazon fee change falls inside this window (${v.held.map((h) => h.date + ': ' + h.what).join(' | ')}). ${v.held.map((h) => h.why).join(' ')}`;
      f.calendar = { state: 'held', code: v.held[0].code, text: v.held[0].why, codes: [...new Set(v.held.map((h) => h.code))], verdict: 'scheduled_change_scope_unknown', events: v.held };
      // Rules only propose: ask the gate for review and carry the reason in f.holds. The gate alone decides state.
      f.proposal = 'review';
      f.holds = [...(f.holds ?? []), { code: 'NEEDS_REVIEW', text }]; f.heldByCalendar = true; f.assumptions = [...(f.assumptions ?? []), text];
      f.calendarNote = text;
    } else if (v.mismatched.length) {
      // The compared amount does not match. The comparison rests on rate packs that are not proven complete, so the gate must never count it as proven money: it stays a visible finding for review.
      const text = `Amazon published a change on ${v.mismatched.map((h) => h.date).join(', ')} (${v.mismatched.map((h) => h.what).join(' | ')}). ${v.mismatched.map((h) => h.why).join(' ')}`;
      f.calendar = { state: 'needs_review', code: v.mismatched[0].code, text: v.mismatched[0].why, codes: [...new Set(v.mismatched.map((h) => h.code))], verdict: 'published_change_does_not_account', events: v.mismatched };
      f.proposal = 'review';
      f.holds = [...(f.holds ?? []), { code: 'NEEDS_REVIEW', text }]; f.assumptions = [...(f.assumptions ?? []), text];
      f.calendarNote = text;
    }
  }
}
