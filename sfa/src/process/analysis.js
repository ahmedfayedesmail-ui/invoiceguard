// Bottleneck and rework analysis over the event log (B2). Pure functions over a log that passed validateLog.
// Waiting time is measured between consecutive steps of one order. Steps are the same ones variant discovery uses (events at the same moment form one step).
// A wait measured between two moments that both have a time of day is in 'time' precision; if either has only a day it is in 'day' precision and is only good to about a day.
// The two kinds are never mixed in one comparison. Nothing here says money was lost: it says what the lines add up to and where the time goes.
import { validateLog } from './event-log.js';
import { tracesOf, showStep, STEP_JOIN, ORDER_CONVENTION } from './variants.js';

export const DEFAULTS = { minCases: 5, slowFactor: 3, evidenceCases: 5, mixedShare: 0.2 };
const DAY = 86400000;
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
const nearestRank = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.max(0, Math.ceil(p * s.length) - 1)]; };
// the activities of one step with how many times each happened, as data (a repeat count is never part of a name)
const counted = (st) => { const c = new Map(); for (const e of st) c.set(e.activity, (c.get(e.activity) || 0) + 1); return [...c].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)).map(([name, times]) => ({ name, times })); };
const ref = (e) => ({ caseId: e.caseId, file: e.source.file, line: e.source.line, settlementId: e.source.settlementId });

/**
 * analyzeProcess(log, opts) -> { ok:false, problems } | { ok:true, synthetic, label, params, cases, transitions, bottlenecks, rework }
 * transitions: one per (from step, to step, precision): { from, to, precision, cases, medianMs, p90Ms, maxMs, totalMs }
 * bottlenecks: transitions with at least minCases orders whose median wait is at least slowFactor times the median of all waits of the same precision, most waiting time first.
 * rework: an activity that happens at two or more events in one order, including twice at the same moment (contract v1.1 B4).
 */
