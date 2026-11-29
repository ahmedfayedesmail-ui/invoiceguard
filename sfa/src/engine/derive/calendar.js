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
import { median, r2 } from '../shared.js';

/** Days after an event date in which a step can still be that event's first posted line (posting lags the shipment). */
export const CALENDAR_LAG_DAYS = 7;
/** Allowed gap, in percentage points, between a step and the percentage an event publishes. */
export const CALENDAR_PCT_TOL_PTS = 0.3;

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** Only these descriptions are known fulfilment lines (docs/research/data/settlement-value-sets.json). Anything else: no calendar verdict. */
const FULFILMENT_LINES = new Set(['fbaperunitfulfillmentfee', 'fbaperorderfulfillmentfee']);
export const isFulfilmentLine = (desc) => FULFILMENT_LINES.has(norm(desc));
const FULFILMENT_EVENT_TYPES = new Set(['fba_fulfilment', 'fba_fulfilment_parcel', 'fba_fulfilment_peak', 'fuel_logistics_surcharge', 'unspecified_non_parcel']);
const SIZE_SCOPED = (ev) => (ev.feeTypes ?? []).some((t) => /parcel|peak/.test(t)) || (ev.appliesToSizes?.length ?? 0) > 0 || (ev.excludes?.length ?? 0) > 0 || (ev.exclusions?.length ?? 0) > 0;
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);

/** The percentage the whole line moves when this event applies, from structured fields only. null if the event publishes none. */
export function publishedStepPct(ev) {
  if (typeof ev.ratePct !== 'number') return null;
  const prev = typeof ev.previousRatePct === 'number' ? ev.previousRatePct : 0;
  return ((1 + ev.ratePct / 100) / (1 + prev / 100) - 1) * 100;
}

/**
 * eventsFor({ markets, day, pct, desc }) -> { explained: [ev], held: [{ev, why}], noted: [] }
 * markets: marketplace codes of the cited rows (empty or with unknowns: pass unknownMarket true).
 */
export function eventsFor({ markets, unknownMarket = false, day, pct, desc, events = FEE_CALENDAR.events }) {
  const out = { explained: [], held: [], line: isFulfilmentLine(desc) };
  if (!out.line || !day) return out;
  for (const ev of events) {
    if (!(ev.feeTypes ?? []).some((t) => FULFILMENT_EVENT_TYPES.has(t))) continue; // referral, storage, claim-window events are not about this line
    if (ev.kind === 'claim_window_not_fee' || ev.kind === 'peak_ends') continue;
    if (ev.direction === 'decrease' || ev.direction === 'tighter') continue; // an upward step is not a decrease
    const lag = dayDiff(day, ev.date);
    if (lag < 0 || lag > CALENDAR_LAG_DAYS) continue;
    const evM = new Set(ev.marketplaces ?? []);
    const inAll = markets.length > 0 && !unknownMarket && markets.every((m) => evM.has(m));
    const inSome = markets.some((m) => evM.has(m)) || (unknownMarket && !markets.length);
    if (!inAll && !inSome) continue; // event is about other marketplaces: it does not touch this step at all
    const base = { id: ev.id, date: ev.date, what: ev.what, sources: ev.sources, lagDays: lag };
    if (ev.explainsStep !== true) { out.held.push({ ...base, why: 'Amazon published a change on this date, but which fees moved was not read, so it is not used to explain this step.' }); continue; }
    if (ev.amountsAvailable === false) { out.held.push({ ...base, why: 'Amazon published a change on this date, but its amounts were not read, so it is not used to explain this step.' }); continue; }
    if (!inAll) { out.held.push({ ...base, why: 'The cited rows come from marketplaces this change does not cover, or a marketplace could not be read, so it is not used to explain this step.' }); continue; }
    if (SIZE_SCOPED(ev)) { out.held.push({ ...base, why: 'This change applies only to some size tiers or delivery types' + (ev.excludes?.length ? ' (not to ' + ev.excludes.join('; ') + ')' : '') + ', and a settlement file carries no size tier or delivery type, so the file cannot show whether it applies to this item.' }); continue; }
    const exp = publishedStepPct(ev);
    if (exp == null) { out.held.push({ ...base, why: 'This change publishes no percentage to compare the step against.' }); continue; }
    if (typeof pct === 'number' && Math.abs(pct - exp) <= CALENDAR_PCT_TOL_PTS) { out.explained.push({ ...base, expectedPct: r2(exp), observedPct: r2(pct) }); continue; }
    out.held.push({ ...base, why: `This change publishes a step of about ${r2(exp)}%, but the step here is ${typeof pct === 'number' ? r2(pct) + '%' : 'of unknown size'}, so it does not explain it and the difference is still a finding.`, mismatch: true });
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
      explained.push({ rule: f.rule, sku: f.sku, firstDay: f.firstDay, calendarEventId: ev.id, text: `${f.sku ?? 'Most of your items'}: the fee line stepped on ${f.firstDay} by ${ev.observedPct}%. That matches the change Amazon published for ${ev.date} (${ev.what}; expected about ${ev.expectedPct}%; source ${ev.sources[0]}). Treated as a published change, not an error. It is Amazon's own announcement, so confirm it in Seller Central.`, calendar: { verdict: 'explained_by_published_change', event: ev } });
      findings.splice(i, 1); continue;
    }
    if (v.held.length) {
      const text = `A scheduled Amazon fee change falls inside this window (${v.held.map((h) => h.date + ': ' + h.what).join(' | ')}). ${v.held.map((h) => h.why).join(' ')} Held, not counted in totals, until the item's size tier and delivery type are known.`;
      f.calendar = { verdict: 'scheduled_change_scope_unknown', events: v.held };
      // Rules only propose: ask the gate for review and carry the reason in f.holds. The gate alone decides state.
      f.proposal = 'review';
      f.holds = [...(f.holds ?? []), { code: 'NEEDS_REVIEW', text }]; f.heldByCalendar = true; f.assumptions = [...(f.assumptions ?? []), text];
      f.calendarNote = text;
    }
  }
}
