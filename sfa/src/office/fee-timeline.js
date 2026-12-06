// N1: client fee-change timeline over the fee-level digests stored in a workspace. It re-uses feeTimeline() from
// fee-history.js unchanged (no new detector, no new threshold) and adds only what a reader needs to trust it:
// period order from true dates, explicit gaps, rule-version changes, insufficient edge evidence, and named source hashes.
// Everything here is an observation of the client's own files. Nothing is a claim and nothing is summed into money.
import { feeTimeline } from './fee-history.js';

const DAY = 86400000;
const isoDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(Date.parse(s + 'T00:00:00Z')).toISOString().slice(0, 10) === s;
const iso = (s) => (isoDay(s) ? Date.parse(s + 'T00:00:00Z') : null);
const nn = (v) => Number.isSafeInteger(v) && v >= 0;
export const NONE_MARKETPLACE = '\u0000none';   // filter sentinel: series with no marketplace (distinct from '' = all)
export const UNSAFE_TOTAL = 'Total unavailable: exceeds exact numeric range';

/** A stored digest is checked before use. Returns null when usable, else a plain-words reason. Nothing here proves who wrote the file. */
export function digestProblem(dg, snapshot) {
  try {
    if (!dg || typeof dg !== 'object' || Array.isArray(dg)) return 'the stored fee levels are not in the expected shape';
    if (dg.v !== 1) return 'the stored fee levels were written in a format this page does not know';
    if (!Array.isArray(dg.files) || !dg.files.every((f) => typeof f === 'string' && f.length > 0)) return 'the stored file list is not in the expected shape';
    if (Array.isArray(snapshot?.inputs)) {
      const want = snapshot.inputs.filter((i) => i.source === 'settlement').map((i) => i.sha256);
      if (want.length !== dg.files.length || want.some((h, i) => h !== dg.files[i])) return 'the stored fee levels name files that are not the stored input files of this period';
    }
    if (!Array.isArray(dg.groups)) return 'the stored fee levels have no list of series';
    if (dg.unusableRows != null && !nn(dg.unusableRows)) return 'the count of unreadable rows is not a number';
    const ref = (r) => r && nn(r.file) && r.file < Math.max(1, dg.files.length) && typeof r.fileSha256 === 'string' && r.fileSha256 === dg.files[r.file] && Number.isSafeInteger(r.line) && r.line >= 1 && isoDay(r.day);
    const seenKeys = new Set();
    for (const g of dg.groups) {
      if (!g || typeof g !== 'object') return 'a series is not in the expected shape';
      for (const k of ['marketplace', 'currency', 'sku', 'feeLine']) if (typeof g[k] !== 'string') return 'a series label is not text';
      if (!nn(g.rows) || !nn(g.units) || !isoDay(g.firstDay) || !isoDay(g.lastDay)) return 'a series count or date is not valid';
      const sk = [g.marketplace, g.currency, g.sku, g.feeLine].join('\u001f'); if (seenKeys.has(sk)) return 'the same series is listed twice in one period'; seenKeys.add(sk);
      if (!Array.isArray(g.levels)) return 'a series has no list of levels';
      for (const l of g.levels) if (!l || !nn(l.perUnitMinor) || !nn(l.rows) || !nn(l.units) || !isoDay(l.firstDay) || !isoDay(l.lastDay)) return 'a level is not a valid non-negative whole number with valid dates';
      for (const e of [g.startEdge, g.endEdge]) if (e != null) { if (!nn(e.perUnitMinor) || !Array.isArray(e.refs) || !e.refs.every(ref)) return 'an edge level or its source line references are not valid'; }
    }
    return null;
  } catch { return 'the stored fee levels could not be checked'; }
}

const key = (g) => [g.marketplace, g.currency, g.sku, g.feeLine].join('\u001f');

/** Reads one client from a workspace: every period's summary, and its snapshot when stored in full. */
export async function loadClientTimeline(ws, clientId) {
  const sums = await ws.periods(clientId); const entries = [];
  for (const s of sums) {
    if (s.snapshot === 'pruned') { entries.push({ summary: s, pruned: true }); continue; }
    const d = await ws.period(clientId, s.id);
    entries.push({ summary: s, snapshot: d.snapshot, excerpts: d.excerpts });
  }
  return buildClientTimeline(entries);
}

