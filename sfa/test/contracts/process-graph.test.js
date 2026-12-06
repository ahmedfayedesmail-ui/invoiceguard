// The process shape is discovered, never declared. These properties hold for every one of the five sample processes,
// and one of them is a guard against the thing the directive forbids: a stage map written into the product.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PROCESSES, processLog } from '../../web/app/model/process-library.js';
import { discoverProcess, layoutProcess, edgeWidth, NODE_W, NODE_H } from '../../web/app/model/process-graph.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const overlap = (a, b) => !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);

test('PG-1 every sample process is discovered, and every connection ends on a step that exists', () => {
  for (const spec of PROCESSES) {
    const g = discoverProcess(processLog(spec.id), { activityCut: 8 });
    assert.equal(g.ok, true, spec.id + ' discovered');
    assert.ok(g.nodes.length > 0 && g.edges.length > 0, spec.id + ' has steps and connections');
    const ids = new Set(g.nodes.map((n) => n.id));
    for (const e of g.edges) assert.ok(ids.has(e.from) && ids.has(e.to), spec.id + ': ' + e.id + ' ends on a drawn step');
    assert.equal(g.entry && ids.has(g.entry), true, spec.id + ' names an entry point that is drawn');
  }
});

test('PG-2 every count on a step is the number of cases that recorded it, counted independently here', () => {
  for (const spec of PROCESSES) {
    const log = processLog(spec.id, { cases: 120 });
    const g = discoverProcess(log, { activityCut: 999 });
    const seen = new Map();
    for (const e of log.events) { if (!seen.has(e.caseId)) seen.set(e.caseId, new Set()); seen.get(e.caseId).add(e.activity); }
    for (const n of g.nodes) {
      const truth = [...seen.values()].filter((s) => s.has(n.id)).length;
      assert.equal(n.cases, truth, spec.id + ' / ' + n.id);
      assert.equal(n.caseIds.length, truth, spec.id + ' / ' + n.id + ' drill list');
    }
  }
});

test('PG-3 the shape is not written into the product: no stage name, market or fixed transition list', () => {
  const files = ['web/app/model/process-graph.js', 'web/app/pages/process.js'];
  const names = new Set();
  for (const spec of PROCESSES) for (const a of spec.path) names.add(a);
  for (const f of files) {
    const src = readFileSync(ROOT + f, 'utf8');
    for (const name of names) assert.ok(!src.includes(name), f + ' must not name the activity "' + name + '"');
    assert.ok(!/amazon/i.test(src), f + ' must not name a marketplace');
  }
  const graph = readFileSync(ROOT + 'web/app/model/process-graph.js', 'utf8');
  assert.ok(!/const (ACT|ACT_IDS|EDGE_ROUTES|EDGES)\b/.test(graph), 'no stage table and no fixed edge list in the engine');
});

test('PG-4 the layout never overlaps two steps, at every activity cut', () => {
  for (const spec of PROCESSES) for (const cut of [4, 8, 999]) {
    const g = discoverProcess(processLog(spec.id, { cases: 90 }), { activityCut: cut });
    const lay = layoutProcess(g);
    const boxes = g.nodes.map((n) => ({ id: n.id, ...lay.positions.get(n.id) }));
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
      assert.ok(!overlap(boxes[i], boxes[j]), spec.id + ' cut ' + cut + ': ' + boxes[i].id + ' overlaps ' + boxes[j].id);
    }
    for (const b of boxes) { assert.equal(b.w, NODE_W); assert.equal(b.h, NODE_H); }
  }
});

test('PG-5 a merged step carries a count and no wait, and expanding the cut restores the waits', () => {
  const spec = PROCESSES.find((p) => p.id === 'accounts-payable');
  const merged = discoverProcess(processLog(spec.id), { activityCut: 8 });
  assert.ok(merged.merge.merged.length > 2, 'the tail merged');
  const touch = merged.edges.filter((e) => e.from === '__other' || e.to === '__other');
  assert.ok(touch.length > 0, 'the merged step is connected');
  for (const e of touch) {
    assert.equal(e.waitShown, false, e.id + ' shows no wait');
    assert.match(e.waitReason, /not comparable|mixed/, e.id + ' says why');
    assert.equal(e.medianMs, null);
    // The suppression can never become a silent omission: the printed reason names the count it hides.
    const named = (e.waitReason.match(/groups (\d+) activities/) || [])[1];
    if (named) assert.equal(Number(named), merged.merge.merged.length, e.id + ': the reason names the ' + merged.merge.merged.length + ' activities it hides');
    else assert.match(e.waitReason, /mixed|only to the day/, e.id + ': a suppressed wait always says which reason it is');
  }
  const other = merged.nodes.find((n) => n.id === '__other');
  assert.ok(other.cases > 0 && other.isMerge, 'the merged step carries a count');
  const full = discoverProcess(processLog(spec.id), { activityCut: 999 });
  assert.equal(full.merge.label, null, 'nothing is merged when every step is shown');
  assert.ok(full.edges.some((e) => e.waitShown && e.medianMs > 0), 'waits are back');
});