export function analyzeProcess(log, opts = {}) {
  const v = validateLog(log); if (!v.ok) return { ok: false, problems: v.problems };
  const P = { ...DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, x]) => x !== undefined)) };
  for (const k of ['minCases', 'slowFactor', 'evidenceCases', 'mixedShare']) if (!(Number.isFinite(P[k]) && P[k] > 0)) P[k] = DEFAULTS[k];
  const traces = tracesOf(log.events);
  const T = new Map(); const rw = new Map(); let mixedCases = 0, mixedRefused = 0, groupsTotal = 0;
  for (const [caseId, t] of traces) {
    // group the sorted events into same-moment groups again, keeping the events, so each wait knows its two ends
    const steps = []; let last = null;
    for (const e of t.events) { if (e.timestamp !== last) { steps.push([]); last = e.timestamp; } steps[steps.length - 1].push(e); }
    const name = (st) => showStep(st.map((e) => e.activity).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))); // one formatter for the repeat notation (v1.1 B4)
    const precOf = (st) => (st.every((e) => e.precision === 'time') ? 'time' : st.every((e) => e.precision === 'day') ? 'day' : 'mixed');
    if (t.precisions.size > 1) mixedCases++;
    groupsTotal += t.groups;
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1], b = steps[i]; const pa = precOf(a), pb = precOf(b);
      // A wait is computed only between two moments of the same precision. A mixture is refused here, counted, never coarsened.
      if (pa !== pb || pa === 'mixed') { mixedRefused++; continue; }
      const prec = pa; const key = JSON.stringify([name(a), name(b), prec]); let g = T.get(key);
      if (!g) T.set(key, g = { from: name(a), to: name(b), fromActivities: [...new Set(a.map((e) => e.activity))].sort(), toActivities: [...new Set(b.map((e) => e.activity))].sort(), fromSteps: counted(a), toSteps: counted(b), precision: prec, waits: [], refs: [], groups: 0 });
      const ms = b[0].timestamp - a[0].timestamp; // every event of a moment has this same time, so the wait is measured from the moment, not from one event
      g.waits.push(ms); g.refs.push({ ms, ref: ref(b[0]) }); g.groups += (a.length > 1 ? 1 : 0) + (b.length > 1 ? 1 : 0);
    }
    // Rework: an activity that happens more than once in one case, including twice at the same moment (two events are two events).
    const seen = new Map(); // activity -> events in convention order
    for (const e of t.events) { let m = seen.get(e.activity); if (!m) seen.set(e.activity, m = []); m.push(e); }
    for (const [act, list] of seen) if (list.length >= 2) {
      const moments = new Set(list.map((e) => e.timestamp)).size; let r = rw.get(act); if (!r) rw.set(act, r = { activity: act, cases: 0, repeats: 0, money: {}, unknownCurrencyLines: 0, refs: [], sameMomentRepeats: 0 });
      const again = list.slice(1); r.cases++; r.repeats += again.length; r.sameMomentRepeats += list.length - moments; r.refs.push({ caseId, moments, occurrences: list.length, lines: again.map(ref) });
      for (const e of again) { if (e.currency === null) r.unknownCurrencyLines++; else r.money[e.currency] = (r.money[e.currency] ?? 0) + e.amountCents; }
    }
  }
  const transitions = [...T.values()].map((g) => ({ from: g.from, to: g.to, fromActivities: g.fromActivities, toActivities: g.toActivities, fromSteps: g.fromSteps, toSteps: g.toSteps, precision: g.precision, cases: g.waits.length, medianMs: median(g.waits), p90Ms: nearestRank(g.waits, 0.9), maxMs: Math.max(...g.waits), totalMs: g.waits.reduce((a, x) => a + x, 0), sameMomentGroups: g.groups, waitRefs: [...g.refs].sort((x, y) => (x.ref.caseId < y.ref.caseId ? -1 : x.ref.caseId > y.ref.caseId ? 1 : x.ref.line - y.ref.line)), _refs: g.refs }))
    .sort((a, b) => b.totalMs - a.totalMs || (a.from + a.to < b.from + b.to ? -1 : 1));
  // The usual wait is the median of EVERY wait of the same precision (each order counts once per wait), so a few rare slow steps cannot move it and one common step cannot hide itself.
  const base = {}; for (const prec of ['time', 'day']) { const all = transitions.filter((t) => t.precision === prec).flatMap((t) => T.get(JSON.stringify([t.from, t.to, prec])).waits); base[prec] = all.length >= P.minCases ? median(all) : null; }
  const grand = {}; for (const t of transitions) grand[t.precision] = (grand[t.precision] ?? 0) + t.totalMs;
  // A step can only be compared when enough orders went through it and there is a usual wait to compare against. 'assessed' says whether that was true, so a sentence never reassures about a step that could not be checked.
  for (const t of transitions) t.assessed = t.cases >= P.minCases && base[t.precision] !== null && base[t.precision] > 0;
  const bottlenecks = transitions.filter((t) => t.cases >= P.minCases && base[t.precision] !== null && base[t.precision] > 0 && t.medianMs >= P.slowFactor * base[t.precision])
    .sort((a, b) => b.totalMs - a.totalMs || (a.from + a.to < b.from + b.to ? -1 : 1))
    .map((t) => ({ from: t.from, to: t.to, fromActivities: t.fromActivities, toActivities: t.toActivities, precision: t.precision, cases: t.cases, medianMs: t.medianMs, p90Ms: t.p90Ms, usualMs: base[t.precision], timesUsual: t.medianMs / base[t.precision], shareOfWaiting: t.totalMs / grand[t.precision], evidence: [...t._refs].sort((a, b) => b.ms - a.ms || a.ref.line - b.ref.line).slice(0, P.evidenceCases).map((x) => ({ ...x.ref, waitMs: x.ms })) }));
  // MIXED: a step whose usual wait is normal, but where a real share of the orders waited far longer than usual. The orders look the same by step name, so
  // the median hides them and the file cannot say what makes them slow. Reported so the usual wait is not read as true for those orders. Not a bottleneck.
  const isBn = new Set(bottlenecks.map((b) => JSON.stringify([b.from, b.to, b.precision])));
  const mixed = transitions.filter((t) => t.cases >= P.minCases && base[t.precision] !== null && base[t.precision] > 0 && !isBn.has(JSON.stringify([t.from, t.to, t.precision]))).map((t) => {
    const slow = t._refs.filter((r) => r.ms >= P.slowFactor * base[t.precision]);
    return { t, slow };
  }).filter(({ t, slow }) => slow.length >= 2 && slow.length / t.cases >= P.mixedShare)
    .map(({ t, slow }) => ({ from: t.from, to: t.to, fromActivities: t.fromActivities, toActivities: t.toActivities, precision: t.precision, cases: t.cases, slowCases: slow.length, usualMs: base[t.precision], medianMs: t.medianMs, slowestMs: t.maxMs, evidence: [...slow].sort((a, b) => b.ms - a.ms || a.ref.line - b.ref.line).slice(0, P.evidenceCases).map((x) => ({ caseId: x.ref.caseId, file: x.ref.file, line: x.ref.line, settlementId: x.ref.settlementId, waitMs: x.ms })) }))
    .sort((a, b) => b.slowCases - a.slowCases || (a.from + a.to < b.from + b.to ? -1 : 1));
  const rework = [...rw.values()].sort((a, b) => b.cases - a.cases || (a.activity < b.activity ? -1 : 1)).map((r) => ({ activity: r.activity, cases: r.cases, repeats: r.repeats, moneyByCurrency: r.money, sameMomentRepeats: r.sameMomentRepeats, unknownCurrencyLines: r.unknownCurrencyLines, allRefs: r.refs.sort((a, b) => (a.caseId < b.caseId ? -1 : 1)), evidence: r.refs.slice(0, P.evidenceCases) }));
  const syn = log.meta.origin === 'synthetic';
  return { ok: true, synthetic: syn, label: syn ? log.meta.label : null, params: P, ordering: ORDER_CONVENTION, sameMomentGroups: groupsTotal, mixedPrecision: { cases: mixedCases, refusedWaits: mixedRefused, reason: mixedRefused ? 'A wait between a moment known to the minute and a moment known only to the day is not computed, because the two cannot be compared.' : null }, cases: traces.size, transitions: transitions.map(({ _refs, ...t }) => t), waitsChecked: transitions.filter((t) => t.assessed).length, bottlenecks, mixed, rework };
}
export const MS = { DAY };
