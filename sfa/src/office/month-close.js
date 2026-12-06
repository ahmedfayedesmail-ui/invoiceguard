// Month-close readiness (office feature C). One call covers ONE client's settlement list: gaps
// (days no settlement covers), overlaps, settlements that span a month end, and periods that
// cannot be placed (no dates, end before start, one id with contradictory periods). Pure: no
// network, no clock, no money math. No cadence is invented: a gap is a range of days with no
// settlement, never "a missed schedule" — Amazon's settlement rhythm is the seller's own fact.
//
// Input settlements: { id, startDay, endDay ('YYYY-MM-DD' | null), currency?, marketplace?,
// file?, reconcile? } — exactly what the parser's summaries plus reconcile give; the
// settlementsFromParse adapter maps a SettlementParse to this shape. B2's workspace stores the
// same shape per period. Format is a proposal to the integration lead.
import { clean, nounFor } from '../report/text.js';
import { reconcileStatusOf } from '../report/reconcile-status.js';

export const MONTH_CLOSE_FORMAT = 'sfa-month-close.v1';

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
// C7: the shape alone let 2026-02-30 roll over to 2 March and 2026-13-01 throw inside iso(). A day must round-trip as a real calendar day.
const DAY = { test: (v) => { if (!DAY_SHAPE.test(v)) return false; const t = Date.parse(v + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v; } };
const ms = (d) => Date.parse(d + 'T00:00:00Z');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const DAY_MS = 86400000;
const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY_MS) + 1; // inclusive
const monthOf = (d) => d.slice(0, 7);

/** Parse summaries + reconcile -> office settlement list. A settlement with no summary row has no period. */
export function settlementsFromParse(parsed, fileIndex = null) {
  // C7: a file the parser refused, or one with no settlement at all, used to vanish from the list. It now stays as a placeholder with no period, so the month-close names it.
  const placeholder = [{ id: Number.isInteger(fileIndex) ? `(file ${fileIndex + 1}, not read)` : '(a file, not read)', startDay: null, endDay: null, currency: null, file: Number.isInteger(fileIndex) ? fileIndex : null, reconcile: null }];
  if (!parsed || parsed.ok !== true) return placeholder;
  const out = settlementsFromParseOk(parsed);
  return out.length ? out : placeholder.map((x) => ({ ...x, id: x.id.replace('not read', 'no settlement found') }));
}
function settlementsFromParseOk(parsed) {
  const status = new Map((Array.isArray(parsed.reconcile) ? parsed.reconcile : []).map((r) => [r?.settlementId, r?.status]));
  const byId = new Map();
  for (const sm of Array.isArray(parsed.summaries) ? parsed.summaries : []) {
    if (sm?.settlementId == null) continue;
    const id = String(sm.settlementId);
    if (!byId.has(id)) byId.set(id, { id, startDay: DAY.test(String(sm.startDay ?? '')) ? sm.startDay : null, endDay: DAY.test(String(sm.endDay ?? '')) ? sm.endDay : null, currency: typeof sm.currency === 'string' ? sm.currency : null, file: Number.isInteger(sm.file) ? sm.file : null, reconcile: status.get(id) ?? null });
  }
  for (const [id, rec] of status) if (!byId.has(String(id))) byId.set(String(id), { id: String(id), startDay: null, endDay: null, currency: null, file: null, reconcile: rec });
  return [...byId.values()];
}

function norm(input) {
  const out = { usable: new Map(), unusable: [], contradicted: new Set() }; // usable keyed by id
  for (const x of Array.isArray(input) ? input : []) {
    const id = x?.id != null ? clean(String(x.id), 80) : null;
    if (!id) { out.unusable.push({ id: '(no id)', reason: 'no settlement id' }); continue; }
    const a = DAY.test(String(x.startDay ?? '')) ? x.startDay : null;
    const b = DAY.test(String(x.endDay ?? '')) ? x.endDay : null;
    const mk = typeof x.marketplace === 'string' && x.marketplace.trim() ? clean(x.marketplace, 60) : null;
    const rec = typeof x.reconcile === 'string' ? clean(x.reconcile, 40) : null;
    if (!a || !b) { out.unusable.push({ id, reason: 'no readable period (no summary row or unreadable dates), so it cannot be placed on a calendar' }); continue; }
    if (b < a) { out.unusable.push({ id, reason: `the period ends before it starts (${a} to ${b}), so the lines cannot be placed in a period` }); continue; }
    if (out.contradicted.has(id)) continue; // C7: once an id has two periods it stays unusable; a third row with the first period no longer revives it
    const prev = out.usable.get(id);
    if (prev) {
      if (prev.startDay === a && prev.endDay === b) continue; // split across files: one settlement
      out.usable.delete(id); out.contradicted.add(id);
      out.unusable.push({ id, reason: `the same settlement id appears with two different periods (${prev.startDay} to ${prev.endDay} and ${a} to ${b}), so neither is used` });
      continue;
    }
    out.usable.set(id, { id, startDay: a, endDay: b, marketplace: mk, reconcile: rec });
  }
  return out;
}