test('PG-6 rework is found from the cases and drawn as a back edge', () => {
  for (const id of ['invoice-approval', 'procure-to-pay', 'order-fulfilment', 'expense-management']) {
    const g = discoverProcess(processLog(id, { cases: 200 }), { activityCut: 999 });
    assert.ok(g.loops.length > 0, id + ' has at least one back edge');
    const spec = PROCESSES.find((p) => p.id === id);
    const planted = g.edges.find((e) => e.isBack && e.from === spec.loop.from);
    assert.ok(planted, id + ': the planted rework starts at ' + spec.loop.from);
    assert.ok(planted.cases > 0 && planted.cases < g.cases, id + ': rework is a share of cases, not all of them');
  }
});

test('PG-7 a parallel split is two activities at one moment, and its connection waits nothing', () => {
  const g = discoverProcess(processLog('order-fulfilment', { cases: 200 }), { activityCut: 999 });
  // The two activities were recorded at the same moment, so the data does not order them: the engine applies its stated
  // convention (activity name within a moment), and what the graph must show is a connection between them that waits nothing.
  const split = g.edges.find((e) => (e.from === 'Picked' && e.to === 'Packed') || (e.from === 'Packed' && e.to === 'Picked'));
  assert.ok(split, 'the two activities are connected');
  assert.equal(split.medianMs, 0, 'they happen at the same moment');
  assert.equal(split.precision, 'time');
  // sameMoment counts crossings and cases counts cases; a connection crossed twice by one case is one case and two crossings.
  assert.equal(split.sameMoment, split.traversals, 'every one of these connections is a same-moment step');
  assert.ok(split.cases <= split.traversals, 'a case count can never exceed the crossings behind it');
});

test('PG-8 the entry point is where most cases start, not the alphabetically first activity', () => {
  for (const spec of PROCESSES) {
    const log = processLog(spec.id, { cases: 120 });
    const g = discoverProcess(log, { activityCut: 8 });
    const first = new Map();
    const seen = new Set();
    for (const e of log.events.slice().sort((a, b) => a.timestamp - b.timestamp)) { if (!seen.has(e.caseId)) { seen.add(e.caseId); first.set(e.activity, (first.get(e.activity) || 0) + 1); } }
    const top = [...first.entries()].sort((a, b) => b[1] - a[1])[0][0];
    assert.equal(g.entry, top, spec.id + ' starts at ' + top);
  }
});

test('PG-9 one width scale for every process: wider means more crossings, and it never depends on the process', () => {
  assert.ok(edgeWidth(10, 100) < edgeWidth(50, 100) && edgeWidth(50, 100) < edgeWidth(100, 100));
  for (const spec of PROCESSES) {
    const g = discoverProcess(processLog(spec.id, { cases: 60 }), { activityCut: 8 });
    // The drawing is about volume, so the width is fed by crossings. Every case count still sits at or below its crossings,
    // so a connection that carries more cases is never drawn thinner than one that carries fewer.
    const sorted = [...g.edges].sort((a, b) => a.traversals - b.traversals);
    for (let i = 1; i < sorted.length; i += 1) assert.ok(sorted[i].width >= sorted[i - 1].width, spec.id + ': width follows the crossings');
    for (const e of g.edges) {
      assert.ok(e.cases <= e.traversals, spec.id + ': ' + e.id + ' has ' + e.cases + ' cases and ' + e.traversals + ' crossings');
      assert.ok(e.share <= 1, spec.id + ': ' + e.id + ' prints a share of cases above one: ' + e.share);
    }
    const byTraversals = new Map();
    for (const e of g.edges) { const k = e.traversals; if (!byTraversals.has(k)) byTraversals.set(k, e.width); else assert.equal(e.width, byTraversals.get(k), spec.id + ': the same crossing count gets the same width'); }
  }
});

