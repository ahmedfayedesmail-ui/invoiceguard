// The twelve behaviours the owner asked for, the output contract, and a replay of the committed sample runs.
// Run: node --test sfa/test/process/ocel        (or, from sfa/: node tools/run-tests.mjs test/process)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { analyzeOCEL, createOCELGraph, OUTPUT_KEYS } from '../../../src/process/ocel/index.js';
import { logToOCEL } from '../../../src/process/ocel/from-log.js';
import { REPO_SOURCES, ocelFromRepoSource } from '../../../src/process/ocel/from-sources.js';
import { SYNTHETIC_LABEL } from '../../../src/process/event-log.js';
import { logFromSettlementText } from '../../../src/process/index.js';

const at = (hhmm) => '2026-12-01T' + hhmm + ':00Z';
const traceOf = (r, key) => r.objectTraces.find((t) => t.objectKey === key);
const summaryOf = (r, key) => r.objectSummaries.find((s) => s.objectKey === key);
const codes = (rows) => rows.map((x) => x.code);
const sample = (name) => JSON.parse(readFileSync(new URL('../../../fixtures/ocel/' + name, import.meta.url), 'utf8'));

test('contract: exactly the seven documented keys, in order, and no input position in the result', () => {
  const r = analyzeOCEL({ objects: [], events: [], relations: [] });
  assert.deepEqual(Object.keys(r), OUTPUT_KEYS);
  assert.deepEqual(Object.keys(r), ['objectSummaries', 'objectTraces', 'variants', 'eventCoverage', 'metrics', 'diagnostics', 'refusals']);
  assert.equal(JSON.stringify(r).includes('"index"'), false, 'a position in the input is not a property of the data');
});

test('T01 one event connected to multiple objects keeps every object and the role it played', () => {
  const input = {
    objects: [{ id: 'ORD-1', type: 'Order' }, { id: 'INV-1', type: 'Invoice' }, { id: 'SET-1', type: 'Settlement' }],
    events: [{
      id: 'EV-1', activity: 'SettlementPosted', timestamp: at('10:00'),
      objects: [{ id: 'ORD-1', role: 'order' }, { id: 'INV-1', role: 'invoice' }, { id: 'SET-1', role: 'settlement' }]
    }],
    relations: []
  };
  const r = analyzeOCEL(input);
  assert.equal(r.eventCoverage.totalEvents, 1);
  assert.equal(r.eventCoverage.sharedEvents, 1, 'one event holding three objects is a shared event');
  assert.equal(r.eventCoverage.resolvedReferences, 3);
  for (const [key, role] of [['Order:ORD-1', 'order'], ['Invoice:INV-1', 'invoice'], ['Settlement:SET-1', 'settlement']]) {
    assert.equal(summaryOf(r, key).eventCount, 1, key + ' is in the event');
    assert.equal(traceOf(r, key).events[0].role, role, key + ' keeps its role');
    assert.equal(traceOf(r, key).events[0].sharedWith.length, 2);
  }
  const g = createOCELGraph(input);
  assert.deepEqual(g.getEventObjects('EV-1').objects.map((o) => [o.objectKey, o.role]),
    [['Invoice:INV-1', 'invoice'], ['Order:ORD-1', 'order'], ['Settlement:SET-1', 'settlement']]);
});

test('T02 multiple events connected to one object form one trace, ordered by time not by arrival', () => {
  const r = analyzeOCEL({
    objects: [{ id: 'INV-1', type: 'Invoice' }],
    events: [
      { id: 'EV-2', activity: 'PaymentReceived', timestamp: at('12:00'), objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'EV-1', activity: 'InvoiceIssued', timestamp: at('10:00'), objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'EV-3', activity: 'CreditNoted', timestamp: at('09:00'), objects: [{ id: 'INV-1', role: 'invoice' }] }
    ],
    relations: []
  });
  const t = traceOf(r, 'Invoice:INV-1');
  assert.equal(t.eventCount, 3);
  assert.deepEqual(t.events.map((e) => e.eventId), ['EV-3', 'EV-1', 'EV-2']);
  assert.equal(summaryOf(r, 'Invoice:INV-1').variantKey, 'CreditNoted > InvoiceIssued > PaymentReceived');
  assert.equal(r.variants.length, 1);
});

test('T03 one invoice paid through three partial payments is one trace, a counted repetition, and not rework unless a rule says so', () => {
  const input = {
    objects: [
      { id: 'INV-1', type: 'Invoice' },
      { id: 'PAY-1', type: 'Payment' }, { id: 'PAY-2', type: 'Payment' }, { id: 'PAY-3', type: 'Payment' }
    ],
    events: [
      { id: 'EV-0', activity: 'InvoiceIssued', timestamp: at('10:00'), objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'EV-1', activity: 'PaymentReceived', timestamp: at('10:10'), objects: [{ id: 'INV-1', role: 'invoice' }, { id: 'PAY-1', role: 'payment' }] },
      { id: 'EV-2', activity: 'PaymentReceived', timestamp: at('10:20'), objects: [{ id: 'INV-1', role: 'invoice' }, { id: 'PAY-2', role: 'payment' }] },
      { id: 'EV-3', activity: 'PaymentReceived', timestamp: at('10:30'), objects: [{ id: 'INV-1', role: 'invoice' }, { id: 'PAY-3', role: 'payment' }] }
    ],
    relations: [
      { type: 'settles', from: 'PAY-1', to: 'INV-1' },
      { type: 'settles', from: 'PAY-2', to: 'INV-1' },
      { type: 'settles', from: 'PAY-3', to: 'INV-1' }
    ]
  };
  const r = analyzeOCEL(input);
  const inv = summaryOf(r, 'Invoice:INV-1');
  assert.equal(inv.eventCount, 4);
  assert.deepEqual(traceOf(r, 'Invoice:INV-1').events.map((e) => e.activity), ['InvoiceIssued', 'PaymentReceived', 'PaymentReceived', 'PaymentReceived']);
  for (const p of ['Payment:PAY-1', 'Payment:PAY-2', 'Payment:PAY-3']) assert.equal(summaryOf(r, p).eventCount, 1, p + ' is in exactly one event');

  // a repeat is counted, with its name and the object it happened in
  assert.deepEqual(inv.repetitions, [{ activity: 'PaymentReceived', count: 3 }]);
  assert.equal(r.metrics.repetition.objectsWithRepeatedActivity, 1);
  assert.equal(r.metrics.repetition.repeatCount, 2, 'two repeats beyond the first payment');
  assert.deepEqual(r.metrics.repetition.byActivity, [{ activity: 'PaymentReceived', repeatCount: 2, objects: ['Invoice:INV-1'] }]);

  // and it is not called rework: no rule was supplied, so the classification was not attempted and says why
  assert.equal(r.metrics.rework.classified, false);
  assert.match(r.metrics.rework.reason, /^not_attempted: no rework rule/);
  assert.equal(r.metrics.rework.rule, null);
  assert.equal(r.metrics.rework.objectCount, 0);
  assert.deepEqual(r.metrics.rework.objects, []);

  // a rule the caller supplies is applied, and the rule is named in the output next to its result
  const classified = analyzeOCEL(input, { reworkRule: { name: 'three or more partial payments', kind: 'repeat_count', minRepeats: 2, activities: ['PaymentReceived'] } });
  assert.equal(classified.metrics.rework.classified, true);
  assert.deepEqual(classified.metrics.rework.rule, { name: 'three or more partial payments', kind: 'repeat_count', minRepeats: 2, maxGapMs: null, activities: ['PaymentReceived'] });
  assert.deepEqual(classified.metrics.rework.objects, ['Invoice:INV-1']);
  assert.deepEqual(classified.metrics.rework.byActivity, { PaymentReceived: 1 });
  assert.equal(classified.metrics.repetition.repeatCount, 2, 'the count is the same whether or not a rule was supplied');

  // a behavioural rule that the timestamps do not meet classifies nothing
  const tooFast = analyzeOCEL(input, { reworkRule: { name: 'two payments inside a minute', kind: 'repeat_within', maxGapMs: 60000 } });
  assert.equal(tooFast.metrics.rework.classified, true);
  assert.equal(tooFast.metrics.rework.objectCount, 0, 'the payments are ten minutes apart');

  // a rule that cannot be applied is not applied, and the output says why instead of guessing a threshold
  const broken = analyzeOCEL(input, { reworkRule: { kind: 'repeat_count' } });
  assert.equal(broken.metrics.rework.classified, false);
  assert.match(broken.metrics.rework.reason, /^REWORK_RULE_NOT_APPLIED/);
  assert.ok(broken.diagnostics.some((d) => d.code === 'REWORK_RULE_NOT_APPLIED'), 'the diagnostic names the unapplied rule');

  assert.equal(inv.waitMs, 1800000, 'three waits of ten minutes on the invoice');
  assert.equal(r.metrics.waitingTime.sampleCount, 3);
  assert.equal(inv.relationCount, 3);
});