/** What a settlement's own reconcile state means is stated once, in src/report/reconcile-status.js, and read here: a state
 *  the map does not know is named as a state this tool does not know, never as a settlement that could not be checked
 *  against a stated total. No code ever reaches a sentence. */

export function monthCloseReadiness({ settlements = [] } = {}) {
  const { usable, unusable } = norm(settlements);
  const issues = [];
  for (const u of unusable) issues.push({ type: 'unusable_period', id: u.id, reason: u.reason });
  const all = [...usable.values()];
  for (const x of all) {
    // A status code never goes into a sentence a person reads, and a part of a settlement carried by more than one file is not a file that
    // failed to reconcile to its own total. Each state says what is actually wrong, in words, and the words come from the one status map.
    const rst = x.reconcile ? reconcileStatusOf(x.reconcile) : null;
    if (rst?.month) issues.push({ type: 'reconcile', id: x.id, reason: `the month cannot be tied out from this settlement as read: ${rst.month}.` });
    if (monthOf(x.startDay) !== monthOf(x.endDay)) issues.push({ type: 'spans_month_end', id: x.id, from: x.startDay, to: x.endDay, reason: `this settlement runs from ${x.startDay} to ${x.endDay}, across a month end; the office splits it at the month boundary itself` });
  }

  // Gaps and overlaps per marketplace stream (an interleaved second store is not a hole in the first).
  const streams = new Map();
  for (const x of all) { const k = x.marketplace ?? ''; if (!streams.has(k)) streams.set(k, []); streams.get(k).push(x); }
  const uncovered = [];
  for (const [mk, list] of streams) {
    list.sort((a, b) => (a.startDay < b.startDay ? -1 : a.startDay > b.startDay ? 1 : a.endDay < b.endDay ? -1 : 1));
    const tag = mk ? { marketplace: mk } : {};
    // merge intervals; record gaps and pairwise overlaps
    const merged = [];
    for (const x of list) {
      const lastM = merged[merged.length - 1];
      if (lastM && x.startDay <= lastM.end) {
        issues.push({ type: 'overlap', ...tag, pair: [lastM.id, x.id], from: x.startDay < lastM.end ? x.startDay : lastM.end, to: x.endDay < lastM.end ? x.endDay : lastM.end, days: daysBetween(x.startDay, x.endDay < lastM.end ? x.endDay : lastM.end), reason: 'two settlements cover the same days; without the files reconciled, the month risks double counting' });
        if (x.endDay > lastM.end) { lastM.end = x.endDay; lastM.id = x.id; } // C7: the settlement that now reaches furthest is the one the next overlap is with
      } else merged.push({ id: x.id, start: x.startDay, end: x.endDay });
    }
    for (let i = 1; i < merged.length; i++) {
      const gapFrom = iso(ms(merged[i - 1].end) + DAY_MS), gapTo = iso(ms(merged[i].start) - DAY_MS);
      if (gapFrom <= gapTo) issues.push({ type: 'gap', ...tag, between: [merged[i - 1].id, merged[i].id], from: gapFrom, to: gapTo, days: daysBetween(gapFrom, gapTo), reason: 'no settlement covers these days' });
    }
    // uncovered day ranges per month, inside the stream's own span
    if (merged.length) {
      let cur = new Date(ms(merged[0].start.slice(0, 7) + '-01'));
      const lastMonth = merged[merged.length - 1].end.slice(0, 7);
      while (cur.toISOString().slice(0, 7) <= lastMonth) {
        const mStart = cur.toISOString().slice(0, 10);
        const mEnd = iso(Math.min(ms(iso(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1))) - DAY_MS, ms(merged[merged.length - 1].end)));
        const from = mStart < merged[0].start ? merged[0].start : mStart;
        const ranges = [];
        let cursor = from;
        for (const iv of merged) {
          if (iv.end < cursor || iv.start > mEnd) continue;
          if (iv.start > cursor) ranges.push({ from: cursor, to: iso(ms(iv.start) - DAY_MS), days: daysBetween(cursor, iso(ms(iv.start) - DAY_MS)) });
          if (iv.end >= cursor) cursor = iso(ms(iv.end) + DAY_MS);
          if (cursor > mEnd) break;
        }
        if (cursor <= mEnd) ranges.push({ from: cursor, to: mEnd, days: daysBetween(cursor, mEnd) });
        if (ranges.length) uncovered.push({ month: mStart.slice(0, 7), ...(mk ? { marketplace: mk } : {}), ranges });
        cur = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1));
      }
    }
  }
  const order = { unusable_period: 0, reconcile: 1, gap: 2, overlap: 3, spans_month_end: 4 };
  issues.sort((a, b) => order[a.type] - order[b.type] || String(a.id ?? a.between?.[0] ?? a.pair?.[0]).localeCompare(String(b.id ?? b.between?.[0] ?? b.pair?.[0])));
  const blocking = issues.some((i) => i.type === 'gap' || i.type === 'overlap' || i.type === 'unusable_period');
  return {
    format: MONTH_CLOSE_FORMAT,
    settlementsTotal: (Array.isArray(settlements) ? settlements : []).length,
    usable: usable.size,
    issues,
    uncovered,
    completeCoverage: usable.size > 0 && !blocking,
  };
}

