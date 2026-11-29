// Claim-window candidates (R: docs/research/data/claim-windows-eu.json). Sources disagree, so this
// module NEVER picks one. For a claim type and a store it lists every candidate whose `shownFor`
// holds the store, each with its source and date, a candidate from another store labelled as such.
// A verdict is only ever:
//   possibly_open     inside ANY candidate
//   possibly_expired  past EVERY candidate
//   too_early         (per candidate) fewer days since the anchor than the candidate's minDays
//   unknown           the anchor date is not known, so nothing is compared
// "expired" is never said while any candidate is open, and a single deadline is never shown.
import { EU_WINDOWS, SELLER_STRINGS } from './eu-data.js';
import { clean } from './text.js';

const DAY_MS = 86400000;
const dayNum = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? Date.parse(String(v) + 'T00:00:00Z') : NaN);

export function windowCandidates(claimType, store, data = EU_WINDOWS) {
  const s = String(store ?? '').toUpperCase();
  return (data?.candidates ?? [])
    .filter((c) => c.claimType === claimType && (c.shownFor ?? []).map((x) => String(x).toUpperCase()).includes(s))
    .map((c) => ({
      id: c.id, claimType: c.claimType, sourceStore: c.sourceStore, otherStore: String(c.sourceStore).toUpperCase() !== s,
      sourceDate: c.sourceDate, anchor: c.anchor, minDays: c.minDays ?? 0, maxDays: c.maxDays ?? null, maxMonths: c.maxMonths ?? null,
      text: clean(c.text, 400), source: clean(c.source, 300), sourceKind: clean(c.sourceKind ?? '', 120), note: c.note ? clean(c.note, 300) : null,
    }));
}

/** How the anchor date is found: only a refund posted-date is in a settlement file. */
export const anchorInSettlement = (anchor, data = EU_WINDOWS) => /posted-date/.test(String(data?.anchors?.[anchor] ?? '')) && !/not in a settlement/.test(String(data?.anchors?.[anchor] ?? ''));

/** Add whole months, clamping to the last day of the target month (31 Aug + 6 months = 28 Feb, never 3 Mar). */
export function addMonths(ms, m) {
  const d = new Date(ms); const day = d.getUTCDate();
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(day, last));
}

export function windowVerdict(candidates, anchorDate, asOf) {
  const a = dayNum(anchorDate); const n = dayNum(asOf);
  if (!candidates.length || !Number.isFinite(a) || !Number.isFinite(n)) return { state: 'unknown', perCandidate: candidates.map((c) => ({ id: c.id, status: 'unknown' })) };
  const days = Math.floor((n - a) / DAY_MS);
  const per = candidates.map((c) => {
    const past = c.maxDays != null ? days > c.maxDays : c.maxMonths != null ? n > addMonths(a, c.maxMonths) : false;
    const status = days < (c.minDays ?? 0) ? 'too_early' : past ? 'past' : 'inside';
    return { id: c.id, status, daysSinceAnchor: days };
  });
  const state = per.some((p) => p.status === 'inside') ? 'possibly_open' : per.every((p) => p.status === 'past') ? 'possibly_expired' : 'unknown';
  return { state, perCandidate: per };
}

const mk = (store) => String(store ?? '').toLowerCase();
const fill = (t, vars) => String(t ?? '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));

/** R's own words for the window block: header, one line per candidate, and the verdict line. */
export function windowBlock(candidates, verdict, strings = SELLER_STRINGS) {
  const w = strings.windowCandidates;
  const lines = [w.header];
  for (const c of candidates) {
    const line = fill(w.candidateLine, { days_or_text: c.text, mk: mk(c.sourceStore), date: c.sourceDate, link: c.source });
    lines.push(c.otherStore ? `${fill(w.otherStoreLabel, { mk: mk(c.sourceStore) })}: ${line}` : line);
    if (c.note) lines.push(`  Note: ${c.note}`);
  }
  if (verdict?.state === 'possibly_open') lines.push(w.possiblyOpen);
  else if (verdict?.state === 'possibly_expired') lines.push(w.possiblyExpired);
  else lines.push(w.unknown);
  if (verdict?.perCandidate?.some((p) => p.status === 'too_early')) lines.push('Too early for at least one of these candidates: that window has not started yet.');
  return lines;
}
export { fill as fillString, mk as storeCode };