test('T04 one payment related to two invoices links both, and both invoices see the shared event', () => {
  const input = {
    objects: [{ id: 'INV-1', type: 'Invoice' }, { id: 'INV-2', type: 'Invoice' }, { id: 'PAY-1', type: 'Payment' }],
    events: [
      { id: 'EV-1', activity: 'InvoiceIssued', timestamp: at('09:00'), objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'EV-2', activity: 'InvoiceIssued', timestamp: at('09:30'), objects: [{ id: 'INV-2', role: 'invoice' }] },
      { id: 'EV-3', activity: 'PaymentReceived', timestamp: at('10:00'), objects: [{ id: 'PAY-1', role: 'payment' }, { id: 'INV-1', role: 'invoice' }, { id: 'INV-2', role: 'invoice' }] }
    ],
    relations: [{ type: 'settles', from: 'PAY-1', to: 'INV-1' }, { type: 'settles', from: 'PAY-1', to: 'INV-2' }]
  };
  const r = analyzeOCEL(input);
  assert.equal(r.eventCoverage.sharedEvents, 1);
  assert.equal(r.metrics.relationCount, 2, 'many-to-many: one payment, two typed relations');
  const one = traceOf(r, 'Invoice:INV-1').events[1];
  assert.equal(one.eventId, 'EV-3');
  assert.deepEqual(one.sharedWith, ['Invoice:INV-2', 'Payment:PAY-1']);
  assert.equal(traceOf(r, 'Invoice:INV-2').eventCount, 2);
  const g = createOCELGraph(input);
  assert.equal(g.getEventObjects('EV-3').objects.length, 3);
  assert.deepEqual(g.traverseRelations('Payment:PAY-1', { types: ['settles'], direction: 'out' }).visited.map((v) => v.objectKey),
    ['Invoice:INV-1', 'Invoice:INV-2']);
  const history = g.getObjectHistory('Invoice:INV-1');
  assert.equal(history.status, 'resolved');
  assert.deepEqual(history.events.map((e) => [e.activity, e.role]), [['InvoiceIssued', 'invoice'], ['PaymentReceived', 'invoice']]);
  assert.equal(g.getObjectHistory('INV-404').status, 'unknown', 'an id nobody registered is reported, not invented');
});

test('T05 several settlements connected to one payout are one shared event, not several cases', () => {
  const r = analyzeOCEL({
    objects: [
      { id: 'SET-1', type: 'Settlement' }, { id: 'SET-2', type: 'Settlement' }, { id: 'SET-3', type: 'Settlement' },
      { id: 'PO-1', type: 'Payout' }
    ],
    events: [{
      id: 'EV-1', activity: 'PayoutPaid', timestamp: at('10:00'),
      objects: [{ id: 'PO-1', role: 'payout' }, { id: 'SET-1', role: 'settlement' }, { id: 'SET-2', role: 'settlement' }, { id: 'SET-3', role: 'settlement' }]
    }],
    relations: [
      { type: 'pays', from: 'PO-1', to: 'SET-1' }, { type: 'pays', from: 'PO-1', to: 'SET-2' }, { type: 'pays', from: 'PO-1', to: 'SET-3' }
    ]
  });
  assert.equal(r.eventCoverage.totalEvents, 1);
  assert.equal(r.eventCoverage.sharedEvents, 1);
  assert.equal(r.eventCoverage.resolvedReferences, 4);
  assert.equal(traceOf(r, 'Payout:PO-1').events[0].sharedWith.length, 3);
  for (const s of ['Settlement:SET-1', 'Settlement:SET-2', 'Settlement:SET-3']) assert.equal(summaryOf(r, s).eventCount, 1);
  assert.equal(r.variants.length, 1);
  assert.equal(r.variants[0].objectCount, 4);
  assert.deepEqual(r.variants[0].objectTypes, ['Payout', 'Settlement']);
});

test('T06 late-arrival detection is off by default and named when it is on; the rest never depends on arrival order', () => {
  const late = {
    objects: [{ id: 'INV-1', type: 'Invoice' }],
    events: [
      { id: 'EV-1', activity: 'InvoiceIssued', timestamp: at('12:00'), objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'EV-2', activity: 'PaymentReceived', timestamp: at('09:00'), objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'EV-3', activity: 'CreditNoted', timestamp: at('10:00'), objects: [{ id: 'INV-1', role: 'invoice' }] }
    ],
    relations: []
  };
  const r = analyzeOCEL(late);
  assert.equal(r.metrics.lateEventCount, 0, 'nothing is reported about arrival order unless the caller asks');
  assert.equal(r.metrics.orderDependence.lateArrivalDetection, 'off');
  assert.deepEqual(r.metrics.orderDependence.orderDependentFindings, []);
  assert.equal(r.diagnostics.some((x) => x.code === 'LATE_EVENTS_DETECTED'), false);
  assert.deepEqual(traceOf(r, 'Invoice:INV-1').events.map((e) => e.eventId), ['EV-2', 'EV-3', 'EV-1'], 'the trace is still ordered by time');

  const on = analyzeOCEL(late, { detectLateArrivals: true });
  assert.equal(on.metrics.lateEventCount, 2, 'both events arrive after an event carrying a later timestamp');
  assert.equal(on.metrics.orderDependence.lateArrivalDetection, 'on');
  assert.deepEqual(on.metrics.orderDependence.orderDependentFindings, [
    { code: 'LATE_EVENTS_DETECTED', dependsOn: 'the order the caller listed the events in', optedIn: true }
  ], 'the finding is named as the order-dependent one');
  const d = on.diagnostics.find((x) => x.code === 'LATE_EVENTS_DETECTED');
  assert.ok(d, 'a late arrival is reported when it was asked for');
  assert.equal(d.detail.count, 2);
  assert.deepEqual(d.detail.eventIds, ['EV-2', 'EV-3']);

  const chronological = { ...late, events: [late.events[1], late.events[2], late.events[0]] };
  assert.equal(JSON.stringify(analyzeOCEL(chronological)), JSON.stringify(r), 'the default result is the same whatever the arrival order');
  const onChrono = analyzeOCEL(chronological, { detectLateArrivals: true });
  assert.equal(onChrono.metrics.lateEventCount, 0, 'the opt-in finding is the one thing that moves, and it moves because it is about order');
});

test('T07 duplicate events: an identical copy is dropped, a conflicting copy is refused', () => {
  const ev = { id: 'EV-1', activity: 'InvoiceIssued', timestamp: at('10:00'), objects: [{ id: 'INV-1', role: 'invoice' }] };
  const same = analyzeOCEL({ objects: [{ id: 'INV-1', type: 'Invoice' }], events: [ev, JSON.parse(JSON.stringify(ev))], relations: [] });
  assert.equal(same.metrics.eventCount, 1);
  const d = same.diagnostics.find((x) => x.code === 'DUPLICATE_EVENT_DROPPED');
  assert.ok(d);
  assert.equal(d.count, 1);
  assert.deepEqual(same.refusals, []);

  const conflict = analyzeOCEL({ objects: [{ id: 'INV-1', type: 'Invoice' }], events: [ev, { ...ev, activity: 'Refunded' }], relations: [] });
  assert.equal(conflict.metrics.eventCount, 0, 'neither copy is analysed: the engine does not choose between two versions');
  assert.ok(codes(conflict.refusals).includes('REFUSED_CONFLICTING_EVENT_DUPLICATE'));
  assert.equal(conflict.refusals[0].subject.eventId, 'EV-1');
});

