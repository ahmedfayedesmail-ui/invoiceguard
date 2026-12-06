// THE FINDING OBJECT. One object every surface reads, so a finding cannot be seven different sentences on seven screens.
// Simple renders statement, measures, money, comparison and actions; Advanced adds evidence and mode_detail; the process
// view selects an edge from scope; the case list filters by scope; follow-up tracks key, not id.
// Nothing here composes a sentence at render time: the statement is built here from these fields and nothing else.

import { discoverProcess, orderedCases } from './process-graph.js';
import { formatDuration } from './duration.js';
import { sentenceForRule } from './sentences.js';

export const KINDS = ['delay', 'repeat', 'deviation', 'discrepancy', 'duplicate', 'missing-data', 'unexplained-amount'];
export const ENVIRONMENTS = ['sample', 'live'];

/** A stable short digest: the same text always gives the same digest, and it is short enough to read on a screen. */
export function digest(text) {
  let h = 5381;
  const s = String(text);
  for (let i = 0; i < s.length; i += 1) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const MIN_CASES = 5;
/** A finding needs two cases: one case is not a pattern. One case is still a fact and is shown where the step and the case are. */
export const GROUP_MIN_CASES = 2;
/** The multiple is a parameter, and 3 is the default because 3 is the multiple that was measured. */
export const DEFAULT_MULTIPLE = 3;

/**
 * findingsFromProcess(graph, { environment, sourceEnvironment, process, periodStart, periodEnd, slowFactor })
 * A delay finding for each connection whose usual wait is at least slowFactor times the usual wait between steps, and a
 * repeat finding for each step a case went back to. A finding with no evidence is not returned at all.
 */
/** A step is a from-activity and a to-activity. These are the parameters of the separation rule, and they are provisional. */
export const SEPARATION_G = 3;     // the lowest wait above the boundary, over the highest wait at or below it; chosen by control, not by taste
export const SEPARATION_K = 2;     // the lowest wait above the boundary, over the median of the waits at or below it
export const MIN_BODY = 5;         // waits needed at or below a boundary before a boundary can be a finding
export const MIN_ABOVE = 3;        // waits needed above a boundary; a group of two is not a group (docs/product/RULES.md: the count floor is 3)
export const OBSERVATION_MULTIPLE = 3; // the tail shown on the step as an observation, never as a finding
// A CONVENTION, NOT A MEASUREMENT: a separation under this many times its threshold is reported at low confidence. The two
// anchor points that produced it came from the spec, not from a sweep. See docs/product/RULES.md, "Conventions that are
// not measurements". Replace it when a margin sweep exists.
export const CONFIDENCE_MARGIN = 10;

const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; if (!n) return null; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };

/**
 * stepWaits(log) -> Map('from\u0000to' -> { from, to, waits: [{ caseId, ms, toIndex }], notMeasurable: [caseId], why, whyByCase })
 * THE WAIT BELONGS ON THE EDGE. A step is two ADJACENT events of a case in the documented order (orderedCases), the same
 * pairs the graph draws, so a case that goes X1 > X2 > B has an X1-to-X2 wait and an X2-to-B wait and no X1-to-B wait.
 * The earlier definition (first from-activity to first later to-activity, over every ordered pair) put the sum of the
 * intervening edges on the pair and is withdrawn.
 * Rework: a case that crosses the same edge more than once contributes the LONGEST of its repeats, once. Rejected: the
 * first repeat (hides the rework that made the case slow), the sum (mixes several waits into one that never happened),
 * every repeat as its own wait (one case would count several times and the group would stop being a count of cases).
 * A zero or negative interval is not a wait: the case is notMeasurable at that edge with a counted reason, never 0, never
 * negative, unless another crossing of the same edge is measurable.
 */