/** Plain sentences for the office. Counts first, then one line per issue. No verdict words. */
export function monthCloseLines(result) {
  const r = result ?? {};
  const L = [];
  if (!r.settlementsTotal) return ['Month-close readiness: no settlements were given, so there is nothing to close a month from.'];
  L.push(`Month-close readiness: ${r.settlementsTotal} ${nounFor(r.settlementsTotal, 'settlement')} given, ${r.usable} with a usable period${r.settlementsTotal - r.usable > 0 ? `, ${r.settlementsTotal - r.usable} without` : ''}.`);
  for (const i of r.issues ?? []) {
    if (i.type === 'unusable_period') L.push(`- Settlement ${i.id}: ${i.reason}.`);
    else if (i.type === 'reconcile') L.push(`- Settlement ${i.id}: ${i.reason}.`);
    else if (i.type === 'gap') L.push(`- Gap of ${i.days} ${nounFor(i.days, 'day')} (${i.from} to ${i.to}) between settlements ${i.between[0]} and ${i.between[1]}${i.marketplace ? ` on ${i.marketplace}` : ''}: no settlement covers these days.`);
    else if (i.type === 'overlap') L.push(`- Overlap of ${i.days} ${nounFor(i.days, 'day')} (${i.from} to ${i.to}) between settlements ${i.pair[0]} and ${i.pair[1]}${i.marketplace ? ` on ${i.marketplace}` : ''}: the same days are covered twice.`);
    else if (i.type === 'spans_month_end') L.push(`- Settlement ${i.id} runs ${i.from} to ${i.to}, across a month end; split it at the month boundary when closing.`);
  }
  if ((r.uncovered ?? []).length) for (const u of r.uncovered) L.push(`- ${u.month}${u.marketplace ? ` (${u.marketplace})` : ''}: ${u.ranges.map((x) => `${x.days} ${nounFor(x.days, 'day')} uncovered (${x.from} to ${x.to})`).join('; ')}.`);
  const openRec = (r.issues ?? []).filter((i) => i.type === 'reconcile').length;
  if (r.completeCoverage && openRec) L.push(`Every day in the span is covered by exactly one settlement per marketplace, but ${openRec} ${nounFor(openRec, 'settlement')} did not reconcile (listed above), so the month cannot be tied out from them as read. This is a statement about dates only.`);
  else if (r.completeCoverage) L.push('Every day in the span is covered by exactly one settlement per marketplace. This is a statement about dates only: it says nothing about whether the figures in those settlements are right.');
  else if (r.usable) L.push('Coverage is not complete: the gaps, overlaps or unusable periods above are open. A month closed over them can miss charges or count them twice.');
  return L;
}