test('T08 unknown object references stay visible and are never invented into an object', () => {
  const r = analyzeOCEL({
    objects: [{ id: 'INV-1', type: 'Invoice' }],
    events: [
      { id: 'EV-1', activity: 'PaymentReceived', timestamp: at('10:00'), objects: [{ id: 'INV-1', role: 'invoice' }, { id: 'GHOST-9', type: 'Payment', role: 'payment' }] },
      { id: 'EV-2', activity: 'PayoutPaid', timestamp: at('11:00'), objects: [{ id: 'GHOST-9', type: 'Payment', role: 'payment' }] }
    ],
    relations: [{ type: 'settles', from: 'GHOST-9', to: 'INV-1' }]
  });
  assert.equal(r.metrics.objectCount, 1, 'no object was created for the unknown id');
  assert.equal(r.eventCoverage.unknownReferences, 2);
  assert.equal(r.eventCoverage.resolvedReferences, 1);
  assert.equal(r.eventCoverage.eventsWithNoResolvedObjects, 1);
  const unknown = r.diagnostics.filter((x) => x.code === 'UNKNOWN_OBJECT_REFERENCE');
  assert.equal(unknown.length, 2, 'one finding per event that references the missing object');
  assert.equal(unknown.reduce((n, x) => n + x.count, 0), 2);
  assert.equal(unknown[0].detail.objectId, 'GHOST-9');
  assert.ok(codes(r.diagnostics).includes('EVENT_WITHOUT_OBJECTS'));
  assert.ok(codes(r.diagnostics).includes('RELATION_UNKNOWN_ENDPOINT'), 'a relation to a missing object is visible, not dropped');
  assert.equal(r.metrics.brokenRelationCount, 1);
  assert.deepEqual(traceOf(r, 'Invoice:INV-1').events.map((e) => e.eventId), ['EV-1']);
});

test('T09 conflicting data: an ambiguous reference is refused, a typed one resolves, no type is guessed', () => {
  const input = {
    objects: [{ id: 'INV-1', type: 'Invoice' }, { id: 'INV-1', type: 'Payment' }],
    events: [
      { id: 'EV-1', activity: 'PaymentReceived', timestamp: at('10:00'), objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'EV-2', activity: 'InvoiceIssued', timestamp: at('11:00'), objects: [{ id: 'INV-1', type: 'Invoice', role: 'invoice' }] }
    ],
    relations: [{ type: 'settles', from: { id: 'INV-1', type: 'Order' }, to: { id: 'INV-1', type: 'Invoice' } }]
  };
  const r = analyzeOCEL(input);
  assert.equal(r.metrics.objectCount, 2, 'one id, two types: both objects exist and are distinct');
  const amb = r.diagnostics.find((x) => x.code === 'AMBIGUOUS_OBJECT_REFERENCE');
  assert.ok(amb, 'a bare id held by two types is reported');
  assert.deepEqual(amb.detail.candidates, ['Invoice:INV-1', 'Payment:INV-1']);
  assert.equal(r.eventCoverage.ambiguousReferences, 1);
  assert.equal(r.eventCoverage.eventsWithNoResolvedObjects, 1, 'the ambiguous event links to nothing');
  assert.equal(summaryOf(r, 'Invoice:INV-1').eventCount, 1, 'only the typed link reached the invoice');
  assert.equal(summaryOf(r, 'Payment:INV-1').eventCount, 0);
  assert.ok(codes(r.diagnostics).includes('RELATION_ENDPOINT_TYPE_MISMATCH'));
  assert.ok(codes(r.refusals).includes('REFUSED_INVALID_RELATION'));
});

test('T10 different variants across object types are kept apart, per type', () => {
  const mk = (id, activity, time, objectId, type) => ({ id, activity, timestamp: at(time), objects: [{ id: objectId, type, role: 'subject' }] });
  const r = analyzeOCEL({
    objects: [
      { id: 'ORD-1', type: 'Order' }, { id: 'ORD-2', type: 'Order' },
      { id: 'INV-1', type: 'Invoice' }, { id: 'INV-2', type: 'Invoice' }
    ],
    events: [
      mk('E1', 'OrderPlaced', '09:00', 'ORD-1', 'Order'), mk('E2', 'OrderConfirmed', '09:10', 'ORD-1', 'Order'), mk('E3', 'OrderShipped', '09:20', 'ORD-1', 'Order'),
      mk('E4', 'OrderPlaced', '09:00', 'ORD-2', 'Order'), mk('E5', 'OrderConfirmed', '09:15', 'ORD-2', 'Order'), mk('E6', 'OrderShipped', '09:25', 'ORD-2', 'Order'),
      mk('E7', 'InvoiceIssued', '10:00', 'INV-1', 'Invoice'), mk('E8', 'InvoicePaid', '10:30', 'INV-1', 'Invoice'),
      mk('E9', 'InvoiceIssued', '10:00', 'INV-2', 'Invoice'), mk('E10', 'InvoicePaid', '10:40', 'INV-2', 'Invoice')
    ],
    relations: []
  });
  assert.equal(r.variants.length, 2);
  assert.equal(r.metrics.variantCount, 2);
  assert.equal(r.metrics.variantCountByObjectType.Order, 1);
  assert.equal(r.metrics.variantCountByObjectType.Invoice, 1);
  const orders = r.variants.find((v) => v.key === 'OrderPlaced > OrderConfirmed > OrderShipped');
  assert.ok(orders);
  assert.equal(orders.objectCount, 2);
  assert.deepEqual(orders.objectTypes, ['Order']);
  assert.equal(summaryOf(r, 'Invoice:INV-1').variantKey, 'InvoiceIssued > InvoicePaid');
});

test('T11 identical results under input permutation, over the real sample dataset', () => {
  const base = sample('invoice-lifecycle.json');
  const opts = { detectLateArrivals: false };
  const expected = JSON.stringify(analyzeOCEL(base, opts));
  const rnd = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const shuffle = (arr, r) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };
  const permute = (seed) => {
    const r = rnd(seed);
    return { objects: shuffle(base.objects, r), events: shuffle(base.events, r), relations: shuffle(base.relations, r) };
  };
  for (const seed of [1, 7, 42, 1337, 99991]) {
    assert.equal(JSON.stringify(analyzeOCEL(permute(seed), opts)), expected, 'seed ' + seed);
  }
  // With the default options nothing moves at all: late-arrival detection is off unless the caller asks for it.
  assert.equal(JSON.stringify(analyzeOCEL(permute(7))), JSON.stringify(analyzeOCEL(base)), 'the default options are order-independent');
});

test('T12 empty and incomplete datasets: refused input is refused, gaps are named', () => {
  const nothing = analyzeOCEL({});
  assert.deepEqual(codes(nothing.refusals), ['REFUSED_INVALID_INPUT']);
  assert.deepEqual(nothing.objectSummaries, []);
  assert.deepEqual(nothing.objectTraces, []);
  assert.equal(nothing.metrics.objectCount, 0);
  assert.equal(nothing.metrics.eventCount, 0);

  const empty = analyzeOCEL({ objects: [], events: [], relations: [] });
  assert.equal(empty.eventCoverage.referenceCoverageRatio, null, 'no references, no ratio: null rather than 1');
  assert.equal(empty.metrics.waitingTime.meanMs, null);
  assert.deepEqual(empty.refusals, []);

  const partial = {
    objects: [{ id: 'INV-1', type: 'Invoice' }, { id: 'INV-9', type: 'Invoice' }],
    events: [{ id: 'EV-1', activity: 'InvoiceIssued', timestamp: at('10:00'), objects: [{ id: 'INV-1', role: 'invoice' }] }],
    relations: []
  };
  const r = analyzeOCEL(partial);
  assert.ok(codes(r.diagnostics).includes('OBJECT_WITHOUT_EVENTS'));
  assert.equal(r.eventCoverage.objectsWithoutEvents, 1);
  assert.equal(summaryOf(r, 'Invoice:INV-9').disconnected, true);
  const paths = createOCELGraph(partial).findIncompletePaths();
  const missing = paths.find((p) => p.objectKey === 'Invoice:INV-9');
  assert.ok(missing);
  assert.deepEqual(missing.reasons, ['no_events']);
  assert.ok(paths.some((p) => p.objectKey === 'Invoice:INV-1' && p.reasons.includes('single_event_no_relation')));
});

