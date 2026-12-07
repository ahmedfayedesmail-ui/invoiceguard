// Object-centric process discovery, conformance and cross-type handoffs. Pure functions over the engine's own result.
//
// The difference that matters against a case-ID view: the graph is built per OBJECT TYPE from each object's own trace, so
// an Order, a Settlement and an Invoice are discovered separately instead of one case path being read as the process. Every
// figure carries its count and its sample size, and a pair seen once says so: one observation is not a discovered rule.
//
//   discoverObjectCentric(result) -> { objectTypes, crossType }
//   checkConformance(result, discovery) -> { objects, conforming, deviating, deviationCounts }
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const bump = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const toObj = (map) => {
  const out = {};
  for (const k of Array.from(map.keys()).sort(cmpStr)) out[k] = map.get(k);
  return out;
};

/** What a reader needs before reading any edge: whether the ordering in this graph exists in the data at all. */
function tieVerdictFor(edges) {
  const total = Object.keys(edges).length;
  const tied = Object.keys(edges).filter(function (k) {
    return edges[k].dependsOnTie;
  }).length;
  let statement;
  if (!total) statement = 'No edges: this type has no ordering to show.';
  else if (!tied) statement = 'Every ordering in this graph is carried by the timestamps; no edge rests on a tie.';
  else if (tied === total) statement = 'Every edge of this graph rests on ordering events the data does not order: rows that share one instant are sequenced by event id. The whole sequence shown is an artifact of that identifier, not evidence of process order.';
  else statement = tied + ' of ' + total + ' edges rest on a tie, where events sharing one instant are sequenced by event id; the other ' + (total - tied) + (total - tied === 1 ? ' is carried' : ' are carried') + ' by the timestamps.';
  return { edgesDependingOnTie: tied, tieVerdict: { edges: total, edgesDependingOnTie: tied, allEdgesDependOnTie: total > 0 && tied === total, statement: statement } };
}

/** Per object type: the directly-follows graph over that type's own objects, with start and end activities. */
export function discoverObjectCentric(result) {
  const byType = new Map();
  for (const trace of result.objectTraces) {
    const activities = trace.events.map((e) => e.activity);
    let t = byType.get(trace.type);
    if (!t) {
      t = { objects: 0, objectsWithEdges: 0, events: 0, edges: new Map(), starts: new Map(), ends: new Map(), activities: new Map(), ties: new Map(), tiePairs: 0, tieObjects: [] };
      byType.set(trace.type, t);
    }
    t.objects += 1;
    t.events += activities.length;
    if (!activities.length) continue;
    if (activities.length > 1) t.objectsWithEdges += 1;
    bump(t.starts, activities[0]);
    bump(t.ends, activities[activities.length - 1]);
    for (const a of activities) bump(t.activities, a);
    for (let i = 1; i < activities.length; i++) {
      const key = activities[i - 1] + ' -> ' + activities[i];
      bump(t.edges, key);
      /* Two events of one object at the very same moment have no order in the data. Something has to order them, and it is
         the event id, which is deterministic and arbitrary. An edge that exists only because of that tie is weaker than one
         that does not, so it is counted and marked rather than quietly trusted. */
      if (trace.events[i - 1].timestampMs === trace.events[i].timestampMs) {
        bump(t.ties, key);
        t.tiePairs += 1;
        if (t.tieObjects.indexOf(trace.objectKey) === -1) t.tieObjects.push(trace.objectKey);
      }
    }
  }
  const objectTypes = {};
  for (const type of Array.from(byType.keys()).sort(cmpStr)) {
    const t = byType.get(type);
    const edges = {};
    let single = 0;
    for (const [k, n] of Array.from(t.edges.entries()).sort((a, b) => cmpStr(a[0], b[0]))) {
      const [from, to] = k.split(' -> ');
      const ties = t.ties.get(k) || 0;
      edges[k] = { from: from, to: to, count: n, seenOnce: n === 1, dependsOnTie: ties > 0, tieCount: ties };
      if (n === 1) single += 1;
    }
    objectTypes[type] = {
      objects: t.objects,
      objectsWithEdges: t.objectsWithEdges,
      events: t.events,
      activities: toObj(t.activities),
      edges: edges,
      starts: toObj(t.starts),
      ends: toObj(t.ends),
      edgeCount: Object.keys(edges).length,
      edgesSeenOnce: single,
      ...tieVerdictFor(edges),
      ties: {
        pairs: t.tiePairs,
        objects: t.tieObjects.slice().sort(cmpStr),
        byEdge: toObj(t.ties),
        note: 'Events of one object at the very same moment have no order in the data. They are ordered by event id: deterministic, and arbitrary. An edge with dependsOnTie true exists only because of such a tie, so it rests on an identifier rather than on time.'
      }
    };
  }
  return { objectTypes: objectTypes, crossType: crossTypeHandoffs(result) };
}

/**
 * Cross-type handoffs: an event that holds objects of more than one type is where one type's process hands work to
 * another's. For each such event and each ordered pair of types in it, the edge records the activity that ended on the
 * first object and the activity that came next on the second, so "settlement closes, order ships next" is a measured edge
 * rather than a claim. fromType and toType carry the direction of the edge; pair is the unordered type pair, for grouping
 * only, so nothing has to be inferred from an activity name to know which way the edge runs.
 */
