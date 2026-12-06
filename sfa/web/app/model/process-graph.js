// The process shape comes from the data. This module knows no stage name, no market and no process type:
// nodes, edges, variants, waits, loops, the entry point and the layout are all computed from an event log.
// One builder, so invoice approval and order fulfilment render through the same code and differ only in their numbers.
import { ORDER_CONVENTION } from '../../../src/process/variants.js';

export const NODE_W = 150, NODE_H = 54, GAP_X = 96, GAP_Y = 26;
export const OTHER_ID = '__other';

// The one metric a colour is allowed to mean, named with where its numbers come from. A colour never means two things.
export const METRIC = {
  id: 'caseShare',
  label: 'Share of cases',
  definition: 'the share of cases in the log that went through this step, or along this connection',
  denominator: 'every case in the imported event log',
  how: 'cases through the step / all cases in the log',
  source: 'the imported event log, counted case by case',
};

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * orderedCases(log or events) -> Map(caseId -> that case's events in the documented order)
 * The one implementation of the order convention. A case's event index has to mean the same thing in the graph, in a
 * finding's evidence and in the drill, so the order is computed here once and read everywhere else.
 * Ties are broken by time, then resource, then activity, then the position in the input, and never by arrival.
 */
export function orderedCases(logOrEvents) {
  const events = Array.isArray(logOrEvents) ? logOrEvents : (logOrEvents && logOrEvents.events) || [];
  const byCase = new Map();
  events.forEach((e, i) => { let a = byCase.get(e.caseId); if (!a) byCase.set(e.caseId, (a = [])); a.push({ e, i }); });
  const out = new Map();
  for (const [id, list] of byCase) {
    list.sort((x, y) => (x.e.timestamp - y.e.timestamp) || cmp(x.e.actor || '', y.e.actor || '') || cmp(x.e.activity, y.e.activity) || (x.i - y.i));
    out.set(id, list.map((x) => x.e));
  }
  return out;
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; if (!n) return null; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
const nearestRank = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.max(0, Math.ceil(p * s.length) - 1)] : null; };
const share = (n, total) => (total ? Math.round((n / total) * 1000) / 1000 : 0);

// One width scale for every edge in every process: the count decides the width, never the process type.
export function edgeWidth(cases, maxCases) {
  const top = Math.log(1 + Math.max(1, maxCases));
  return Math.round((1 + 5 * (Math.log(1 + Math.max(0, cases)) / top)) * 100) / 100;
}

/**
 * discoverProcess(log, { activityCut }) -> the process as the data describes it.
 * The activity cut keeps the busiest activities and merges the tail into one "Other (n)" node. A merged node carries a
 * count and no wait: the waits of the activities it groups are not comparable, so the number is suppressed and the reason
 * travels with the edge. Nothing is placed by hand and no name is known in advance.
 */