test('T13 the committed sample runs replay byte for byte', () => {
  const dir = new URL('../../../fixtures/ocel/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  assert.ok(files.length >= 3, 'the sample datasets are in the tree');
  for (const f of files) {
    const input = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    const expected = readFileSync(new URL('expected/' + f, dir), 'utf8');
    assert.equal(JSON.stringify(analyzeOCEL(input), null, 2) + '\n', expected, f + ' matches its committed output');
  }
});

test('T14 the settlement log adapter: a case becomes an Order, its rows a Settlement, and the engine runs on it', () => {
  const ev = (line, caseId, activity, t) => ({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 1000, currency: 'EUR', source: { file: 0, line, settlementId: 'SYN-SET-1' }, synthetic: true });
  const log = {
    meta: { origin: 'synthetic', label: SYNTHETIC_LABEL },
    events: [ev(3, 'SYN-1', 'Sale', Date.UTC(2026, 0, 5, 10)), ev(4, 'SYN-1', 'Selling fee', Date.UTC(2026, 0, 5, 11)), ev(5, 'SYN-2', 'Sale', Date.UTC(2026, 0, 6, 10))]
  };
  const a = logToOCEL(log);
  assert.equal(a.ok, true);
  assert.deepEqual(a.input.objects.map((o) => o.type + ':' + o.id).sort(), ['Order:SYN-1', 'Order:SYN-2', 'Settlement:SYN-SET-1']);
  assert.deepEqual(a.input.events.map((e) => e.id), ['F0L3', 'F0L4', 'F0L5'], 'every event id points at the row it came from');
  assert.equal(a.input.relations.length, 0, 'no relation is invented from co-occurrence');
  assert.equal(a.mapping.eventsWithoutSettlement, 0);

  const r = analyzeOCEL(a.input);
  assert.equal(r.metrics.objectCount, 3);
  assert.equal(r.eventCoverage.sharedEvents, 3, 'every row is shared between its order and its settlement');
  assert.equal(summaryOf(r, 'Order:SYN-1').eventCount, 2);
  assert.deepEqual(traceOf(r, 'Order:SYN-1').events.map((e) => e.role), ['subject', 'subject']);

  const ordersOnly = logToOCEL(log, { settlementObjects: false });
  assert.equal(ordersOnly.input.objects.length, 2);
  assert.equal(ordersOnly.mapping.eventsWithoutSettlement, 3);
  assert.equal(analyzeOCEL(ordersOnly.input).eventCoverage.sharedEvents, 0);

  assert.equal(logToOCEL({ events: [] }).ok, false, 'an invalid log is refused, never adapted');
});

test('T15 a wait is never measured between a moment and a day, and a day wait is labelled, not exact', () => {
  const mixed = analyzeOCEL({
    objects: [{ id: 'INV-1', type: 'Invoice' }],
    events: [
      { id: 'E1', activity: 'A', timestamp: '2026-02-01T10:00:00Z', objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'E2', activity: 'B', timestamp: '2026-02-01T11:00:00Z', objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'E3', activity: 'C', timestamp: '2026-02-05', objects: [{ id: 'INV-1', role: 'invoice' }] }
    ],
    relations: []
  });
  const s = summaryOf(mixed, 'Invoice:INV-1');
  assert.deepEqual(s.waitsByPrecision.time, { samples: 1, totalMs: 3600000, maxMs: 3600000 });
  assert.equal(s.waitsByPrecision.day.samples, 0);
  assert.equal(s.refusedWaits, 1, 'the wait into the day-precision event is refused, not coarsened');
  assert.equal(s.waitMs, 3600000);
  assert.equal(s.waitPrecision, 'time');
  assert.equal(s.durationPrecision, 'mixed');
  assert.equal(mixed.metrics.waitingTime.refusedWaits.mixedPrecision, 1);
  const d = mixed.diagnostics.find((x) => x.code === 'WAIT_REFUSED_MIXED_PRECISION');
  assert.ok(d);
  assert.equal(d.count, 1);

  const allDays = analyzeOCEL({
    objects: [{ id: 'INV-1', type: 'Invoice' }],
    events: [
      { id: 'E1', activity: 'A', timestamp: '2026-02-01', objects: [{ id: 'INV-1', role: 'invoice' }] },
      { id: 'E2', activity: 'B', timestamp: '2026-02-06', objects: [{ id: 'INV-1', role: 'invoice' }] }
    ],
    relations: []
  });
  const ds = summaryOf(allDays, 'Invoice:INV-1');
  assert.equal(ds.waitMs, 5 * 86400000);
  assert.equal(ds.waitPrecision, 'day', 'the duration is there, and it says what it is good to');
  assert.equal(allDays.metrics.waitingTime.byPrecision.day.resolution, 'day');
  assert.equal(allDays.metrics.waitingTime.byPrecision.day.samples, 1);
  assert.equal(allDays.metrics.waitingTime.refusedWaits.count, 0);

  const declared = analyzeOCEL({
    objects: [{ id: 'INV-1', type: 'Invoice' }],
    events: [{ id: 'E1', activity: 'A', timestamp: '2026-02-01T10:00:00Z', precision: 'day', objects: [{ id: 'INV-1', role: 'invoice' }] }],
    relations: []
  });
  assert.equal(traceOf(declared, 'Invoice:INV-1').events[0].precision, 'day', 'a declared precision wins over the shape of the string');
});

test('T16 the committed settlement runs replay byte for byte, through the repository reader', () => {
  const base = new URL('../../../fixtures/settlement/', import.meta.url);
  const shapes = [['orders-only', { settlementObjects: false }], ['with-settlements', {}]];
  for (const [dir, opts] of shapes) {
    const files = readdirSync(new URL('expected/' + dir + '/', base)).filter((f) => f.endsWith('.result.json')).sort();
    assert.equal(files.length, 2, dir + ' holds the two committed runs');
    for (const f of files) {
      const name = f.replace(/\.result\.json$/, '');
      const read = logFromSettlementText(readFileSync(new URL(name + '.txt', base), 'utf8'), { origin: 'synthetic' });
      assert.equal(read.ok, true, name + ' reads');
      const adapted = logToOCEL(read.log, opts);
      assert.equal(adapted.ok, true, name + ' adapts');
      assert.equal(JSON.stringify(adapted.input, null, 2) + '\n', readFileSync(new URL('expected/' + dir + '/' + name + '.ocel.json', base), 'utf8'), name + ' input matches its committed copy');
      assert.equal(JSON.stringify(analyzeOCEL(adapted.input), null, 2) + '\n', readFileSync(new URL('expected/' + dir + '/' + f, base), 'utf8'), name + ' result matches its committed copy');
    }
  }
});

test('T17 the default result is independent of input order over every committed dataset', () => {
  const datasets = [];
  const dir = new URL('../../../fixtures/ocel/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    datasets.push([f, JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]);
  }
  for (const s of REPO_SOURCES) {
    const a = ocelFromRepoSource(s.id);
    assert.equal(a.ok, true, s.id + ' adapts');
    datasets.push([s.id, a.input]);
  }
  assert.ok(datasets.length >= 7, 'every committed dataset is covered, found ' + datasets.length + ': ' + datasets.map((d) => d[0]).join(', '));
  const rnd = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const shuffle = (arr, r) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };
  for (const [name, input] of datasets) {
    const expected = JSON.stringify(analyzeOCEL(input));
    for (const seed of [3, 11, 2026]) {
      const r = rnd(seed);
      const permuted = { objects: shuffle(input.objects, r), events: shuffle(input.events, r), relations: shuffle(input.relations, r) };
      assert.equal(JSON.stringify(analyzeOCEL(permuted)), expected, name + ' under permutation seed ' + seed);
    }
    const reversed = { objects: input.objects.slice().reverse(), events: input.events.slice().reverse(), relations: input.relations.slice().reverse() };
    assert.equal(JSON.stringify(analyzeOCEL(reversed)), expected, name + ' reversed');
  }
});

test('T25 a fixture whose rows carry their own instants yields a graph carried by time, and the same-instant fixture says the opposite at reader level', async () => {
  const { discoverObjectCentric } = await import('../../../src/process/ocel/index.js');
  const a = ocelFromRepoSource('settlement-distinct-instants-2026-03');
  assert.equal(a.ok, true, a.reason);
  const d = discoverObjectCentric(analyzeOCEL(a.input));
  const order = d.objectTypes.Order;
  assert.equal(order.objects, 6);
  assert.equal(order.ties.pairs, 0, 'no two rows of an order share an instant in this fixture');
  assert.equal(order.edgesDependingOnTie, 0);
  assert.deepEqual(Object.keys(order.edges).sort(), ['Sale -> Selling fee', 'Selling fee -> Fulfilment fee'], 'the sequence is the one the timestamps carry, with no wrap edge');
  assert.equal(order.edges['Sale -> Selling fee'].count, 6, 'the count is the objects that ran that step, and every order ran it');
  assert.equal(order.edges['Selling fee -> Fulfilment fee'].count, 6);
  assert.deepEqual(order.starts, { Sale: 6 });
  assert.deepEqual(order.ends, { 'Fulfilment fee': 6 });
  assert.equal(order.tieVerdict.allEdgesDependOnTie, false);
  assert.match(order.tieVerdict.statement, /carried by the timestamps/);

  // the same-instant fixture is now the negative case, and the verdict is a sentence a reader sees, not only a per-edge flag
  const tied = discoverObjectCentric(analyzeOCEL(ocelFromRepoSource('settlement-synthetic-2026-01').input)).objectTypes.Order;
  assert.equal(tied.tieVerdict.allEdgesDependOnTie, true);
  assert.equal(tied.tieVerdict.edges, 3);
  assert.equal(tied.tieVerdict.edgesDependingOnTie, 3);
  assert.match(tied.tieVerdict.statement, /Every edge of this graph rests on ordering events the data does not order/);
  assert.match(tied.tieVerdict.statement, /artifact of that identifier/);
});

