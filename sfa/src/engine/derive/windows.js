// derive/windows: the claim window rule. Looks a window up per claim type and per marketplace from researched, sourced data
// (src/data/claim-windows-data.js) instead of applying one global number. Pure: no clock, no I/O.
//
// What it refuses to do (docs/research/data/claim-windows-eu.json "instruction", docs/research/refuse-to-get-wrong.md):
//  - pick one of several conflicting candidates, or call a claim expired while any candidate is still open;
//  - measure a window from a date the settlement file does not contain (it says so instead);
//  - invent a deadline where the data says no window is stated, or where nothing was researched;
//  - apply a candidate from another marketplace (it is shown, labelled, and never counted).
// A window is Amazon policy as read from the cited post or page, never law.
import { CLAIM_WINDOW_DATA } from '../../data/claim-windows-data.js';
import { plainList } from '../shared.js';

// S-29: marketplace values come from the seller's file; only plain tokens of at most 64 characters are printed, anything else becomes 'marketplace N'.
export const marketList = (markets) => plainList(markets, 'marketplace').join(', ');

const DAY = 86400000;
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const toDay = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (day, n) => toDay(Date.parse(day + 'T00:00:00Z') + n * DAY);
function addMonths(day, n) { const [y, m, d] = day.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, last)); return toDay(t); }
const diffDays = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY);

export const APRL_FROM = '2026-12-10';
export const APRL_MARKETS = ['UK', 'DE', 'FR', 'IT', 'ES'];

/** Settlement marketplace-name -> code. Unknown names come back as null: never guessed. */
export function marketCode(name) {
  const s = String(name ?? '').trim().toLowerCase();
  const m = { 'amazon.com': 'US', 'amazon.co.uk': 'UK', 'amazon.de': 'DE', 'amazon.fr': 'FR', 'amazon.it': 'IT', 'amazon.es': 'ES' };
  return m[s] ?? null;
}

/** Which claim type a rule's finding would be filed as. A rule maps only when the claim type is what it found. */
export const CLAIM_TYPE_OF_RULE = { D3: 'fee-weight-dimensions', D9: 'fee-weight-dimensions', D5: 'referral-dispute' };

const entryFor = (claimType, market) => CLAIM_WINDOW_DATA.windows.find((w) => w.claimType === claimType && w.marketplace === market) ?? null;
const src = (c) => ({ id: c.id, marketplace: c.marketplace ?? null, publishedOn: c.publishedOn, sourceUrls: c.sourceUrls, authoredByAmazon: c.authoredByAmazon, text: c.text, ...(c.condition ? { condition: c.condition } : {}) });

function evalCandidate(c, anchors, asOf) {
  const a = CLAIM_WINDOW_DATA.anchors[c.anchor] ?? CLAIM_WINDOW_DATA.anchors.unstated;
  const base = { ...src(c), anchor: c.anchor, anchorInFile: a.inFile };
  if (!a.inFile) return { ...base, state: 'undetermined', why: `The date this window is measured from is not in your files: ${a.where}.` };
  const day = anchors?.[c.anchor] ?? anchors?.date ?? null;
  if (!isDay(day)) return { ...base, state: 'undetermined', why: 'No readable posted date for the row this window is measured from.' };
  const from = c.minDays != null ? addDays(day, c.minDays) : day;
  const to = c.maxDays != null ? addDays(day, c.maxDays) : c.days != null ? addDays(day, c.days) : c.months != null ? addMonths(day, c.months) : null;
  if (to == null) return { ...base, state: 'undetermined', why: 'The candidate carries no length.' };
  const out = { ...base, anchorDate: day, opensOn: from, closesOn: to, ...(c.months != null ? { monthsAssumption: 'calendar months; Amazon does not say how a month is counted' } : {}) };
  if (!isDay(asOf)) return { ...out, state: 'undetermined', why: 'No "as of" date was given, so open or past cannot be said. The dates above are still computed.' };
  if (asOf < from) return { ...out, state: 'notYetOpen' };
  if (asOf <= to) return { ...out, state: 'open', daysLeft: diffDays(to, asOf) };
  return { ...out, state: 'past', daysPast: diffDays(asOf, to) };
}

/** Aggregate over every candidate of the finding's own marketplace. Never picks one. */
export function aggregate(cands) {
  if (cands.some((c) => c.state === 'open')) return 'possiblyOpen';
  if (cands.some((c) => c.state === 'undetermined')) return 'undetermined'; // an uncomputable candidate might still be open
  if (cands.some((c) => c.state === 'notYetOpen')) return 'notYetOpen';
  return cands.length ? 'possiblyExpired' : 'undetermined';
}