export function crossTypeHandoffs(result) {
  const traces = new Map(result.objectTraces.map((t) => [t.objectKey, t]));
  const edges = new Map();
  const sharedEvents = [];
  for (const trace of result.objectTraces) {
    for (let i = 0; i < trace.events.length; i++) {
      const ev = trace.events[i];
      if (ev.sharedWith.length === 0) continue;
      if (trace.events[i - 1] === undefined && i === 0) {
        /* only recorded once per event, below, from the trace whose key sorts first */
      }
      if (trace.objectKey !== [trace.objectKey, ...ev.sharedWith].sort(cmpStr)[0]) continue;
      sharedEvents.push(ev.eventId);
      const others = ev.sharedWith.map((k) => traces.get(k)).filter(Boolean);
      const partners = [{ key: trace.objectKey, type: trace.type, index: i }, ...others.map((o) => ({ key: o.objectKey, type: o.type, index: o.events.findIndex((e) => e.eventId === ev.eventId) }))];
      for (const a of partners) {
        for (const b of partners) {
          if (a.key === b.key || a.type === b.type) continue;
          const fromActivity = a.index > 0 ? traces.get(a.key).events[a.index - 1].activity : '(start)';
          const toActivity = b.index >= 0 && b.index + 1 < traces.get(b.key).events.length ? traces.get(b.key).events[b.index + 1].activity : '(end)';
          const pair = [a.type, b.type].sort(cmpStr).join(' | ');
          const key = a.type + ' -> ' + b.type + ' | ' + fromActivity + ' -> ' + toActivity + ' | via ' + ev.activity;
          const row = edges.get(key) || { fromType: a.type, toType: b.type, pair: pair, fromActivity: fromActivity, toActivity: toActivity, viaActivity: ev.activity, count: 0 };
          row.count += 1;
          edges.set(key, row);
        }
      }
    }
  }
  const out = Array.from(edges.keys()).sort(cmpStr).map((k) => {
    const row = edges.get(k);
    return { ...row, seenOnce: row.count === 1 };
  });
  return { sharedEvents: sharedEvents.length, edgeCount: out.length, edgesSeenOnce: out.filter((e) => e.seenOnce).length, edges: out };
}

/**
 * Conformance: replay every object's trace against its own type's discovered graph and say where it deviates. Three
 * deviations, each named: a transition the graph never observed, an activity the graph only ever reaches through another
 * one (so it was skipped here), and a start or end the type never showed.
 */
export function checkConformance(result, discovery) {
  const objects = [];
  const counts = { conforming: 0, not_allowed_transition: 0, skipped_activity: 0, unexpected_start: 0, unexpected_end: 0 };
  const index = new Map();
  for (const type of Object.keys(discovery.objectTypes)) {
    const t = discovery.objectTypes[type];
    const edges = Object.values(t.edges);
    index.set(type, {
      has: new Set(edges.map((e) => e.from + '\u0000' + e.to)),
      outs: new Set(edges.map((e) => e.from)),
      byFrom: new Map(),
      byTo: new Map(),
      starts: new Set(Object.keys(t.starts)),
      ends: new Set(Object.keys(t.ends))
    });
    const ix = index.get(type);
    for (const e of edges) {
      if (!ix.byFrom.has(e.from)) ix.byFrom.set(e.from, new Set());
      ix.byFrom.get(e.from).add(e.to);
      if (!ix.byTo.has(e.to)) ix.byTo.set(e.to, new Set());
      ix.byTo.get(e.to).add(e.from);
    }
  }
  for (const trace of result.objectTraces) {
    const activities = trace.events.map((e) => e.activity);
    const deviations = [];
    const ix = index.get(trace.type);
    if (!ix || activities.length === 0) {
      objects.push({ objectKey: trace.objectKey, type: trace.type, conforms: activities.length === 0, deviations: deviations });
      continue;
    }
    if (!ix.starts.has(activities[0])) deviations.push({ kind: 'unexpected_start', activity: activities[0], eventId: trace.events[0].eventId });
    const last = activities.length - 1;
    if (!ix.ends.has(activities[last])) deviations.push({ kind: 'unexpected_end', activity: activities[last], eventId: trace.events[last].eventId });
    for (let i = 1; i < activities.length; i++) {
      const a = activities[i - 1];
      const b = activities[i];
      if (ix.has.has(a + '\u0000' + b)) continue;
      const outs = ix.byFrom.get(a) || new Set();
      const ins = ix.byTo.get(b) || new Set();
      let bridged = false;
      for (const x of outs) if (ins.has(x)) bridged = true;
      deviations.push({ kind: bridged ? 'skipped_activity' : 'not_allowed_transition', from: a, to: b, eventId: trace.events[i].eventId });
    }
    for (const d of deviations) counts[d.kind] = (counts[d.kind] || 0) + 1;
    if (!deviations.length) counts.conforming += 1;
    objects.push({ objectKey: trace.objectKey, type: trace.type, conforms: deviations.length === 0, deviations: deviations });
  }
  objects.sort((a, b) => cmpStr(a.objectKey, b.objectKey));
  return { objects: objects, conforming: counts.conforming, deviating: objects.length - counts.conforming, deviationCounts: counts };
}