test('PG-10 the variants are exactly the distinct paths the cases took', () => {
  for (const spec of PROCESSES) {
    const log = processLog(spec.id, { cases: 90 });
    const g = discoverProcess(log, { activityCut: 8 });
    const paths = new Set();
    // The documented order convention, applied here independently: time, then resource, then activity, then input position.
    const byCase = new Map();
    log.events.forEach((e, i) => { let a = byCase.get(e.caseId); if (!a) byCase.set(e.caseId, (a = [])); a.push({ e, i }); });
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    for (const a of byCase.values()) paths.add(a.sort((x, y) => (x.e.timestamp - y.e.timestamp) || cmp(x.e.actor || '', y.e.actor || '') || cmp(x.e.activity, y.e.activity) || (x.i - y.i)).map((x) => x.e.activity).join('>'));
    assert.equal(g.variants.length, paths.size, spec.id);
    assert.equal(g.variants.reduce((n, v) => n + v.cases, 0), g.cases, spec.id + ': every case is in one path');
  }
});

test('PG-11 a case that stopped at a step has no completed wait: it is counted at the step and in no wait total', () => {
  // Three cases reach B; two move on to C. The third is still sitting at B, so its wait has not ended and cannot be summed.
  const ev = (caseId, activity, h) => ({ caseId, activity, timestamp: Date.UTC(2026, 8, 1, h), precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: h, settlementId: '' }, synthetic: true });
  const log = { meta: { origin: 'synthetic' }, events: [ev('K1', 'A', 1), ev('K1', 'B', 3), ev('K1', 'C', 8), ev('K2', 'A', 1), ev('K2', 'B', 4), ev('K2', 'C', 12), ev('K3', 'A', 2), ev('K3', 'B', 5)] };
  const g = discoverProcess(log, { activityCut: 8 });
  const at = (id) => g.nodes.find((n) => n.id === id);
  const edge = (f, t) => g.edges.find((e) => e.from === f && e.to === t);
  assert.equal(at('B').cases, 3, 'all three cases reached B');
  assert.equal(edge('A', 'B').waitsMeasured, 3, 'three waits ended at B');
  assert.equal(edge('B', 'C').cases, 2, 'only two cases left B');
  assert.equal(edge('B', 'C').waitsMeasured, 2, 'the case still at B contributes no wait to B to C');
  assert.equal(g.edges.reduce((n, e) => n + (e.waitsMeasured || 0), 0), 5, 'every measured wait is a transition that both ends of recorded');
  const measured = g.edges.reduce((n, e) => n + (e.totalMs || 0), 0);
  assert.equal(measured, (2 + 3 + 3 + 5 + 8) * 3600000, 'the wait total is the sum of the waits that ended: A to B three times, B to C twice, and nothing for the case still at B');
});

test('PG-12 a case that sat at a step and later moved on is counted once, from its own arrival, never from the file load', () => {
  // K1 arrives at B at 03:00 and leaves at 20:00 (17 h). K2 arrives at 03:00 and leaves at 04:00 (1 h). A case that sat a
  // long time contributes its own gap and nothing else: the wait is measured between the case's two own events.
  const ev = (caseId, activity, h) => ({ caseId, activity, timestamp: Date.UTC(2026, 8, 1, h), precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: h, settlementId: '' }, synthetic: true });
  const log = { meta: { origin: 'synthetic' }, events: [ev('K1', 'A', 1), ev('K1', 'B', 3), ev('K1', 'C', 20), ev('K2', 'A', 1), ev('K2', 'B', 3), ev('K2', 'C', 4), ev('K3', 'A', 2), ev('K3', 'B', 3)] };
  const g = discoverProcess(log, { activityCut: 8 });
  const bc = g.edges.find((e) => e.from === 'B' && e.to === 'C');
  assert.equal(bc.cases, 2, 'two cases left B');
  assert.equal(bc.totalMs, (17 + 1) * 3600000, 'the total is the sum of the two own gaps');
  assert.equal(bc.medianMs, 9 * 3600000, 'the median of 1 h and 17 h is 9 h, not a figure that includes time before arrival');
  assert.equal(bc.maxMs, undefined, 'no figure is invented for a wait that has not ended');
  assert.equal(g.edges.reduce((n, e) => n + (e.totalMs || 0), 0), (2 + 2 + 1 + 17 + 1) * 3600000, 'every wait is between two of the case\'s own moments, and nothing else is added');
});