/** entries: [{ summary, snapshot?, excerpts?, pruned? }] oldest first, as the workspace stores them. */
export function buildClientTimeline(entries) {
  // oldest first by declared start date; undated periods go last; ties keep the given order (stable)
  entries = entries.map((e, i) => [e, i]).sort(([x, i], [y, j]) => { const a = iso(x.summary.periodStart), b = iso(y.summary.periodStart); return (a == null) - (b == null) || (a ?? 0) - (b ?? 0) || i - j; }).map(([e]) => e);
  const periods = [], gaps = [], versionChanges = [], digestPeriods = [];
  let order = 0, prev = null, maxEnd = null, prevEnd = null;   // maxEnd: end of the UNION of every earlier interval, not only the previous one
  for (const e of entries) {
    const s = e.summary; const start = iso(s.periodStart), end = iso(s.periodEnd ?? s.periodStart);
    const dg0 = e.snapshot?.feeDigest; const bad = e.pruned || !dg0 ? null : digestProblem(dg0, e.snapshot);
    let kind = null;
    if (prev) {
      if (start == null || end == null || maxEnd == null) kind = 'unknown_dates';
      else if (start <= maxEnd) kind = 'overlap';
      else if (start - maxEnd !== DAY || prevEnd == null || start - prevEnd !== DAY) kind = 'date_gap'; // it has to follow the union AND the period right before it
    }
    let state = 'ok'; const dg = bad ? null : dg0;
    if (e.pruned) state = 'pruned'; else if (bad) state = 'digest_error'; else if (!dg) state = e.snapshot?.feeDigestError ? 'digest_error' : 'no_digest';
    // rows dated outside the declared dates cannot establish this period's transitions
    let mismatch = null;
    if (dg && start != null && end != null && dg.groups.length) {
      const lo = dg.groups.reduce((m, g) => (g.firstDay < m ? g.firstDay : m), '9999-99-99'), hi = dg.groups.reduce((m, g) => (g.lastDay > m ? g.lastDay : m), '0000-00-00');
      if (lo < s.periodStart || hi > (s.periodEnd ?? s.periodStart)) mismatch = { lo, hi };
    }
    const prevBad = !!prev?.mismatch;
    order = prev ? order + ((kind || mismatch || prevBad) ? 2 : 1) : 0;
    const p = { periodId: s.id, label: s.label, start: isoDay(s.periodStart) ? s.periodStart : null, end: isoDay(s.periodEnd) ? s.periodEnd : null, order, state, runSeq: s.runSeq ?? null, toolVersion: e.snapshot?.toolVersion ?? s.toolVersion ?? null, files: dg?.files ?? (e.snapshot?.inputs ?? []).filter((i) => i.source === 'settlement').map((i) => i.sha256), unusableRows: dg?.unusableRows ?? null };
    p.datesMismatch = !!mismatch;
    if (state === 'pruned') p.note = `Summary only. Detail removed by retention${s.prunedAt ? ' on ' + String(s.prunedAt).slice(0, 10) : ''}.`;
    if (state === 'no_digest') p.note = 'Stored before fee-level history was kept. Import this period again to add it.';
    if (state === 'digest_error') p.note = bad ? 'The stored fee levels of this period were not used: ' + bad + '. Import this period again.' : String(e.snapshot.feeDigestError);
    if (prev) {
      if (kind) gaps.push({ kind, afterLabel: prev.p.label, beforeLabel: s.label, text: ({ date_gap: 'The dates of these two periods do not follow each other: a change may have happened in days that are not loaded.', overlap: 'This period overlaps in time with one or more earlier periods, so it is not treated as following the one before it.', unknown_dates: 'The dates of one of these periods are not recorded, so it is not known whether they follow each other.' })[kind] });
      if (p.toolVersion && prev.p.toolVersion && p.toolVersion !== prev.p.toolVersion) versionChanges.push({ fromLabel: prev.p.label, toLabel: s.label, from: prev.p.toolVersion, to: p.toolVersion, text: `Checked with tool version ${prev.p.toolVersion}, then ${p.toolVersion}: the way fee lines were read may differ between these periods.` });
    }
    if (mismatch) gaps.push({ kind: 'dates_mismatch', afterLabel: prev?.p.label ?? null, beforeLabel: s.label, text: `Rows in this period are dated ${mismatch.lo} to ${mismatch.hi}, outside its declared dates ${s.periodStart} to ${s.periodEnd ?? s.periodStart}. They cannot show a transition between this period and its neighbours.` });
    else if (prevBad) gaps.push({ kind: 'dates_mismatch', afterLabel: prev.p.label, beforeLabel: s.label, text: 'The period before has rows dated outside its declared dates, so this period is not treated as following it.' });
    if (state === 'pruned' || state === 'no_digest' || state === 'digest_error') gaps.push({ kind: state === 'pruned' ? 'pruned' : state, afterLabel: prev?.p.label ?? null, beforeLabel: s.label, text: p.note + ' No level is shown for this period and none is carried across it.' });
    periods.push(p); prev = { p, mismatch }; prevEnd = end;
    if (end != null) maxEnd = maxEnd == null || end > maxEnd ? end : maxEnd; else if (start != null) maxEnd = maxEnd == null || start > maxEnd ? start : maxEnd;
    if (state === 'ok') digestPeriods.push({ periodId: s.id, label: s.label, order, digest: { groups: dg.groups } });
  }
  const byId = new Map(periods.map((p) => [p.periodId, p]));
  const raw = feeTimeline(digestPeriods);
  const lineText = (ent, fileSha, line) => { const ex = ent?.excerpts?.files?.[fileSha]; return ex?.lines?.[line] ?? null; };
  const entOf = new Map(entries.map((e) => [e.summary.id, e]));
  const refOf = (r, periodId) => ({ file: r.file, line: r.line, day: r.day, fileSha256: r.fileSha256, periodId, periodLabel: byId.get(periodId)?.label, ...(lineText(entOf.get(periodId), r.fileSha256, r.line) != null ? { lineText: lineText(entOf.get(periodId), r.fileSha256, r.line) } : {}) });
  const dgOf = new Map(entries.map((e) => [e.summary.id, e.snapshot?.feeDigest]));
  const timelines = raw.timelines.map((t) => ({ ...t, points: t.points.map((pt, i, arr) => {
    const prevPt = arr[i - 1]; const a = prevPt ? byId.get(prevPt.periodId) : null, b = byId.get(pt.periodId);
    const adjacent = !!(a && b && b.order - a.order === 1);
    const continues = adjacent && prevPt.endMinor != null && pt.startMinor != null && prevPt.endMinor === pt.startMinor;
    const files = dgOf.get(pt.periodId)?.files ?? [];
    return { ...pt, label: b.label, continuesFromPrevious: !!continues, adjacentToPrevious: adjacent, levels: pt.levels.map((l) => ({ ...l, ref: { ...l.ref, fileSha256: l.ref.fileSha256 ?? files[l.ref.file] ?? null } })) };
  }) }));
  const sharedSet = new Set(); { const by0 = new Map(); for (const p of periods) for (const f of new Set(p.files)) by0.set(f, (by0.get(f) ?? 0) + 1); for (const [f, n] of by0) if (n > 1) sharedSet.add(f); }
  const boundaryChanges = raw.boundaryChanges.map((b) => {
    const from = byId.get(b.fromPeriodId), to = byId.get(b.toPeriodId);
    const out = { ...b, fromLabel: from?.label, toLabel: to?.label, observationOnly: true, claimable: false,
      lastSeenAtOld: b.lastSeenAtOld.map((r) => refOf(r, b.fromPeriodId)), firstSeenAtNew: b.firstSeenAtNew.map((r) => refOf(r, b.toPeriodId)) };
    // the engine's gap text, made specific: a loaded period with no rows for this series is not an unloaded period
    if (!b.adjacentPeriods) {
      const between = periods.filter((x) => x.order > from.order && x.order < to.order);
      if (between.length && between.every((x) => x.state === 'ok')) out.gapNote = `This series has no rows in ${between.map((x) => x.label).join(', ')} (the period is loaded, but holds nothing for this series), so the change may have happened in that period or at either edge.`;
      else if (between.some((x) => x.state !== 'ok')) out.gapNote = `${between.filter((x) => x.state !== 'ok').map((x) => x.label).join(', ')} has no usable fee levels (pruned, stored before fee levels were kept, or not readable), so the change may have happened in that period.`;
    }
    const reasons = [];
    if (b.estimate) {
      if ([...out.lastSeenAtOld, ...out.firstSeenAtNew].some((r) => r.fileSha256 && sharedSet.has(r.fileSha256))) reasons.push('A file behind one side of this change is stored under more than one period, so it cannot show a fresh period edge. No estimate.');
      if (from?.datesMismatch || to?.datesMismatch) reasons.push('Rows of one side are dated outside their declared period. No estimate.');
      if (!Number.isSafeInteger(b.estimate.minor)) { reasons.push(UNSAFE_TOTAL); out.estimateUnavailable = UNSAFE_TOTAL; }
    }
    if (reasons.length) { out.estimate = null; out.estimateRefused = reasons; }
    return out;
  });
  // series present in a period with too little agreeing evidence at an edge: named, never given a level
  const insufficient = [];
  for (const dp of digestPeriods) for (const g of dp.digest.groups) for (const side of ['start', 'end']) if (!g[side + 'Edge']) insufficient.push({ marketplace: g.marketplace, currency: g.currency, sku: g.sku, feeLine: g.feeLine, label: dp.label, periodId: dp.periodId, side, text: `Fewer than 3 rows agree at the ${side} of this period, so no ${side} level is shown.` });
  // the same source file stored under more than one period
  const by = new Map(); for (const p of periods) for (const f of new Set(p.files)) { if (!by.has(f)) by.set(f, []); by.get(f).push(p.label); }
  const sharedFiles = [...by].filter(([, l]) => l.length > 1).map(([fileSha256, labels]) => ({ fileSha256, labels, text: 'This file is stored under more than one period, so those periods are not independent.' }));
  return { schema: 'sfa-fee-timeline.v1', periods, gaps, versionChanges, timelines, boundaryChanges, insufficient, sharedFiles, unusableRows: periods.reduce((n, p) => n + (p.unusableRows ?? 0), 0),
    limitations: LIMITATIONS };
}