test('T26 a top-level field the contract does not read is named in the output, not dropped in silence', () => {
  const base = {
    objects: [{ id: 'O1', type: 'Order' }],
    events: [{ id: 'E1', activity: 'Sale', timestamp: '2026-01-01T00:00:00Z', objects: [{ id: 'O1', type: 'Order' }] }],
    relations: []
  };
  assert.equal(analyzeOCEL(base).diagnostics.filter((d) => d.code === 'UNSUPPORTED_INPUT_FIELD').length, 0, 'a clean input says nothing extra');
  const withO2O = Object.assign({}, base, {
    objectRelations: [{ from: 'O1', to: 'O2', qualifier: 'invoice-of' }],
    o2o: [{ source: 'O1', target: 'O2' }]
  });
  const r = analyzeOCEL(withO2O);
  const named = r.diagnostics.filter((d) => d.code === 'UNSUPPORTED_INPUT_FIELD');
  assert.deepEqual(named.map((d) => d.detail.field).sort(), ['o2o', 'objectRelations'], 'each unread field is named on its own');
  assert.equal(named[0].severity, 'warning');
  assert.match(named[0].message, /ignored and nothing in this result reflects it/);
  assert.equal(r.metrics.eventCount, 1, 'the rest of the input is still read: the field is named, not a reason to refuse the input');
});
test('T27 the peer fixture package adapts scenario by scenario, keeps their words and ids, and says NOT_EXPRESSIBLE with a reason', async () => {
  const { peerScenarios, ocelFromPeerScenario, PEER_PROVEN_OBJECT_TYPES } = await import('../../../src/process/ocel/from-peer-fixtures.js');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const ids = peerScenarios();
  assert.equal(ids.length, 28, '28 scenario directories: s01 to s25, c01, c02, x01');
  let objects = 0;
  let events = 0;
  const byType = {};
  for (const id of ids) {
    const a = ocelFromPeerScenario(id);
    assert.equal(a.ok, true, id + ' adapts: ' + (a.reason ?? ''));
    objects += a.input.objects.length;
    events += a.input.events.length;
    for (const [t, n] of Object.entries(a.mapping.objectsByType)) byType[t] = (byType[t] || 0) + n;
    assert.equal(a.mapping.relations, 0, id + ': no relation is invented');
    assert.equal(a.mapping.synthetic, true, id + ' is labelled synthetic');
    assert.equal(a.input.provenance.synthetic, true, id + ' says so in its own bytes');
  }
  assert.equal(objects, 275, 'objects across the package');
  assert.equal(events, 333, 'events across the package');
  assert.deepEqual(byType, { BankTransaction: 30, Invoice: 55, Order: 52, Payment: 17, Payout: 17, Settlement: 24, SettlementLine: 74, Claim: 6 });
  assert.deepEqual(Object.keys(byType).sort(), PEER_PROVEN_OBJECT_TYPES, 'the proven list is exactly the types the package uses, and no other');

  // their words, their ids, and no role invented on a link that has none
  const c01 = ocelFromPeerScenario('c01_peak_season_close');
  assert.deepEqual(Array.from(new Set(c01.input.events.map((e) => e.activity))).sort(), ['adjustment_posted', 'allocation_recorded', 'invoice_issued', 'order_placed', 'other:reconciliation_run', 'payment_received', 'payout_paid', 'settlement_closed', 'settlement_line_posted'], 'activity names are carried verbatim');
  assert.equal(c01.input.events.some((e) => e.objects.some((o) => 'role' in o)), false, 'no role is invented: the source carries none');
  const paymentIds = c01.input.objects.filter((o) => o.type === 'Payment').map((o) => o.id).sort();
  assert.ok(paymentIds.length > 0);
  assert.ok(paymentIds.every((id) => /^PAY-/.test(id)), 'a payment keeps its own id rather than the bank transaction id it references: ' + JSON.stringify(paymentIds));

  // a scenario this model cannot hold says so with the reason, instead of being forced through
  const dir = mkdtempSync(join(tmpdir(), 'peer-'));
  mkdirSync(join(dir, 'bad'));
  writeFileSync(join(dir, 'bad', 'events.json'), JSON.stringify({ events: [{ event_id: 'E1', type: 'order_placed', ts: '2026-01-01T00:00:00Z', objects: [{ object_id: 'X1', object_type: 'mystery' }] }] }));
  const bad = ocelFromPeerScenario('bad', { root: dir });
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /^NOT_EXPRESSIBLE: /);
  assert.match(bad.reason, /object type "mystery", which this contract has no name for/);
});