export function discoverProcess(log, opts = {}) {
  const events = Array.isArray(log && log.events) ? log.events : [];
  if (!events.length) return { ok: false, problems: ['the log has no events'] };
  const cut = Number.isFinite(opts.activityCut) && opts.activityCut > 0 ? Math.floor(opts.activityCut) : 8;

  // 1. Each case, in time order, ties broken by a stated convention and never by arrival.
  const seqs = orderedCases(events);
  const cases = seqs.size;

  // 2. Activities and the raw connections between them, with every wait kept so a median is a median of real waits.
  const act = new Map(), firstCases = new Map(), lastCases = new Map(), raw = new Map();
  for (const [, evs] of seqs) {
    const seen = new Set(), pos = new Map();
    evs.forEach((e, i) => {
      let a = act.get(e.activity); if (!a) act.set(e.activity, (a = { name: e.activity, cases: 0, events: 0, posSum: 0, posN: 0 }));
      a.events++; a.posSum += i; a.posN += 1;
      if (!seen.has(e.activity)) { a.cases++; seen.add(e.activity); }
      if (!pos.has(e.activity)) pos.set(e.activity, i);
      if (i === 0) firstCases.set(e.activity, (firstCases.get(e.activity) || 0) + 1);
      if (i === evs.length - 1) lastCases.set(e.activity, (lastCases.get(e.activity) || 0) + 1);
    });
    for (let i = 1; i < evs.length; i += 1) {
      const a = evs[i - 1], b = evs[i];
      const key = a.activity + '\u0000' + b.activity;
      let g = raw.get(key);
      if (!g) raw.set(key, (g = { from: a.activity, to: b.activity, cases: 0, waits: [], back: 0, sameMoment: 0, precision: new Set() }));
      g.cases += 1;
      if (pos.get(b.activity) < i) g.back += 1; // this activity already happened in this case: rework, drawn as a back edge
      const ms = b.timestamp - a.timestamp;
      g.waits.push(ms); if (ms === 0) g.sameMoment += 1;
      // toIndex is the position of the event that ended the wait in the case's own event list, so evidence can point at
      // an event the case actually has, not at a position inside a five-item preview.
      (g.refs || (g.refs = [])).push({ caseId: b.caseId, ms, toIndex: i });
      g.precision.add(a.precision === 'time' && b.precision === 'time' ? 'time' : 'day');
    }
  }

  // 3. The activity cut. Only the tail merges, and only when there is a tail worth merging.
  for (const a of act.values()) a.avgPos = a.posN ? a.posSum / a.posN : 0;
  // Ties are broken by where the activity sits in the cases, never by its name: an alphabetical tie-break would decide the
  // shape of the process from the alphabet, which is not evidence about the process.
  const ranked = [...act.values()].sort((a, b) => b.cases - a.cases || a.avgPos - b.avgPos || cmp(a.name, b.name));
  const entryActivity = [...act.values()].sort((a, b) => (firstCases.get(b.name) || 0) - (firstCases.get(a.name) || 0) || b.cases - a.cases || a.avgPos - b.avgPos)[0];
  const exitActivity = [...act.values()].sort((a, b) => (lastCases.get(b.name) || 0) - (lastCases.get(a.name) || 0) || b.cases - a.cases || a.avgPos - b.avgPos)[0];
  // The way in and the way out are always kept: a merged node cannot be an entry point or an end.
  const kept = new Set(ranked.slice(0, cut).map((a) => a.name));
  if (entryActivity) kept.add(entryActivity.name);
  if (exitActivity) kept.add(exitActivity.name);
  let mergedNames = ranked.filter((a) => !kept.has(a.name)).map((a) => a.name);
  if (mergedNames.length === 1) { kept.add(mergedNames[0]); mergedNames = []; }
  const nodeOf = (name) => (kept.has(name) ? name : OTHER_ID);

  const nodes = ranked.filter((a) => kept.has(a.name)).map((a) => ({
    id: a.name, label: a.name, kind: 'activity', cases: a.cases, events: a.events, share: share(a.cases, cases),
    firstCases: firstCases.get(a.name) || 0, layer: 0, isMerge: false, merged: null,
  }));
  if (mergedNames.length) {
    const m = new Set(mergedNames);
    let c = 0, ev = 0;
    for (const [, evs] of seqs) { const hit = evs.some((e) => m.has(e.activity)); if (hit) c += 1; }
    for (const name of mergedNames) ev += act.get(name).events;
    nodes.push({ id: OTHER_ID, label: 'Other (' + mergedNames.length + ')', kind: 'other', cases: c, events: ev, share: share(c, cases), firstCases: 0, layer: 0, isMerge: true, merged: mergedNames.slice() });
  }

  // 4. Connections between nodes, aggregated after the cut so the graph and the table read the same edges.
  const agg = new Map();
  const refs = new Map(); // edge key -> [{ caseId, ms }] for the waits that ended on it
  let internalMerged = 0;
  for (const g of raw.values()) {
    const f = nodeOf(g.from), t = nodeOf(g.to);
    if (f === OTHER_ID && t === OTHER_ID) { internalMerged += g.cases; continue; } // movement between two merged activities is not a connection the reader can use
    const key = f + '\u0000' + t;
    let e = agg.get(key);
    if (!e) agg.set(key, (e = { from: f, to: t, traversals: 0, caseSet: new Set(), waits: [], back: 0, sameMoment: 0, precision: new Set(), touchesMerge: false }));
    // Two different numbers, kept apart and named apart. A case is a case, however many times it crossed the connection;
    // a traversal is one crossing. Nothing here lets one wear the other's name.
    e.traversals += g.cases; for (const r of g.refs) e.caseSet.add(r.caseId);
    e.back += g.back; e.sameMoment += g.sameMoment; e.waits.push(...g.waits);
    if (!refs.has(key)) refs.set(key, []);
    refs.get(key).push(...g.refs);
    for (const p of g.precision) e.precision.add(p);
    if (f === OTHER_ID || t === OTHER_ID) e.touchesMerge = true;
  }
  // The width scale is fed by traversals, because the drawing is about volume: a connection crossed 957 times is a heavier
  // flow than one crossed 900 times, whatever the case counts are. This is the one consumer that wants crossings.
  const maxEdge = Math.max(1, ...[...agg.values()].map((e) => e.traversals));
  const edges = [...agg.values()].map((e) => {
    const isBack = e.from === e.to ? true : e.back * 2 > e.traversals;
    const singlePrecision = e.precision.size === 1;
    const waitShown = !e.touchesMerge && singlePrecision;
    const reason = e.touchesMerge
      ? 'No wait is shown here: this connection touches ' + (mergedNames.length ? 'Other (' + mergedNames.length + '), which groups ' + mergedNames.length + ' activities' : 'a merged step') + ' whose waits are not comparable, so none is shown.'
      : !singlePrecision ? 'No wait is shown here: one end of this connection is known only to the day, the other to the minute, and the two are never mixed.' : null;
    return {
      id: e.from + '->' + e.to, from: e.from, to: e.to, cases: e.caseSet.size, traversals: e.traversals, share: share(e.caseSet.size, cases),
      isBack, sameMoment: e.sameMoment, width: edgeWidth(e.traversals, maxEdge),
      medianMs: waitShown ? median(e.waits) : null, p90Ms: waitShown ? nearestRank(e.waits, 0.9) : null,
      waitsMs: waitShown ? e.waits.slice() : null, waitRefs: waitShown ? (refs.get(e.from + '\u0000' + e.to) || []).slice() : null,
      totalMs: waitShown ? e.waits.reduce((n, x) => n + x, 0) : null, meanMs: waitShown && e.waits.length ? Math.round(e.waits.reduce((n, x) => n + x, 0) / e.waits.length) : null,
      waitsMeasured: waitShown ? e.waits.length : 0,
      waitShown, waitReason: reason, precision: singlePrecision ? [...e.precision][0] : null,
    };
  }).sort((a, b) => b.cases - a.cases || b.traversals - a.traversals || cmp(a.id, b.id));

  // 5. Layers by longest path over the forward edges. A rework connection never decides a layer, so it cannot invert the flow.
  const layer = new Map(nodes.map((n) => [n.id, 0]));
  const forward = edges.filter((e) => !e.isBack && e.from !== e.to);
  for (let pass = 0; pass <= nodes.length; pass += 1) {
    let moved = false;
    for (const e of forward) { const want = (layer.get(e.from) || 0) + 1; if ((layer.get(e.to) || 0) < want) { layer.set(e.to, want); moved = true; } }
    if (!moved) break;
  }
  for (const n of nodes) n.layer = layer.get(n.id) || 0;

  // 6. Entry point and exits, both read off the cases.
  const entryNode = nodes.find((n) => n.id === (entryActivity && entryActivity.name)) || nodes.filter((n) => n.kind === 'activity').sort((a, b) => b.firstCases - a.firstCases || b.cases - a.cases)[0] || null;
  const outForward = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of forward) outForward.set(e.from, (outForward.get(e.from) || 0) + 1);
  const exits = nodes.filter((n) => !outForward.get(n.id)).map((n) => n.id);

  // 7. Variants: the distinct paths the cases actually took, most cases first.
  const vmap = new Map();
  for (const [, evs] of seqs) {
    const key = evs.map((e) => e.activity).join('\u0001');
    let v = vmap.get(key); if (!v) vmap.set(key, (v = { activities: evs.map((e) => e.activity), cases: 0 }));
    v.cases += 1;
  }
  const variants = [...vmap.values()].sort((a, b) => b.cases - a.cases || cmp(a.activities.join('>'), b.activities.join('>'))).map((v, i) => ({ id: 'V' + (i + 1), activities: v.activities, cases: v.cases, share: share(v.cases, cases) }));

  // 8. Which cases went through each node and each connection: the drill reads this, it never re-derives a set.
  const nodeCases = new Map(nodes.map((n) => [n.id, new Set()]));
  const edgeCases = new Map(edges.map((e) => [e.id, new Set()]));
  for (const [id, evs] of seqs) {
    for (const nid of new Set(evs.map((e) => nodeOf(e.activity)))) nodeCases.get(nid)?.add(id);
    for (let i = 1; i < evs.length; i += 1) edgeCases.get(nodeOf(evs[i - 1].activity) + '->' + nodeOf(evs[i].activity))?.add(id);
  }
  for (const n of nodes) n.caseIds = [...(nodeCases.get(n.id) || [])].sort();
  for (const e of edges) e.caseIds = [...(edgeCases.get(e.id) || [])].sort();

  // A loop counts the cases that went round it, never the crossings: one case round twice is one case.
  const loops = edges.filter((e) => e.isBack).map((e) => ({ id: e.id, from: e.from, to: e.to, cases: e.cases, traversals: e.traversals, share: e.share }));
  return {
    ok: true, cases, events: events.length, activities: act.size, ordering: ORDER_CONVENTION, metric: METRIC, log,
    caseEvents: seqs, // caseId -> its events in the documented order: the drill reads this, it never re-derives an order
    nodes, edges, variants, loops, entry: entryNode ? entryNode.id : null, exits,
    merge: { cut, kept: [...kept], merged: mergedNames, label: mergedNames.length ? 'Other (' + mergedNames.length + ')' : null },
    totals: {
      cases, events: events.length,
      activitiesInLog: act.size, activitiesShown: nodes.length,
      connections: edges.length, variants: variants.length, mergedInternalCases: internalMerged,
      loopCases: loops.reduce((n, l) => n + l.cases, 0),
    },
  };
}