/**
 * resolveClaimWindow({ claimType, marketplace, anchors: { <anchorKey>: 'YYYY-MM-DD' } | { date }, asOf })
 * -> { status, state, candidates[], otherMarketplace[], excluded[], deadline|null, text, ... }
 * `deadline` is set only when ONE candidate exists, status is agreed or single_source, and its anchor is in the files.
 */
export function resolveClaimWindow({ claimType, marketplace, anchors = {}, asOf = null }) {
  const e = entryFor(claimType, marketplace);
  if (!e) return { claimType, marketplace, status: 'not_researched', state: 'noWindowKnown', candidates: [], otherMarketplace: [], excluded: [], deadline: null, text: `No claim window was researched for this claim type in ${marketplace ?? 'an unidentified marketplace'}. No deadline is shown.` };
  const common = { claimType, marketplace, sourceStatus: e.status, heldReason: e.heldReason ?? null, otherMarketplace: (e.otherMarketplaceCandidates ?? []).map((c) => ({ ...src(c), shownOnlyNotApplied: true })), excluded: (e.excludedCandidates ?? []).map((c) => ({ ...src(c), reason: c.reason })), notes: e.notes ?? [] };
  if (e.status === 'no_window_stated') return { ...common, status: 'no_window_stated', state: 'noWindowKnown', candidates: [], deadline: null, text: 'Amazon states no window for this claim type in the sources read, so no deadline is known. That does not prove there is none. A window you type in is not used here.' };
  if (e.status === 'not_published') return { ...common, status: 'not_published', state: 'noWindowKnown', candidates: [], deadline: null, text: `No window was found for this claim type in ${marketplace}. Check Seller Central. Candidates from other marketplaces are shown, labelled, and not applied.` };
  const cands = e.candidates.map((c) => evalCandidate(c, anchors, asOf));
  const state = aggregate(cands);
  const conflict = e.status === 'conflict';
  const one = !conflict && e.status !== 'single_source_may_be_superseded' && cands.length === 1 && cands[0].closesOn ? cands[0] : null;
  const dl = one ? { date: one.closesOn, opensOn: one.opensOn, daysLeft: one.state === 'open' ? one.daysLeft : one.state === 'past' ? 0 : null, windowPassed: one.state === 'past' ? true : one.state === 'open' || one.state === 'notYetOpen' ? false : null, candidateId: one.id } : null;
  const parts = [];
  if (conflict) parts.push('Amazon sources disagree on this window, so every candidate is shown and none is picked.');
  if (e.status === 'single_source' || e.status === 'single_source_may_be_superseded') parts.push('This window comes from one Amazon-labelled post.');
  if (e.status === 'single_source_may_be_superseded') parts.push('The research notes say this post may be out of date (an older post, or a newer post for another marketplace says something different), so no single deadline is shown.');
  if (state === 'undetermined' && cands.some((c) => c.anchorInFile === false)) parts.push(cands.find((c) => c.anchorInFile === false).why);
  parts.push('Confirm the window in Seller Central.');
  return { ...common, status: conflict ? 'conflict' : e.status, state, candidates: cands, deadline: dl, text: parts.join(' ') };
}

/** SAFE-T suggestion rule for the APRL change (strings key aprl2026_12_10). The engine cannot see the prepaid-label flag in a settlement. */
export function safetSuggestion({ marketplace, returnDate = null, aprl = 'unknown' }) {
  if (!APRL_MARKETS.includes(marketplace)) return { suggest: null, reasonKey: null, note: 'The 2026-12-10 prepaid-label change is not about this marketplace.' };
  if (aprl === false) return { suggest: null, reasonKey: null, note: 'Not a prepaid-label return, so the change does not apply. The ordinary SAFE-T window still applies.' };
  if (isDay(returnDate) && returnDate >= APRL_FROM) return { suggest: false, reasonKey: 'aprl2026_12_10', stringKey: 'banner', exceptionKey: 'exceptionLine', stillOpenKey: 'stillOpen' };
  return { suggest: false, reasonKey: 'aprl2026_12_10', stringKey: 'beforeDate', note: 'Before 2026-12-10, or the return date is unknown: no source says how the change applies, so no SAFE-T suggestion is shown.' };
}

/** Seller-entered window {days, asOf, source}: valid input or null plus a data-quality line. */
export function sellerWindow(w, health) {
  if (!w) return null;
  const days = Number(w.days);
  if (days > 3650 || days < 0) { health.dataQuality.push('The claim window you entered is outside 1 to 3650 days, so it was ignored.'); return null; }
  if (!(days > 0) || !w.asOf || !String(w.source ?? '').trim()) return null;
  if (!isDay(String(w.asOf)) || String(w.asOf) < '2000-01-01' || String(w.asOf) > '2100-12-31') { health.dataQuality.push('The "as of" date for the claim window is not a real calendar day between 2000 and 2100, so the window was ignored.'); return null; }
  return { days, asOf: String(w.asOf), source: String(w.source).slice(0, 120) };
}