test('T28 a role missing from every link is one finding with a sample, not one finding per link', () => {
  const many = { objects: [{ id: 'O1', type: 'Order' }], events: [], relations: [] };
  for (let i = 0; i < 30; i++) {
    many.events.push({ id: 'E' + String(i).padStart(2, '0'), activity: 'Step', timestamp: '2026-01-01T00:00:0' + (i % 10) + 'Z', objects: [{ id: 'O1', type: 'Order' }] });
  }
  const r = analyzeOCEL(many);
  const role = r.diagnostics.filter((d) => d.code === 'ROLE_MISSING');
  assert.equal(role.length, 1, 'thirty roleless links are reported once');
  assert.equal(role[0].count, 30, 'and the count is the number of links');
  assert.equal(role[0].detail.totalLinks, 30);
  assert.equal(role[0].detail.collapsed, true);
  assert.equal(role[0].detail.sample.length, 5, 'the sample is bounded and deterministic');
  assert.match(role[0].message, /Every link in this input carries no role/);

  // below the threshold nothing is collapsed: a few roleless links stay individually attributable
  const few = { objects: [{ id: 'O1', type: 'Order' }], events: [
    { id: 'E1', activity: 'A', timestamp: '2026-01-01T00:00:00Z', objects: [{ id: 'O1', type: 'Order' }] },
    { id: 'E2', activity: 'B', timestamp: '2026-01-01T00:01:00Z', objects: [{ id: 'O1', type: 'Order' }] }
  ], relations: [] };
  const rf = analyzeOCEL(few);
  const roleFew = rf.diagnostics.filter((d) => d.code === 'ROLE_MISSING');
  assert.equal(roleFew.length, 1, 'two roleless links and no roles anywhere is still one finding');
  assert.equal(roleFew[0].count, 2);

  // a mixed input is not uniform, so the missing role stays attributable link by link
  const mixed = { objects: [{ id: 'O1', type: 'Order' }, { id: 'O2', type: 'Invoice' }], events: [
    { id: 'E1', activity: 'A', timestamp: '2026-01-01T00:00:00Z', objects: [{ id: 'O1', type: 'Order' }, { id: 'O2', type: 'Invoice', role: 'source_invoice' }] },
    { id: 'E2', activity: 'B', timestamp: '2026-01-01T00:01:00Z', objects: [{ id: 'O1', type: 'Order' }, { id: 'O2', type: 'Invoice', role: 'source_invoice' }] }
  ], relations: [] };
  const rm = analyzeOCEL(mixed).diagnostics.filter((d) => d.code === 'ROLE_MISSING');
  assert.equal(rm.length, 2, 'only the two roleless links are reported, one each');
  assert.deepEqual(rm.map((d) => d.detail.eventId).sort(), ['E1', 'E2']);
  assert.equal(rm.every((d) => d.detail.collapsed === undefined), true, 'a mixed input keeps per-link detail');
});
test('T29 an event that holds three object types yields every ordered type pair as its own handoff, with the direction in the fields', async () => {
  const { discoverObjectCentric } = await import('../../../src/process/ocel/index.js');
  const input = JSON.parse(readFileSync(new URL('../../../fixtures/ocel/three-type-event.json', import.meta.url), 'utf8'));
  const r = analyzeOCEL(input);
  assert.equal(r.metrics.multiObjectEvents.maxObjectsInOneEvent, 3, 'one event holds three objects of three types');
  assert.equal(r.metrics.multiObjectEvents.eventsWithMoreThanOneObject, 3);
  const d = discoverObjectCentric(r);
  const settled = d.crossType.edges.filter((e) => e.viaActivity === 'Settled');
  assert.deepEqual(settled.map((e) => e.fromType + ' -> ' + e.toType).sort(), ['Invoice -> Order', 'Invoice -> Settlement', 'Order -> Invoice', 'Order -> Settlement', 'Settlement -> Invoice', 'Settlement -> Order'], 'three types in one event are six ordered handoffs, not three pairs');
  assert.ok(settled.every((e) => e.count === 1 && e.seenOnce === true));
  assert.ok(settled.every((e) => e.pair.split(' | ').length === 2), 'each handoff keeps its unordered pair for grouping');
  const forward = settled.find((e) => e.fromType === 'Order' && e.toType === 'Settlement');
  const back = settled.find((e) => e.fromType === 'Settlement' && e.toType === 'Order');
  assert.equal(forward.fromActivity, 'Invoice issued', 'the order had reached its invoice before the settlement closed');
  assert.equal(back.fromActivity, '(start)', 'the settlement has no earlier activity, so the opposite direction is a different step');
  assert.equal(Object.values(d.objectTypes).reduce((n, o) => n + o.ties.pairs, 0), 0, 'every ordering here comes from the timestamps');
  assert.equal(Object.values(d.objectTypes).every((o) => o.tieVerdict.allEdgesDependOnTie === false), true);
});
test('T30 two objects of one type in one event is a multi-object event and not a cross-type handoff', async () => {
  const { discoverObjectCentric } = await import('../../../src/process/ocel/index.js');
  const input = JSON.parse(readFileSync(new URL('../../../fixtures/ocel/same-type-multi-object.json', import.meta.url), 'utf8'));
  const r = analyzeOCEL(input);
  assert.equal(r.metrics.multiObjectEvents.eventsWithMoreThanOneObject, 1);
  assert.equal(r.metrics.multiObjectEvents.maxObjectsInOneEvent, 2);
  const d = discoverObjectCentric(r);
  assert.deepEqual(d.crossType.edges, [], 'a handoff needs two types; the same type twice is not one');
  assert.deepEqual(Object.keys(d.objectTypes.Order.edges).sort(), ['Merged -> Shipped', 'Order placed -> Merged']);
  assert.equal(d.objectTypes.Order.objects, 2);
  const traces = r.objectTraces.map((t) => [t.objectKey, t.events.map((e) => e.activity).join(' > ')]).sort();
  assert.deepEqual(traces, [['Order:ORD-1', 'Order placed > Merged'], ['Order:ORD-2', 'Merged > Shipped']], 'the merge is carried across two objects rather than invented inside one');
  assert.equal(r.diagnostics.length, 0, 'the input is well formed, so nothing is reported');
});
test('T31 a declaration list is optional, and when it is there both mismatches are named object by object', async () => {
  const { ocelFromPeerScenario } = await import('../../../src/process/ocel/from-peer-fixtures.js');
  const own = ocelFromRepoSource('settlement-synthetic-2026-01');
  assert.equal(own.input.declarations, undefined, 'a source without an entity table declares nothing');
  assert.deepEqual(analyzeOCEL(own.input).diagnostics.filter((d) => /DECLARED|REFERENCED/.test(d.code)), [], 'and gains no diagnostic for a thing it cannot express');

  const orphan = analyzeOCEL(ocelFromPeerScenario('s19_orphan_reference').input);
  const declared = orphan.diagnostics.filter((d) => d.code === 'OBJECT_DECLARED_NOT_REFERENCED').map((d) => d.detail.objectKey);
  const referenced = orphan.diagnostics.filter((d) => d.code === 'OBJECT_REFERENCED_NOT_DECLARED').map((d) => d.detail.objectKey).sort();
  assert.deepEqual(declared, ['BankTransaction:BTX-0001'], 'an entity declared and never referenced is named');
  assert.deepEqual(referenced, ['Invoice:INV-DE-2026-0099', 'SettlementLine:SLL-9001'], 'an object that exists only because an event named it is named too');

  const hand = {
    objects: [{ id: 'O1', type: 'Order' }, { id: 'O2', type: 'Order' }],
    declarations: [{ id: 'O1', type: 'Order' }, { id: 'O3', type: 'Order' }],
    events: [{ id: 'E1', activity: 'A', timestamp: '2026-01-01T00:00:00Z', objects: [{ id: 'O1', type: 'Order', role: 'subject' }, { id: 'O2', type: 'Order', role: 'merged_into' }] }],
    relations: []
  };
  const r = analyzeOCEL(hand);
  assert.deepEqual(r.diagnostics.filter((d) => d.code === 'OBJECT_DECLARED_NOT_REFERENCED').map((d) => d.detail.objectKey), ['Order:O3']);
  assert.deepEqual(r.diagnostics.filter((d) => d.code === 'OBJECT_REFERENCED_NOT_DECLARED').map((d) => d.detail.objectKey), ['Order:O2']);
});

test('T32 an event re-delivered under the same id is dropped, and identical content under a new id is counted twice and named', () => {
  const same = JSON.parse(readFileSync(new URL('../../../fixtures/ocel/duplicate-same-id.json', import.meta.url), 'utf8'));
  const rs = analyzeOCEL(same);
  assert.equal(rs.metrics.eventCount, 2, 'the re-delivered event does not become a second event');
  assert.equal(rs.diagnostics.filter((d) => d.code === 'DUPLICATE_EVENT_DROPPED').length, 1);
  assert.deepEqual(rs.diagnostics.filter((d) => d.code === 'CONTENT_IDENTICAL_EVENTS'), [], 'the same id is not raised a second time as identical content');
  assert.deepEqual(rs.refusals, [], 'nothing is refused');

  const twin = JSON.parse(readFileSync(new URL('../../../fixtures/ocel/duplicate-content-new-id.json', import.meta.url), 'utf8'));
  const rt = analyzeOCEL(twin);
  assert.equal(rt.metrics.eventCount, 3, 'identical content under a new id is counted as its own event');
  const named = rt.diagnostics.filter((d) => d.code === 'CONTENT_IDENTICAL_EVENTS');
  assert.equal(named.length, 1);
  assert.deepEqual(named[0].detail.eventIds, ['E2', 'E3'], 'both ids are carried');
  assert.equal(named[0].count, 2);
  assert.equal(named[0].severity, 'warning', 'it is a finding, not a refusal: the data cannot say which it is');
  assert.match(named[0].message, /cannot be told from the data/);
  assert.deepEqual(rt.refusals, [], 'nothing is refused here either');
});
test('T18 the inputs the sfa side already has run through the adapter, say they are synthetic, and replay byte for byte', () => {
  const dir = new URL('../../../fixtures/ocel/expected/sources/', import.meta.url);
  assert.equal(REPO_SOURCES.length, 5, 'every source wired in the tree is listed');
  for (const s of REPO_SOURCES) {
    const a = ocelFromRepoSource(s.id);
    assert.equal(a.ok, true, s.id + ' runs: ' + (a.reason ?? ''));
    assert.equal(a.source.synthetic, true, s.id + ' is labelled synthetic in the source block');
    assert.equal(a.mapping.synthetic, true, s.id + ' is labelled synthetic in the mapping');
    assert.equal(a.mapping.label, SYNTHETIC_LABEL);
    assert.equal(a.log.meta.label, SYNTHETIC_LABEL, s.id + ' carries the reader label');
    assert.equal(a.mapping.relations, 0, s.id + ': no relation is invented from co-occurrence');
    const r = analyzeOCEL(a.input);
    assert.equal(JSON.stringify(a.input, null, 2) + '\n', readFileSync(new URL(s.id + '.ocel.json', dir), 'utf8'), s.id + ' input matches its committed copy');
    assert.equal(JSON.stringify(r, null, 2) + '\n', readFileSync(new URL(s.id + '.result.json', dir), 'utf8'), s.id + ' result matches its committed copy');
    assert.equal(r.metrics.rework.classified, false, s.id + ': no rule was supplied, so nothing is called rework');
  }

  // the invoice list is a list, not a lifecycle: one event per invoice, and the reader's refusals are carried, not dropped
  const inv = ocelFromRepoSource('vendor-invoices-2026-11');
  assert.equal(inv.read.rowsRead, 5);
  assert.equal(inv.read.rowsRefused, 2);
  assert.deepEqual(inv.read.refusals.map((x) => x.row), [5, 6], 'the two refused rows are the two the fixture README names');
  assert.equal(inv.log.events.length, 5);
  const invResult = analyzeOCEL(inv.input);
  assert.equal(invResult.metrics.eventCount, 5);
  assert.ok(invResult.objectSummaries.every((o) => o.reasons.includes('single_event_no_relation')), 'a one-row invoice has one event and no relation, and says so');

  // the planted log's repeats are the ones planted in it: 30 same-moment plus 12 later
  const planted = ocelFromRepoSource('planted-process-log');
  const pr = analyzeOCEL(planted.input);
  assert.equal(pr.metrics.repetition.byActivity.length, 1);
  assert.equal(pr.metrics.repetition.byActivity[0].activity, 'Approved');
  assert.equal(pr.metrics.repetition.objectsWithRepeatedActivity, 42);

  assert.equal(ocelFromRepoSource('no-such-source').ok, false, 'a source that is not in the tree is refused, not guessed');
});

