// Process variant discovery. A case's path = its events ordered by time, events at the same moment grouped into one step (their order is not known, so it is not invented).
// A step is the sorted set of distinct activities at that moment; a variant is the sequence of steps. Repeated activities inside a step are counted per case (repeats) for later rework analysis.
import { validateLog } from './event-log.js';

export const STEP_JOIN = ' + ';
export const PATH_JOIN = ' > ';

/**
 * ORDER CONVENTION. The order of events inside one moment is unknown to the data. Events are sorted by time, then resource, then activity name, then row position
 * in the input. That is a stated convention, not a fact about the process. Nothing here ever uses arrival order alone, and a moment with more than one event is kept as a GROUP.
 */
export const ORDER_CONVENTION = 'The order within a same-moment group is unknown to the data; the convention applied is resource, then activity, then row index.';
const lt = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const byConvention = (a, b) => (a.e.timestamp - b.e.timestamp) || lt(a.e.actor ?? '', b.e.actor ?? '') || lt(a.e.activity, b.e.activity) || (a.i - b.i);
/** tracesOf(events) -> Map caseId -> { steps: string[][], events, groups, precisions }. A step is a same-moment group: its activities with repeats kept (A, A is two events), alphabetical so the step does not depend on who did it or on arrival. */
export function tracesOf(events) {
  const byCase = new Map();
  events.forEach((e, i) => { let a = byCase.get(e.caseId); if (!a) byCase.set(e.caseId, a = []); a.push({ e, i }); });
  const out = new Map();
  for (const [id, evs] of byCase) {
    const sorted = evs.slice().sort(byConvention).map((x) => x.e);
    const steps = []; let last = null; let groups = 0;
    for (const e of sorted) {
      if (e.timestamp !== last) { steps.push([]); last = e.timestamp; }
      steps[steps.length - 1].push(e.activity);
    }
    for (const st of steps) if (st.length > 1) groups++;
    out.set(id, { steps: steps.map((s) => [...s].sort(lt)), events: sorted, groups, precisions: new Set(sorted.map((e) => e.precision)) });
  }
  return out;
}

/**
 * discoverVariants(log) -> { ok, problems? } | { ok:true, synthetic, label, cases, events, variants:[{ id, path, steps, cases, share, caseIds, moneyByCurrency }] }
 * An invalid log is refused, never analysed. Variants are ordered by number of cases (most first), ties by path text.
 * Money per variant is kept per currency in cents; an event with no readable currency is counted in unknownCurrencyEvents, never added to another currency.
 */
// A repeat inside one same-moment step is shown as "A x2" (v1.1 B4), never hidden.
export function showStep(s) { const c = new Map(); for (const a of s) c.set(a, (c.get(a) || 0) + 1); return [...c].map(([a, k]) => (k > 1 ? a + ' x' + k : a)).join(STEP_JOIN); }
export function discoverVariants(log) {
  const v = validateLog(log);
  if (!v.ok) return { ok: false, problems: v.problems };
  const traces = tracesOf(log.events);
  const groups = new Map();
  for (const [caseId, t] of traces) {
    const path = t.steps.map(showStep).join(PATH_JOIN); const key = JSON.stringify(t.steps); // the key is the exact steps, so an activity name that contains the display separators can never merge two different paths
    let g = groups.get(key); if (!g) groups.set(key, g = { path, steps: t.steps, caseIds: [], money: {}, unknownCurrencyEvents: 0 });
    g.caseIds.push(caseId);
    for (const e of t.events) { if (e.currency === null) g.unknownCurrencyEvents++; else g.money[e.currency] = (g.money[e.currency] ?? 0) + e.amountCents; }
  }
  const total = traces.size;
  const variants = [...groups.values()].sort((a, b) => b.caseIds.length - a.caseIds.length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((g, i) => ({ id: 'V' + (i + 1), path: g.path, steps: g.steps, cases: g.caseIds.length, share: g.caseIds.length / total, caseIds: g.caseIds.sort(), moneyByCurrency: g.money, unknownCurrencyEvents: g.unknownCurrencyEvents }));
  const syn = log.meta.origin === 'synthetic';
  return { ok: true, synthetic: syn, label: syn ? log.meta.label : null, cases: total, events: log.events.length, variants, ordering: ORDER_CONVENTION, casesWithSameMomentRepeat: [...traces.values()].filter((t) => t.steps.some((st) => new Set(st).size < st.length)).length, sameMomentGroups: [...traces.values()].reduce((n, t) => n + t.groups, 0) };
}