/** Positions from the layers. Same layer: one row apart. Next layer: one column apart. Nothing is placed by hand. */
export function layoutProcess(graph, opts = {}) {
  const W = opts.nodeW || NODE_W, H = opts.nodeH || NODE_H, gx = opts.gapX || GAP_X, gy = opts.gapY || GAP_Y;
  const byLayer = new Map();
  for (const n of graph.nodes) { const l = n.layer || 0; if (!byLayer.has(l)) byLayer.set(l, []); byLayer.get(l).push(n); }
  const keys = [...byLayer.keys()].sort((a, b) => a - b);
  const preds = new Map(graph.nodes.map((n) => [n.id, []]));
  for (const e of graph.edges) if (!e.isBack && e.from !== e.to && preds.has(e.to)) preds.get(e.to).push(e.from);
  const row = new Map();
  for (const l of keys) {
    const ns = byLayer.get(l);
    for (const n of ns) {
      const rows = preds.get(n.id).map((p) => row.get(p)).filter((x) => x !== undefined);
      n._bary = rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : 0;
    }
    ns.sort((a, b) => a._bary - b._bary || b.cases - a.cases || cmp(a.label, b.label));
    ns.forEach((n, i) => row.set(n.id, i));
    for (const n of ns) delete n._bary;
  }
  const tallest = Math.max(1, ...keys.map((l) => byLayer.get(l).length));
  const height = tallest * (H + gy) - gy;
  const positions = new Map();
  keys.forEach((l, ci) => {
    const ns = byLayer.get(l);
    const top = (height - (ns.length * (H + gy) - gy)) / 2;
    ns.forEach((n, i) => positions.set(n.id, { x: ci * (W + gx), y: Math.round(top + i * (H + gy)), w: W, h: H }));
  });
  return { positions, width: keys.length ? (keys.length - 1) * (W + gx) + W : 0, height, layers: keys.map((l) => byLayer.get(l).map((n) => n.id)) };
}

export default discoverProcess;