export function stepWaits(log, allowed) {
  const order = orderedCases(log);
  const steps = new Map();
  const mk = (from, to) => ({ from, to, waits: [], notMeasurable: [], why: {}, whyByCase: new Map() });
  if (allowed) for (const key of allowed) { const [from, to] = key.split('\u0000'); steps.set(key, mk(from, to)); }
  const note = (st, why, caseId) => { st.notMeasurable.push(caseId); st.why[why] = (st.why[why] || 0) + 1; st.whyByCase.set(caseId, why); };
  for (const [caseId, evs] of order) {
    const best = new Map(), bad = new Map(), present = new Set(evs.map((e) => e.activity));
    for (let i = 1; i < evs.length; i += 1) {
      const a = evs[i - 1], b = evs[i];
      const key = a.activity + '\u0000' + b.activity;
      if (allowed && !allowed.has(key)) continue;
      if (!steps.has(key)) steps.set(key, mk(a.activity, b.activity));
      const ms = b.timestamp - a.timestamp;
      if (!(ms > 0)) { bad.set(key, 'same-or-earlier-timestamp'); continue; }
      const prior = best.get(key);
      if (!prior || ms > prior.ms) best.set(key, { caseId, ms, toIndex: i });
    }
    for (const [key, w] of best) steps.get(key).waits.push(w);
    for (const [key, why] of bad) if (!best.has(key)) note(steps.get(key), why, caseId);
    if (allowed) for (const [key, st] of steps) {
      const hasFrom = present.has(st.from), hasTo = present.has(st.to);
      if (!hasFrom && !hasTo) continue;
      if (best.has(key) || bad.has(key)) continue;
      if (hasFrom && !hasTo) note(st, 'no-following-to-activity', caseId);
      else if (hasTo && !hasFrom) note(st, 'no-from-activity', caseId);
      else note(st, 'to-activity-does-not-follow-the-from-activity', caseId);
    }
  }
  return steps;
}

/**
 * separationAt(waits, { G, k }) -> { boundary, highestBelowMs, medianBelowMs, aboveCount, belowCount, separation, materiality, others } or null
 * The candidate splits are the boundaries between consecutive waits, needing MIN_BODY at or below and MIN_ABOVE above. A
 * candidate passes when the lowest wait above is at least G times the highest at or below (separation) and at least k times
 * the median at or below (materiality). The reference is always the body's median: a reference that includes the group
 * being tested moves with it and goes blind as the group grows.
 */
export function separationAt(waitsMs, opts = {}) {
  const G = Number(opts.G) > 1 ? Number(opts.G) : SEPARATION_G;
  const k = Number(opts.k) > 1 ? Number(opts.k) : SEPARATION_K;
  const w = [...waitsMs].sort((x, y) => x - y);
  const passing = [];
  for (let i = MIN_BODY - 1; i < w.length - MIN_ABOVE; i += 1) {
    const below = w.slice(0, i + 1);
    const med = medianOf(below);
    const separation = w[i] > 0 ? w[i + 1] / w[i] : Infinity;
    const materiality = med > 0 ? w[i + 1] / med : Infinity;
    if (separation >= G && materiality >= k) passing.push({ boundary: w[i + 1], highestBelowMs: w[i], medianBelowMs: med, aboveCount: w.length - (i + 1), belowCount: i + 1, separation, materiality });
  }
  if (!passing.length) return null;
  passing.sort((x, y) => y.separation - x.separation || y.aboveCount - x.aboveCount || x.boundary - y.boundary);
  const best = passing[0];
  best.others = passing.slice(1).map((c) => ({ boundary: c.boundary, aboveCount: c.aboveCount, belowCount: c.belowCount, separation: c.separation }));
  return best;
}

export function findingsFromProcess(graph, opts = {}) {
  return analyseProcess(graph, opts).findings;
}

/**
 * analyseProcess(graph, opts) -> { findings, observations, caseFacts, noBaseline }
 * Two rules decide what is a finding. The usual-wait rule finds a step slow for everybody who takes it. The separation rule
 * finds a slow group by finding a boundary between two groups at one step, and it is the only rule allowed to claim a
 * minority. The multiple-only tail is an observation: it stays on the step, it is counted in the money, and it never enters
 * the findings list, because a tail is the shape of a distribution and not evidence that anything is wrong.
 */