test('T19 the same input gives a byte-identical result under any machine time zone', () => {
  /* A timestamp with no zone cannot be placed on an absolute timeline. Date.parse reads it in the machine's own zone, so
     the same file gave two different answers on two machines. The engine now refuses it. This test is the point: the same
     input, two zones, one byte-identical result. */
  const input = {
    objects: [{ id: 'INV-1', type: 'Invoice' }],
    events: [
      { id: 'E-Z', activity: 'A', timestamp: '2026-12-01T10:00:00Z', objects: [{ id: 'INV-1' }] },
      { id: 'E-OFFSET', activity: 'B', timestamp: '2026-12-01T13:00:00+02:00', objects: [{ id: 'INV-1' }] },
      { id: 'E-DAY', activity: 'C', timestamp: '2026-12-05', objects: [{ id: 'INV-1' }] },
      { id: 'E-NAIVE', activity: 'D', timestamp: '2026-12-03T10:00:00', objects: [{ id: 'INV-1' }] }
    ],
    relations: []
  };
  const script = `import { analyzeOCEL } from ${JSON.stringify(new URL('../../../src/process/ocel/index.js', import.meta.url).href)}; process.stdout.write(JSON.stringify(analyzeOCEL(JSON.parse(process.env.OCEL_INPUT))));`;
  const runIn = (tz) => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ: tz, OCEL_INPUT: JSON.stringify(input) },
      encoding: 'utf8'
    });
    assert.equal(r.status, 0, tz + ': ' + (r.stderr || ''));
    return r.stdout;
  };
  const utc = runIn('UTC');
  for (const tz of ['Africa/Cairo', 'Asia/Kolkata', 'America/Los_Angeles']) {
    assert.equal(runIn(tz), utc, 'the result under ' + tz + ' differs from UTC');
  }
  const r = JSON.parse(utc);
  assert.deepEqual(r.refusals.map((x) => x.code), ['REFUSED_TIMESTAMP_WITHOUT_ZONE'], 'the naive timestamp is refused, not read in some zone');
  assert.equal(r.refusals[0].subject.eventId, 'E-NAIVE');
  assert.equal(r.metrics.eventCount, 3, 'the three placeable events are kept');
  assert.equal(r.eventCoverage.totalEvents, 3);
  assert.deepEqual(traceOf(r, 'Invoice:INV-1').events.map((e) => e.eventId), ['E-Z', 'E-OFFSET', 'E-DAY'], '10:00Z, then 13:00+02:00 which is 11:00Z, then the day-only 5 December');
});

test('T20 an unrecognised field is named in a diagnostic instead of being dropped in silence', () => {
  /* Two events that differ only in an amount field used to collapse as an identical duplicate, and the output said the
     data agreed. The field is still not carried (there is no money in this contract), but the caller is told it was
     dropped. A refusal is wrong: an extra field is not necessarily an error. Silence is wrong too. */
  const ev = { id: 'EV-1', activity: 'Paid', timestamp: at('10:00'), amountCents: 500, currency: 'EUR', objects: [{ id: 'INV-1', role: 'invoice', note: 'x' }] };
  const input = {
    objects: [{ id: 'INV-1', type: 'Invoice', status: 'open' }],
    events: [ev, { ...ev, amountCents: 900 }],
    relations: []
  };
  const r = analyzeOCEL(input);
  const byCode = (code) => r.diagnostics.filter((d) => d.code === code);
  const eventFields = byCode('UNRECOGNISED_EVENT_FIELD').flatMap((d) => d.detail.fields);
  const objectFields = byCode('UNRECOGNISED_OBJECT_FIELD').flatMap((d) => d.detail.fields);
  const linkFields = byCode('UNRECOGNISED_EVENT_OBJECT_FIELD').flatMap((d) => d.detail.fields);
  assert.deepEqual(eventFields.sort(), ['amountCents', 'currency'], 'both dropped event fields are named');
  assert.deepEqual(objectFields, ['status'], 'the dropped object field is named');
  assert.deepEqual(linkFields, ['note'], 'the dropped link field is named');
  assert.ok(byCode('UNRECOGNISED_EVENT_FIELD').some((d) => d.count === 2), 'the field is reported once per event that carries it');
  const text = JSON.stringify(r);
  assert.equal(text.includes('500'), false, 'no value of a dropped field reaches the output');
  assert.equal(text.includes('900'), false, 'including the corrected one');
  assert.ok(byCode('DUPLICATE_EVENT_DROPPED').length, 'the identical duplicate is still dropped');
  assert.equal(r.refusals.length, 0, 'an extra field is not a refusal');
});

test('T21 the settlement source proves Order and Settlement only, and its relationships are the right ones', () => {
  const a = ocelFromRepoSource('settlement-synthetic-2026-01');
  assert.equal(a.ok, true, a.reason);
  assert.deepEqual(Object.keys(a.provenance.objectsByType).sort(), ['Order', 'Settlement'], 'the source proves two types and no more');
  assert.equal(a.provenance.objectsByType.Order, 30);
  assert.equal(a.provenance.objectsByType.Settlement, 1);
  for (const t of ['Payout', 'BankTransaction', 'Claim', 'Payment']) {
    assert.equal(a.provenance.objectsByType[t], undefined, t + ' is not assumed from a settlement file');
  }
  const r = analyzeOCEL(a.input);
  assert.equal(r.metrics.relationCount, 0, 'no relation is invented from co-occurrence');
  assert.equal(r.metrics.multiObjectEvents.eventsWithMoreThanOneObject, 90);
  assert.equal(r.metrics.multiObjectEvents.shareOfEvents, 1);
  assert.equal(r.metrics.multiObjectEvents.maxObjectsInOneEvent, 2);
  assert.equal(r.eventCoverage.sharedEvents, 90);
  const settlement = r.objectSummaries.find((s) => s.type === 'Settlement');
  assert.equal(settlement.eventCount, 90, 'the settlement object is in every row');
  for (const o of r.objectSummaries.filter((s) => s.type === 'Order')) assert.equal(o.eventCount, 3, o.objectKey + ' carries its own three rows');
  const orderTrace = r.objectTraces.find((t) => t.type === 'Order');
  assert.equal(orderTrace.events.length, 3);
  assert.ok(orderTrace.events.every((e) => e.sharedWith.length === 1 && e.sharedWith[0] === settlement.objectKey), 'every order event is shared with the one settlement and nothing else');
});

test('T22 the differential surface and the OCEL 2.0 export are defined here, and Ocelescope is never claimed as run', async () => {
  const { comparisonSurface, toOCEL2 } = await import('../../../tools/ocel-diff.mjs');
  const a = ocelFromRepoSource('vendor-invoices-2026-11');
  const s = comparisonSurface(a.input);
  assert.deepEqual(Object.keys(s).sort(), ['deliveredEvents', 'diagnostics', 'distinctEvents', 'eventToObjectLinks', 'eventTypes', 'multiObjectEvents', 'objectToObjectRelations', 'objectTypes', 'refusals', 'variantsByObjectType']);
  assert.deepEqual(s.objectTypes, { Order: 5 });
  assert.deepEqual(s.objectToObjectRelations, {});
  assert.equal(s.multiObjectEvents.eventsWithMoreThanOneObject, 0, 'one object per event is not object-centric, and the surface says so instead of implying otherwise');
  const o = toOCEL2(a.input);
  assert.equal(o.events.length, 5);
  assert.deepEqual(o.objectTypes, [{ name: 'Order', attributes: [] }]);
  assert.equal(o.events[0].relationships.length, 1);
  assert.ok(o.events.every((e) => typeof e.time === 'string' && e.time.endsWith('Z')), 'every exported time carries a zone');
});