export const LIMITATIONS = Object.freeze([
  'A level is the per-unit amount of one fee line for one SKU in one marketplace and currency, read from the rows of the stored files. It is an observation of the client\'s own files.',
  'A change shown between two periods is where the level differed between the last rows of one period and the first rows of the next. It does not show that any rule was or was not followed.',
  'An estimate is the change per unit times the units at the new level in the later period. It is not a claim, it is not added to any total, and amounts in different currencies are never added.',
  'Only fulfilment-fee lines with a SKU, a quantity, a currency and a date are read. Refund and reversal rows are left out. Rows that cannot be read are counted, not guessed.',
  'A level needs at least 3 agreeing rows at the edge of a period. Where there are fewer, no level is shown. A missing, removed or not yet stored period is a gap: no level is carried across it.',
  'Line text is shown only where the workspace stored that line. Other lines are named by file hash and line number only.',
]);

/** Filters by marketplace, currency, sku, feeLine (exact match; empty or missing means all). Boundary changes and series follow the same filters. */
export function filterTimeline(t, f = {}) {
  const ok = (g) => ['marketplace', 'currency', 'sku', 'feeLine'].every((k) => f[k] == null || f[k] === '' || (k === 'marketplace' && f[k] === NONE_MARKETPLACE ? g[k] === '' : g[k] === f[k]));
  return { ...t, timelines: t.timelines.filter(ok), boundaryChanges: t.boundaryChanges.filter(ok), insufficient: t.insufficient.filter(ok), filter: { ...f } };
}
/** The distinct values a filter can take, from the unfiltered timeline. */
export function filterOptions(t) {
  const u = (k) => [...new Set(t.timelines.map((x) => x[k]))].sort();
  return { marketplace: u('marketplace'), currency: u('currency'), sku: u('sku'), feeLine: u('feeLine') };
}
export { key as seriesKey };