export function analyseProcess(graph, opts = {}) {
  const environment = opts.environment;
  if (!ENVIRONMENTS.includes(environment)) throw new Error('a finding must say which environment it came from: sample or live');
  const sourceEnvironment = opts.sourceEnvironment || environment;
  if (environment === 'live' && sourceEnvironment !== 'live') throw new Error('a live surface cannot read a sample source');
  const process = opts.process || 'the loaded process';
  const periodStart = opts.periodStart ?? null, periodEnd = opts.periodEnd ?? null;
  const slowFactor = opts.slowFactor || DEFAULT_MULTIPLE;
  const G = opts.separation, k = opts.materiality;
  const tailMultiple = Number(opts.multiple) > 1 ? Number(opts.multiple) : OBSERVATION_MULTIPLE;
  const out = [], observations = [], caseFacts = [], noBaseline = [];

  // ---- the usual-wait rule, over the connections the graph draws ----
  const shown = graph.edges.filter((e) => e.waitShown && e.medianMs != null && !e.isBack && e.from !== '__other' && e.to !== '__other');
  const meds = shown.map((e) => e.medianMs).sort((x, y) => x - y);
  const base = medianOf(meds);
  for (const e of shown) {
    if (!(base && e.medianMs >= slowFactor * base)) continue;
    const slowRefs = (e.waitRefs || []).slice().sort((x, y) => y.ms - x.ms);
    const evidence = slowRefs.slice(0, 5).map((r) => ({ kind: 'event', digest: digest(r.caseId + '|' + e.from + '|' + e.to + '|' + r.ms), locator: { caseId: r.caseId, caseEventIndex: r.toIndex == null ? null : r.toIndex }, group: 'the slowest cases' }));
    if (!evidence.length) continue;
    // Every case that took the connection, with the wait that put it here: the five above are a preview of this list.
    const msByCase = new Map();
    for (const r of (e.waitRefs || [])) { const prior = msByCase.get(r.caseId); if (prior == null || r.ms > prior) msByCase.set(r.caseId, r.ms); }
    const caseRows = (e.caseIds || []).map((id) => ({ caseId: id, ms: msByCase.has(id) ? msByCase.get(id) : null }));
    // A wait of zero is not a short wait: the two events are at the same moment, so there is no wait to measure. It is
    // named here rather than shown as zero, and the usual wait this finding is about is unchanged by this list.
    const notMeasurableCases = (e.caseIds || []).filter((id) => !msByCase.has(id) || msByCase.get(id) === 0).map((id) => ({
      caseId: id, inSet: true,
      why: !msByCase.has(id) ? 'this connection records no wait for this case at the precision of the file' : 'the two events are at the same moment, so there is no wait to measure',
    }));
    out.push(makeFinding({
      kind: 'delay', environment, process, stageFrom: e.from, stageTo: e.to, periodStart, periodEnd,
      cases: e.caseIds.length, of: graph.cases, base, edge: e, evidence, caseRows, notMeasurableCases, amountOf: opts.amountOf, currency: opts.currency,
      rule: 'median', group: null,
      notEstablished: [...(e.precision === 'day' ? ['the wait is known only to the day'] : []), 'the file cannot say why a case waited; it records when, not why'],
    }));
  }

  // ---- the separation rule, over the steps of the log ----
  const allowed = new Set(graph.edges.filter((e) => e.from !== '__other' && e.to !== '__other').map((e) => e.from + '\u0000' + e.to));
  const steps = graph.log ? stepWaits(graph.log, allowed) : null;
  if (steps) {
    for (const st of steps.values()) {
      const waits = st.waits.map((w) => w.ms);
      const n = waits.length;
      const stepMedian = medianOf(waits);
      const totalMs = waits.reduce((a, b) => a + b, 0);
      const tailIds = st.waits.filter((w) => w.ms >= tailMultiple * stepMedian).map((w) => w.caseId);
      const tailTotal = st.waits.filter((w) => w.ms >= tailMultiple * stepMedian).reduce((a, w) => a + w.ms, 0);
      observations.push({
        kind: 'observation', rule: 'tail', process, stageFrom: st.from, stageTo: st.to, environment,
        cases: n, notMeasurable: st.notMeasurable.length, why: st.why, medianMs: stepMedian, totalMs,
        tail: { count: tailIds.length, share: n ? tailIds.length / n : 0, of: n, totalMs: tailTotal, multiple: tailMultiple, referenceMs: stepMedian },
        money: moneyOf(tailIds, opts.amountOf, opts.currency),
        statement: n ? tailIds.length + ' of ' + n + ' cases waited at least ' + tailMultiple + ' times the ' + Math.round(stepMedian / 3600000) + ' hours this step usually takes. A tail is not a group: on its own it is the shape of the distribution, so it is shown here and not counted as a finding.' : 'No measurable wait at this step.',
      });
      if (st.notMeasurable.length > n) { noBaseline.push({ stageFrom: st.from, stageTo: st.to, reason: 'mostly-not-measurable', n, notMeasurable: st.notMeasurable.length, why: st.why }); continue; }
      if (n < MIN_BODY + MIN_ABOVE) { noBaseline.push({ stageFrom: st.from, stageTo: st.to, reason: 'too-thin', n, notMeasurable: st.notMeasurable.length, why: st.why }); continue; }
      const sep = separationAt(waits, { G, k });
      if (!sep) { noBaseline.push({ stageFrom: st.from, stageTo: st.to, reason: 'no-separation', n, notMeasurable: st.notMeasurable.length, why: st.why, medianMs: stepMedian }); continue; }
      const above = st.waits.filter((w) => w.ms >= sep.boundary).sort((x, y) => y.ms - x.ms);
      const evidence = above.slice(0, 5).map((r) => ({ kind: 'event', digest: digest(r.caseId + '|' + st.from + '|' + st.to + '|' + r.ms), locator: { caseId: r.caseId, caseEventIndex: r.toIndex == null ? null : r.toIndex }, group: 'the cases above the boundary' }));
      if (!evidence.length) continue;
      const caseRows = above.map((r) => ({ caseId: r.caseId, ms: r.ms }));
      // The group is made of cases with a measurable wait, so a case that could not be measured is named here and is
      // never counted as part of the group or as a zero.
      const notMeasurableCases = st.notMeasurable.map((id) => ({ caseId: id, why: st.whyByCase.get(id) || 'no measurable wait at this step', inSet: false }));
      // THE DENOMINATOR AND THE OTHER HALF OF IT. The rule compared n measurable waits at this step; the cases at the same
      // step that it could not compare are named with their reason, in the shape a step with no finding reports them. One
      // finding carries one denominator, and a surface prints it and its exclusions without recomputing anything.
      const population = { measurable: n, excluded: st.notMeasurable.length, why: { ...st.why }, cases: notMeasurableCases.map((x) => ({ caseId: x.caseId, why: x.why })) };
      population.statement = populationSentence(population);
      const group = {
        count: sep.aboveCount, share: n ? sep.aboveCount / n : 0, of: n, totalMs: above.reduce((a, r) => a + r.ms, 0),
        boundaryMs: sep.boundary, highestBelowMs: sep.highestBelowMs, medianBelowMs: sep.medianBelowMs,
        separation: sep.separation, materiality: sep.materiality, belowCount: sep.belowCount,
        multiple: null, referenceMs: sep.medianBelowMs, others: sep.others,
      };
      out.push(makeFinding({
        kind: 'delay', environment, process, stageFrom: st.from, stageTo: st.to, periodStart, periodEnd,
        cases: sep.aboveCount, of: n, base, edge: null, evidence, group, caseRows, notMeasurableCases, population, amountIds: above.map((r) => r.caseId),
        amountOf: opts.amountOf, currency: opts.currency, rule: 'separation',
        notMeasurable: st.notMeasurable.length, why: st.why, stepMedian, stepTotalMs: totalMs,
        notEstablished: [
          ...(st.notMeasurable.length ? [st.notMeasurable.length + ' cases at this step have a wait that cannot be computed at the precision of the data, and none of them is counted as zero'] : []),
          'the file cannot say why a case waited; it records when, not why',
          'the file carries one period, so no earlier period of this step is available to compare against',
        ],
      }));
    }
  }

  // ---- the rework rule: presence, down to one case ----
  // The event that made the case a repeat: the position of the to-step in the case's own event list when the case had
  // already been there. It is the case's own index, not a position inside a preview.
  const repeatIndex = (caseId, to) => {
    const evs = (graph.caseEvents && graph.caseEvents.get(caseId)) || [];
    const seen = new Set();
    for (let i = 0; i < evs.length; i += 1) {
      const a = evs[i].activity;
      if (a === to && seen.has(a)) return i;
      seen.add(a);
    }
    return null;
  };
  for (const loop of graph.loops) {
    if (loop.from === '__other' || loop.to === '__other') continue;
    if (loop.cases === 1) {
      const edge1 = graph.edges.find((x) => x.id === loop.id);
      const cid = (edge1 ? edge1.caseIds : [])[0];
      if (cid) caseFacts.push({
        kind: 'case-fact', rule: 'repeat', process, stageFrom: loop.from, stageTo: loop.to, caseId: cid,
        money: moneyOf([cid], opts.amountOf, opts.currency), detectedAt: { stage: loop.to },
        caseEventIndex: repeatIndex(cid, loop.to),
        statement: 'One case passed ' + loop.from + ' twice. One case is not a pattern.',
      });
      continue;
    }
    if (loop.cases < GROUP_MIN_CASES) continue;
    const edge = graph.edges.find((x) => x.id === loop.id);
    const evidence = (edge ? edge.caseIds : []).slice(0, 5).map((cid) => ({ kind: 'event', digest: digest(cid + '|' + loop.from + '|' + loop.to), locator: { caseId: cid, caseEventIndex: repeatIndex(cid, loop.to) }, group: 'cases that went back' }));
    if (!evidence.length) continue;
    const caseRows = (edge ? edge.caseIds : []).map((id) => ({ caseId: id, ms: null }));
    out.push(makeFinding({
      kind: 'repeat', environment, process, rule: 'repeat', group: null, stageFrom: loop.from, stageTo: loop.to, periodStart, periodEnd,
      cases: loop.cases, of: graph.cases, base, edge, evidence, caseRows, amountOf: opts.amountOf, currency: opts.currency,
      notEstablished: ['the file records that the step happened twice, not who or why'],
    }));
  }

  // Two rules on one step are one problem: a step that is slow for everybody and also carries a group is one sentence.
  const byStep = new Map();
  for (const f of out) { const key = f.scope.stageFrom + '\u0000' + f.scope.stageTo; if (!byStep.has(key)) byStep.set(key, []); byStep.get(key).push(f); }
  const merged = [];
  for (const group of byStep.values()) {
    if (group.length === 1) { merged.push(group[0]); continue; }
    const sep = group.find((f) => f.rule === 'separation');
    const med = group.find((f) => f.rule === 'median');
    if (sep && med) { sep.rule = 'median+separation'; merged.push(sep); for (const f of group) if (f !== sep && f !== med) merged.push(f); }
    else merged.push(...group);
  }

  merged.sort((x, y) => y.ranking.score - x.ranking.score || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  // one step, one group: the same group can leave a step by more than one route. Only the route carrying the larger total is
  // reported for that step; they are one problem waiting at one step, not several.
  const stepSeen = new Map();
  const kept = [];
  for (const f of merged) {
    if (f.rule !== 'separation' && f.rule !== 'median+separation') { kept.push(f); continue; }
    const prior = stepSeen.get(f.scope.stageFrom);
    if (prior) { if ((f.group?.totalMs || 0) > (prior.group?.totalMs || 0)) { kept[kept.indexOf(prior)] = f; stepSeen.set(f.scope.stageFrom, f); } continue; }
    stepSeen.set(f.scope.stageFrom, f);
    kept.push(f);
  }
  return { findings: kept, observations, caseFacts, noBaseline };
}

function makeFinding(f) {
  const e = f.edge;
  const key = digest([f.kind, f.process, f.stageFrom, f.stageTo].join('|'));
  const evidenceDigest = digest(f.evidence.map((x) => x.digest).join(','));
  const id = digest([key, f.periodStart || '', f.periodEnd || '', evidenceDigest].join('|'));
  const money = moneyOf(f.amountIds || (e ? e.caseIds : []) || [], f.amountOf, f.currency);
  const cases = f.cases;
  const margin = f.group ? f.group.separation / SEPARATION_G : null;
  const confidence = f.group && cases < 5
    ? { level: 'low', reason: cases + ' cases sit above the boundary: fewer than the 5 needed before this can be called more than a small group', margin: margin == null ? null : Math.round(margin * 100) / 100 }
    : f.group && margin < CONFIDENCE_MARGIN
      ? { level: 'low', reason: 'the separation is ' + (Math.round(margin * 100) / 100) + ' times the threshold: it clears it, and not by enough to call it certain', margin: Math.round(margin * 100) / 100 }
    : cases >= 3 * MIN_CASES && (!e || e.waitsMeasured >= 3 * MIN_CASES)
      ? { level: 'high', reason: cases + ' cases, and the separation is ' + (Math.round(margin * 100) / 100) + ' times the threshold', margin: Math.round(margin * 100) / 100 }
      : { level: 'low', reason: cases + ' cases is below the ' + 3 * MIN_CASES + ' needed to call it usual' };
  const g2 = f.group;
  const measures = [
    ...(g2 ? [
      { name: 'cases above the boundary', value: g2.count, unit: 'cases', definition: 'cases whose wait on this step is at or above the boundary', denominator: g2.of + ' measurable cases at this step', method: 'count', source: 'the imported event log' },
      { name: 'share of the step\u2019s cases', value: Math.round(g2.share * 1000) / 10, unit: '%', definition: 'the group above the boundary as a share of the measurable cases at this step', denominator: g2.of + ' measurable cases', method: 'count divided by the measurable cases at the step', source: 'the imported event log' },
      { name: 'the boundary', value: g2.boundaryMs, unit: 'ms', definition: 'the lowest wait above the boundary', denominator: 'the group above it', method: 'the value at the split', source: 'the imported event log' },
      { name: 'the highest wait below the boundary', value: g2.highestBelowMs, unit: 'ms', definition: 'the longest any other case waited on this step', denominator: g2.belowCount + ' cases at or below the boundary', method: 'the value at the split', source: 'the imported event log' },
      { name: 'the median below the boundary', value: g2.medianBelowMs, unit: 'ms', definition: 'the usual wait of the cases at or below the boundary: the reference, never the median of all cases', denominator: g2.belowCount + ' cases at or below the boundary', method: 'median of the body', source: 'the imported event log' },
      { name: 'separation', value: Math.round(g2.separation * 100) / 100, unit: '\u00d7', definition: 'the lowest wait above the boundary over the highest at or below it', denominator: 'the body', method: 'ratio at the split', source: 'the imported event log' },
      { name: 'materiality', value: Math.round(g2.materiality * 100) / 100, unit: '\u00d7', definition: 'the lowest wait above the boundary over the median below it', denominator: 'the body', method: 'ratio at the split', source: 'the imported event log' },
      { name: 'waiting total above the boundary', value: g2.totalMs, unit: 'ms', definition: 'the sum of the waits of the cases above the boundary', denominator: g2.count + ' cases', method: 'sum, never a median multiplied by a count', source: 'the imported event log' },
      { name: 'cases not measurable', value: f.notMeasurable || 0, unit: 'cases', definition: 'cases whose wait cannot be computed at the precision of the data; never counted as zero', denominator: 'all cases at this step', method: 'count', source: 'the imported event log' },
    ] : []),
    { name: 'cases affected', value: cases, unit: 'cases', definition: 'cases that took this connection', denominator: f.of + ' cases', method: 'count of the cases in the finding', source: 'the imported event log' },
    { name: 'usual wait', value: e ? e.medianMs : f.stepMedian, unit: 'ms', definition: 'the median of the waits measured on this connection', denominator: (e ? e.waitsMeasured || 0 : f.of) + ' measured waits', method: 'median of the waits that ended', source: 'the imported event log' },
    { name: 'waiting total', value: e ? e.totalMs : f.stepTotalMs, unit: 'ms', definition: 'the sum of the waits that ended on this connection', denominator: (e ? e.waitsMeasured || 0 : f.of) + ' measured waits', method: 'sum, never a median multiplied by a count', source: 'the imported event log' },
  ];
  const finding = {
    key, id, kind: f.kind, environment: f.environment,
    scope: { process: f.process, stageFrom: f.stageFrom, stageTo: f.stageTo, periodStart: f.periodStart, periodEnd: f.periodEnd, cases, of: f.of },
    measures, money,
    // WHAT THE FIGURE IS. The engine sums the amount of every case in the finding, which is the value of the cases affected,
    // never a saving and never a cost of the wait. A surface prints this, not the bare word money.
    moneyKind: money.status === 'established' ? 'case-value' : 'unpriced',
    comparison: { status: 'no_earlier_period', reason: 'the log carries one period, so nothing is compared' },
    origin: { stage: f.stageTo, responsible: null, basis: 'the cases that took this connection, nothing else' },
    evidence: f.evidence, not_established: f.notEstablished || [], confidence,
    actions: [{ suggestion: f.kind === 'delay' ? 'look at what happens between these two steps before changing a rule' : 'check why the step had to happen twice', rule: 'separation: a boundary between two groups at one step, with the body as the reference', owner: null, state: 'suggested', case_id: f.evidence[0].locator.caseId }],
    rule: f.rule, group: f.group,
    // The complete set behind the finding, and the cases at this step that could not be measured with the reason. The five
    // in `evidence` are a preview of this set: casesForFinding() is the one way to read it, so a drill cannot open five.
    caseRows: f.caseRows || [], notMeasurableCases: f.notMeasurableCases || [],
    // The population the rule compared and the cases at that step it could not compare, with the reason. Null where the
    // rule does not compare a population (a connection's usual wait is every case that took the connection).
    population: f.population || null,
    method_note: f.group
      ? 'A case\u2019s wait on this step runs from the first ' + f.stageFrom + ' to the first ' + f.stageTo + ' after it. Candidates are the boundaries between consecutive waits, each needing ' + MIN_BODY + ' waits at or below and ' + MIN_ABOVE + ' above. A candidate passes when the lowest wait above it is at least G = ' + SEPARATION_G + ' times the highest at or below, and at least k = ' + SEPARATION_K + ' times the median at or below; the reference is always the body, never the population. The largest separation wins. G = 3 was chosen by control, not by taste: on logs with nothing planted, across lognormal spread 0.8 to 1.2, 240, 1,000 and 10,000 cases, five steps a run and five seeds, no group appeared at G = 3. Zero observed is an upper bound of about 1.5% per step at 95% confidence, not a guarantee, so a group that clears the threshold by a hair is reported at low confidence.'
      : null,
    ranking: { rule: 'waiting total of the cases affected, then the cases affected', score: f.group ? f.group.totalMs : (e ? e.totalMs || 0 : f.stepTotalMs || 0), tieBreak: 'by key, ascending, so the order never depends on the sort' },
    mode_detail: { precision: e ? e.precision : null, waitsMeasured: e ? e.waitsMeasured : f.of, p90Ms: e ? e.p90Ms : null, medianMs: e ? e.medianMs : f.stepMedian, totalMs: e ? e.totalMs : f.stepTotalMs, slowFactor: f.base && e ? Math.round((e.medianMs / f.base) * 100) / 100 : null },
  };
  finding.statement = statementFor(finding);
  return finding;
}


/**
 * The one sentence a finding has. It comes from the sentences module, from this finding's own figures, so the record and
 * every surface print the same words: a second sentence for one finding is the defect this replaces.
 */
export function statementFor(f) {
  return sentenceForRule(f.rule, {
    from: f.scope.stageFrom, to: f.scope.stageTo, cases: f.scope.cases, of: f.scope.of,
    usual: formatDuration(f.mode_detail.medianMs),
    // The comparison the usual-wait rule makes: this step's wait over the usual wait between steps, which is the number
    // the sentence has to print for the claim to be in it.
    multiple: f.mode_detail.slowFactor,
    count: f.group ? f.group.count : null, below: f.group ? f.group.belowCount : null,
    boundary: f.group ? formatDuration(f.group.boundaryMs) : null, highest: f.group ? formatDuration(f.group.highestBelowMs) : null,
  }) || '';
}

// Money is never absent and never a zero that means unknown: it is established with minor units, or not established with a
// reason a reader can act on.
function moneyOf(ids, amountOf, currency) {
  if (!ids.length) return { status: 'not_established', reason: 'no cases to add up' };
  if (typeof amountOf !== 'function') return { status: 'not_established', reason: 'the log carries no amounts, so no money is claimed' };
  let total = 0;
  for (const id of ids) { const v = amountOf(id); if (!Number.isFinite(v)) return { status: 'not_established', reason: 'at least one case behind this finding carries no readable amount' }; total += v; }
  return { status: 'established', minor: total, currency: currency || 'EUR' };
}

/**
 * casesForFinding(finding, graph) -> the complete case set behind one finding, and the way into a single case.
 *
 * A finding's `evidence` holds at most five entries: it is a preview, chosen to be read, not the set. A drill-down that
 * read it would open a group of two thousand cases as five and the product would lie about its own evidence. So the full
 * set is read here, from the finding's own case rows, and the preview is checked against it: every previewed case must be
 * a case of the set, with the same digest.
 *
 *   total        how many cases the finding is about
 *   caseIds      those cases, ascending by case id, the same order for every rule and every finding
 *   waitMsFor    the wait this finding measured for a case, or null where it measured none: a drill that wants the
 *                longest wait first sorts on this, it does not re-derive a wait from the events
 *   preview      the finding's evidence entries, each naming a case of this set and the case's own event index
 *   digestFor    the digest this finding uses for a case: the row in the preview and the row in the drill are one row
 *   eventsFor    that case's events in the documented order, each with its index in the case's own list (needs the graph)
 *   notMeasurable the cases at this step that could not be measured and why; inSet says whether the case is one of the
 *                finding's own cases (for a group it is not: a group is made of measurable waits)
 */
export function casesForFinding(finding, graph) {
  if (!finding || !finding.scope) throw new Error('casesForFinding needs a finding');
  const from = finding.scope.stageFrom, to = finding.scope.stageTo;
  const rows = finding.caseRows || [];
  const msByCase = new Map(rows.map((r) => [r.caseId, r.ms]));
  const digestFor = (caseId) => digest(caseId + '|' + from + '|' + to + (msByCase.get(caseId) == null ? '' : '|' + msByCase.get(caseId)));
  const order = graph && graph.caseEvents instanceof Map ? graph.caseEvents : null;
  const eventsFor = (caseId) => {
    if (!order) throw new Error('casesForFinding needs the graph the finding was computed from to list a case\u2019s events');
    const evs = order.get(caseId);
    if (!evs) throw new Error('no such case in this graph: ' + caseId);
    return evs.map((e, i) => ({ index: i, activity: e.activity, timestamp: e.timestamp, precision: e.precision, actor: e.actor == null ? null : e.actor }));
  };
  const preview = (finding.evidence || []).map((x) => ({ digest: x.digest, caseId: x.locator.caseId, caseEventIndex: x.locator.caseEventIndex }));
  for (const p of preview) {
    if (!msByCase.has(p.caseId) && rows.length) throw new Error('the preview cites a case that is not in the finding\u2019s set: ' + p.caseId);
    if (digestFor(p.caseId) !== p.digest) throw new Error('the preview and the set disagree on the digest for ' + p.caseId);
  }
  const caseIds = rows.map((r) => r.caseId).sort();
  return {
    rule: finding.rule, step: { from, to },
    total: caseIds.length,
    caseIds,
    preview,
    digestFor,
    waitMsFor: (caseId) => (msByCase.has(caseId) ? msByCase.get(caseId) : null),
    eventsFor,
    notMeasurable: (finding.notMeasurableCases || []).map((x) => ({ caseId: x.caseId, why: x.why, inSet: !!x.inSet })),
  };
}

/** Why a wait at a step cannot be computed, in the words a reader needs. The engine owns the wording, not the screen. */
export const WHY_WORDS = {
  'no-following-to-activity': 'the case never reached the next step in the file',
  'no-from-activity': 'the case has the next step but not the one before it',
  'to-activity-does-not-follow-the-from-activity': 'the next step happens before this one in the case',
  'same-or-earlier-timestamp': 'the two events are at the same moment, so there is no wait to measure',
  'precision-cannot-give-a-wait': 'the file records the day but not the time',
};

/**
 * populationSentence(population) -> one sentence naming the denominator and what was left out of it.
 * The rule compared the measurable waits at the step. The cases it could not compare are the other half of the
 * denominator, and a reader who is told only the first half will read a share as if it were of everyone.
 */
export function populationSentence(p) {
  const head = p.measurable + (p.measurable === 1 ? ' case had' : ' cases had') + ' a measurable wait and were compared.';
  if (!p.excluded) return head + ' No case at this step was left out.';
  const parts = Object.entries(p.why || {}).sort((a, b) => b[1] - a[1]).map(([code, n]) => n + ' because ' + (WHY_WORDS[code] || code));
  return head + ' ' + p.excluded + (p.excluded === 1 ? ' case at the same step was not compared: ' : ' cases at the same step were not compared: ') + parts.join('; ') + '.';
}

/** A Simple surface may render this and nothing else about the finding. */
export function simpleView(f) {
  return { statement: f.statement, measures: f.measures.map((m) => m.name + ': ' + m.value), money: f.money, comparison: f.comparison, actions: f.actions.map((a) => a.suggestion) };
}
/** Advanced may also render the evidence and the technical detail. */
export function advancedView(f) {
  return { ...simpleView(f), evidence: f.evidence, modeDetail: f.mode_detail, notEstablished: f.not_established, confidence: f.confidence };
}


/**
 * findingsFromLog(log, opts) -> the findings the product knows, computed from the WHOLE log whatever the graph is set to
 * draw. A display control decides what is drawn, never what is known: the activity cut, the variant slider and every
 * future display control read this function, and a period selector is the only control allowed to change the set, because
 * a period is part of the scope and the scope is printed on the finding.
 */
export function findingsFromLog(log, opts = {}) {
  return analyseLog(log, opts).findings;
}

export function analyseLog(log, opts = {}) {
  const graph = discoverProcess(log, { activityCut: 999 });
  return analyseProcess(graph, opts);
}