test('T23 one harness for any second implementation: a surface agrees with itself, and a wrong relationship is caught', async () => {
  const { comparisonSurface, compareSurfaces, surfaceFromOCEL2, toOCEL2 } = await import('../../../tools/ocel-diff.mjs');
  const a = ocelFromRepoSource('settlement-synthetic-2026-01');
  const ours = comparisonSurface(a.input);
  assert.deepEqual(compareSurfaces(ours, ours), [], 'a surface agrees with itself, so a difference is never the harness talking');

  const doc = toOCEL2(a.input);
  const settlement = doc.objects.find((o) => o.type === 'Settlement');
  const victim = doc.events.find((e) => e.relationships.length === 2);
  victim.relationships = victim.relationships.filter((r) => r.objectId !== settlement.id);
  const diffs = compareSurfaces(ours, surfaceFromOCEL2(doc));
  assert.ok(diffs.some((d) => d.path === 'eventToObjectLinks.source_settlement:Settlement'), 'the missing settlement link is caught: ' + JSON.stringify(diffs.map((d) => d.path)));
  assert.ok(diffs.some((d) => d.path.startsWith('multiObjectEvents')), 'and the object-centric share moves with it');

  /* An OCEL 2.0 export carries structure, not conclusions: the variant signatures and the distinct-event count are that
     engine's own analysis and have to come from it, so the harness reports them as differences rather than inventing them. */
  const roundTrip = compareSurfaces(ours, surfaceFromOCEL2(toOCEL2(a.input)));
  assert.deepEqual(Array.from(new Set(roundTrip.map((d) => d.path.split('.')[0]))).sort(), ['distinctEvents', 'multiObjectEvents', 'variantsByObjectType'], 'the structure round-trips exactly; only what an export cannot carry differs');
});

test('T24 object-centric discovery, conformance and cross-type handoffs, per object type and with counts', async () => {
  const { discoverObjectCentric, checkConformance } = await import('../../../src/process/ocel/index.js');
  const a = ocelFromRepoSource('settlement-synthetic-2026-01');
  const r = analyzeOCEL(a.input);
  const d = discoverObjectCentric(r);

  // discovered per object type, not per case: the same rows are two different processes
  assert.deepEqual(Object.keys(d.objectTypes).sort(), ['Order', 'Settlement']);
  const order = d.objectTypes.Order;
  assert.equal(order.objects, 30);
  assert.equal(order.objectsWithEdges, 30);
  assert.deepEqual(order.edges['Selling fee -> Fulfilment fee'], { from: 'Selling fee', to: 'Fulfilment fee', count: 30, seenOnce: false, dependsOnTie: true, tieCount: 30 });
  /* Every row of an order carries the same instant in this fixture, so the order's internal sequence has no order in the
     data at all: it is decided by event id, which is deterministic and arbitrary. The graph says so per edge instead of
     presenting the order as a process, and 29 orders open on Sale while one opens on its fee line for exactly that reason. */
  assert.deepEqual(order.edges['Sale -> Selling fee'], { from: 'Sale', to: 'Selling fee', count: 29, seenOnce: false, dependsOnTie: true, tieCount: 29 });
  assert.deepEqual(order.edges['Fulfilment fee -> Sale'], { from: 'Fulfilment fee', to: 'Sale', count: 1, seenOnce: true, dependsOnTie: true, tieCount: 1 });
  assert.deepEqual(order.starts, { Sale: 29, 'Selling fee': 1 });
  assert.deepEqual(order.ends, { 'Fulfilment fee': 29, Sale: 1 });
  assert.equal(order.edgesSeenOnce, 1, 'the edge that rests on one observation says so');

  // ties are counted, named per object type, and every edge that rests on one is flagged
  assert.equal(order.ties.pairs, 60, 'two shared moments per order, three rows each');
  assert.equal(order.ties.objects.length, 30, 'every order has rows that share a moment');
  assert.equal(order.edgesDependingOnTie, 3, 'all three of the order graph edges rest on an event id rather than on time');
  assert.deepEqual(order.ties.byEdge, { 'Fulfilment fee -> Sale': 1, 'Sale -> Selling fee': 29, 'Selling fee -> Fulfilment fee': 30 });
  assert.match(order.ties.note, /ordered by event id/);
  assert.equal(order.ties.note.indexOf('arbitrary') > 0, true, 'the note says the choice is arbitrary, not just deterministic');

  // the settlement is its own type and its own graph: every row of the file in posting order, ties included
  const set = d.objectTypes.Settlement;
  assert.equal(set.objects, 1);
  assert.equal(set.edgeCount, 4);
  assert.deepEqual(set.edges['Fulfilment fee -> Sale'], { from: 'Fulfilment fee', to: 'Sale', count: 29, seenOnce: false, dependsOnTie: true, tieCount: 21 });
  assert.deepEqual(set.edges['Sale -> Sale'], { from: 'Sale', to: 'Sale', count: 1, seenOnce: true, dependsOnTie: false, tieCount: 0 });
  assert.equal(set.ties.pairs, 80, '90 rows in posting order, 80 shared moments');
  assert.equal(set.edges['Sale -> Sale'].dependsOnTie, false, 'an edge that does not rest on a tie is marked as not resting on one');
  assert.equal(set.edgesDependingOnTie, 3);

  // conformance: every object replayed against its own type's graph
  const c = checkConformance(r, d);
  assert.equal(c.conforming, 31);
  assert.equal(c.deviating, 0, JSON.stringify(c.deviationCounts));

  // cross-type handoffs are measured edges, not a claim
  assert.equal(d.crossType.sharedEvents, 90);
  const handoffs = d.crossType.edges.filter((e) => e.fromType === 'Order' && e.toType === 'Settlement' && e.viaActivity === 'Sale');
  assert.ok(handoffs.length, JSON.stringify(d.crossType.edges.slice(0, 3)));
  assert.deepEqual(handoffs.map((e) => [e.fromActivity, e.count]).sort(), [['(start)', 29], ['Fulfilment fee', 1]], 'the direction is the type fields, and the one tie shows up in the edge');
  assert.equal(handoffs[0].pair, 'Order | Settlement', 'the unordered pair is separate from the direction');
  const back = d.crossType.edges.filter((e) => e.fromType === 'Settlement' && e.toType === 'Order' && e.viaActivity === 'Sale');
  assert.ok(back.length, 'the opposite direction is its own edge, not the same row read backwards');
  assert.deepEqual(back.map((e) => [e.fromActivity, e.toActivity, e.count]).sort(), [['Fulfilment fee', '(end)', 1], ['Fulfilment fee', 'Selling fee', 28], ['Sale', 'Selling fee', 1]], 'the order moves on to its fee line after the handoff, in its own direction');

  // conformance against a model discovered from the same log can only catch impossible replay, so the deviation case below
  // discovers the model on one order and replays a second one against it
  const base = analyzeOCEL({
    objects: [{ id: 'O1', type: 'Order' }],
    events: [
      { id: 'A1', activity: 'Placed', timestamp: '2026-12-01T09:00:00Z', objects: [{ id: 'O1', role: 'subject' }] },
      { id: 'A2', activity: 'Picked', timestamp: '2026-12-01T10:00:00Z', objects: [{ id: 'O1', role: 'subject' }] },
      { id: 'A3', activity: 'Shipped', timestamp: '2026-12-01T11:00:00Z', objects: [{ id: 'O1', role: 'subject' }] }
    ],
    relations: []
  });
  const model = discoverObjectCentric(base);
  assert.deepEqual(Object.keys(model.objectTypes.Order.edges).sort(), ['Picked -> Shipped', 'Placed -> Picked']);
  const both = analyzeOCEL({
    objects: [{ id: 'O1', type: 'Order' }, { id: 'O2', type: 'Order' }],
    events: [
      { id: 'A1', activity: 'Placed', timestamp: '2026-12-01T09:00:00Z', objects: [{ id: 'O1', role: 'subject' }] },
      { id: 'A2', activity: 'Picked', timestamp: '2026-12-01T10:00:00Z', objects: [{ id: 'O1', role: 'subject' }] },
      { id: 'A3', activity: 'Shipped', timestamp: '2026-12-01T11:00:00Z', objects: [{ id: 'O1', role: 'subject' }] },
      { id: 'B1', activity: 'Placed', timestamp: '2026-12-01T09:00:00Z', objects: [{ id: 'O2', role: 'subject' }] },
      { id: 'B2', activity: 'Shipped', timestamp: '2026-12-01T11:00:00Z', objects: [{ id: 'O2', role: 'subject' }] }
    ],
    relations: []
  });
  const sc = checkConformance(both, model);
  assert.equal(sc.deviating, 1, JSON.stringify(sc.deviationCounts));
  assert.equal(sc.conforming, 1);
  const o2 = sc.objects.find((o) => o.objectKey === 'Order:O2');
  assert.equal(o2.conforms, false);
  assert.deepEqual(o2.deviations.map((x) => x.kind + ':' + (x.from ?? '') + '->' + (x.to ?? '')), ['skipped_activity:Placed->Shipped'], 'Picked is the only path from Placed to Shipped, so it was skipped here');
  assert.equal(sc.deviationCounts.skipped_activity, 1);
});