/** Marketplace codes of the rows a finding cites. */
function findingMarkets(f, rowAt) {
  const set = new Set(); let unknown = 0;
  for (const r of f.refs ?? []) { const row = rowAt.get(r.file + ':' + r.line); if (!row) { unknown++; continue; } const m = marketCode(row.marketplace); if (m) set.add(m); else unknown++; }
  return { markets: [...set].sort(), unknown, rows: (f.refs ?? []).map((r) => rowAt.get(r.file + ':' + r.line)).filter(Boolean) };
}

/**
 * Engine stage: sets f.window on every finding, and f.deadline only where the data supports exactly one sourced deadline.
 * Replaces the old single-global-number deadline. A seller-entered window is used only where nothing was researched for that
 * finding (not_researched): never where the data says no window is stated or sources conflict.
 */
export function applyClaimWindows(c) {
  const { input, health, findings, all } = c;
  const sw = sellerWindow(input.claimWindow, health);
  const asOf = [input.asOf, input.claimWindow?.asOf].find(isDay) ?? null;
  const rowAt = new Map(); for (const r of all ?? []) rowAt.set(r.file + ':' + r.line, r);
  for (const f of findings) {
    const claimType = CLAIM_TYPE_OF_RULE[f.rule] ?? null;
    const { markets, unknown, rows } = findingMarkets(f, rowAt);
    const days = rows.map((r) => r.day).filter(isDay).sort();
    const oldest = days[0] ?? f.firstDay ?? null, newest = days[days.length - 1] ?? f.lastDay ?? f.firstDay ?? null;
    if (!claimType) { f.window = { status: 'not_researched', state: 'noWindowKnown', text: 'No claim window was researched for this kind of finding. No deadline is shown.', perMarketplace: [] }; }
    else if (!rows.length) {
      f.window = { status: 'marketplace_undetermined', state: 'noWindowKnown', text: 'This finding cites no settlement rows, so the date the fee was charged and the marketplace are not known from your files. No deadline is shown.', perMarketplace: [] };
    } else if (markets.length !== 1 || unknown) {
      f.window = { status: 'marketplace_undetermined', state: 'noWindowKnown', text: markets.length > 1 ? `This finding cites rows from more than one marketplace (${marketList(markets)}), and a window is looked up per marketplace. Split by marketplace to see each window.` : 'The marketplace of the cited rows could not be read, so no window can be looked up. No deadline is shown.', perMarketplace: [] };
    } else {
      const m = markets[0];
      // anchors: the oldest and newest cited fee row. The claim is open if the newest row is still inside; the oldest row's window may already be past.
      const rOld = resolveClaimWindow({ claimType, marketplace: m, anchors: { date: oldest, fee_charged: oldest, refund_charged: oldest, refund_or_replacement: oldest }, asOf });
      const rNew = resolveClaimWindow({ claimType, marketplace: m, anchors: { date: newest, fee_charged: newest, refund_charged: newest, refund_or_replacement: newest }, asOf });
      f.window = { ...rNew, marketplaceCode: m, anchorRange: { oldest, newest }, perMarketplace: [m] };
      if (rNew.deadline && rOld.deadline) {
        f.deadline = { date: rNew.deadline.date, daysLeft: rNew.deadline.daysLeft, windowPassed: rNew.deadline.windowPassed, basis: `${rNew.candidates[0].text}, counted from the posted date of the newest cited row (${newest}). Source: ${rNew.candidates[0].sourceUrls[0]} (${rNew.candidates[0].publishedOn}). Amazon policy as read from that source, not law. Confirm in Seller Central.`, sourceUrls: rNew.candidates[0].sourceUrls };
        if (oldest !== newest && rOld.deadline.windowPassed) f.windowNote = `The oldest cited row posted on ${oldest}. Its window closed on ${rOld.deadline.date}, so part of this finding may be outside the window.`;
      }
    }
    {
      if (sw && f.window.status === 'not_researched' && f.firstDay && isDay(f.firstDay)) {
        const age = diffDays(sw.asOf, f.firstDay), end = addDays(f.firstDay, sw.days);
        f.deadline = { date: end, daysLeft: Math.max(0, sw.days - age), windowPassed: sw.days - age < 0, sellerEntered: true, basis: `${sw.days} days from the first posted date, a window you entered (source you gave: ${sw.source}). This tool has no researched window for this kind of finding and does not know Amazon's real window.` };
        if (age > sw.days) f.windowNote = `Starts ${age} days before ${sw.asOf}, which is longer than the ${sw.days}-day window you entered (source you gave: ${sw.source}). Part of this may fall outside it.`;
      }
    }
  }
}
