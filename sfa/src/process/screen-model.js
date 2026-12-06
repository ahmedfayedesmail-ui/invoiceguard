// What the Process screen shows, as plain data. The page only draws this; it never recomputes a figure and never parses display text.
// A repeat count is its own value beside the activity, never part of the name.
import { discoverVariants } from './variants.js';
import { analyzeProcess } from './analysis.js';
export const CONFORMANCE_NOTE = 'Expected path: our own definition, set by us. It is not a published industry model.';
export function processScreenModel(log, { top = 5 } = {}) {
  const v = discoverVariants(log); if (!v.ok) return { ok: false, problems: v.problems };
  const a = analyzeProcess(log); if (!a.ok) return { ok: false, problems: a.problems };
  const count = (st) => { const c = new Map(); for (const x of st) c.set(x, (c.get(x) || 0) + 1); return [...c].map(([name, times]) => ({ name, times })); };
  // Every figure can be walked back to ALL of its orders and rows: each drill list is complete, and carries its own total.
  const byCase = new Map(); for (const e of log.events) { if (!byCase.has(e.caseId)) byCase.set(e.caseId, []); byCase.get(e.caseId).push(e); }
  const pathDrill = (ids) => ({ total: ids.length, items: ids.map((id) => ({ caseId: id, rows: byCase.get(id).map((e) => ({ line: e.source.line, activity: e.activity })) })) });
  const waitDrill = (refs) => ({ total: refs.length, items: refs.map((r) => ({ caseId: r.ref.caseId, rows: [{ line: r.ref.line }], waitMs: r.ms })) });
  const repeatDrill = (refs) => ({ total: refs.length, items: refs.map((r) => ({ caseId: r.caseId, rows: r.lines.map((l) => ({ line: l.line })) })) });
  // A wait is compared only with itself: the same step in the earlier and later half of the orders (split at the median start time). Different steps are never compared.
  const starts = [...byCase].map(([id, ev]) => [id, Math.min(...ev.map((e) => e.timestamp))]).sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1));
  const half = new Map(starts.map(([id], i) => [id, i < starts.length / 2 ? 'earlier' : 'later']));
  const span = (h) => { const t = starts.filter(([id]) => half.get(id) === h).map((x) => x[1]); return { orders: t.length, firstMs: t[0] ?? null, lastMs: t[t.length - 1] ?? null }; };
  const halves = { earlier: span('earlier'), later: span('later') };
  const med = (xs) => { const q = [...xs].sort((x, y) => x - y), n = q.length; return n % 2 ? q[(n - 1) / 2] : Math.round((q[n / 2 - 1] + q[n / 2]) / 2); };
  const own = (refs) => { const r = {}; for (const h of ['earlier', 'later']) { const w = refs.filter((x) => half.get(x.ref.caseId) === h).map((x) => x.ms); r[h] = w.length >= a.params.minCases ? { orders: w.length, medianMs: med(w) } : null; } return r; };
  return { ok: true, halves, synthetic: v.synthetic, label: v.label, conformanceNote: CONFORMANCE_NOTE, ordering: v.ordering,
    overview: { orders: v.cases, events: v.events, variants: v.variants.length, casesWithSameMomentRepeat: v.casesWithSameMomentRepeat, mixedPrecisionCases: a.mixedPrecision.cases },
    paths: v.variants.map((x) => ({ cases: x.cases, share: x.share, steps: x.steps.map(count), caseIds: x.caseIds, drill: pathDrill(x.caseIds) })),
    waits: a.transitions.filter((t) => t.assessed).sort((p, q) => q.medianMs - p.medianMs).slice(0, top).map((t) => ({ from: t.fromActivities, to: t.toActivities, fromSteps: t.fromSteps, toSteps: t.toSteps, orders: t.cases, medianMs: t.medianMs, p90Ms: t.p90Ms, precision: t.precision, drill: waitDrill(t.waitRefs), ownHistory: own(t.waitRefs) })),
    params: { slowFactor: a.params.slowFactor, minCases: a.params.minCases }, bottlenecks: a.bottlenecks.map((b) => ({ from: b.fromActivities, to: b.toActivities, orders: b.cases, medianMs: b.medianMs, usualMs: b.usualMs, timesUsual: b.timesUsual, evidence: b.evidence })),
    repeats: a.rework.map((r) => ({ activity: r.activity, orders: r.cases, repeats: r.repeats, sameMomentRepeats: r.sameMomentRepeats, evidence: r.evidence, drill: repeatDrill(r.allRefs) })) };
}
