// An OCEL 2.0 JSON log read into this contract's input.
//
// The log is a standard export with three shapes our contract does not have: events name objects by id through
// `relationships` with an empty qualifier, objects carry attributes stamped with a time, and object-to-object links live
// on the objects. These tests hold the reader to one rule: everything the log states is either carried or counted, and
// nothing is dropped in silence. fixtures/ocel/ocel2-two-orders.json is the file they read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ocel2ToEngineInput, OCEL2_NOTES, analyzeOCEL, createOCELGraph } from '../../../src/process/ocel/index.js';

const file = () => JSON.parse(readFileSync(new URL('../../../fixtures/ocel2/ocel2-two-orders.json', import.meta.url), 'utf8'));
const codes = (rows) => rows.map((x) => x.code);
const read = (doc = file()) => ocel2ToEngineInput(doc);
const withLinkTo = (id) => {
  const doc = file();
  doc.events[0].relationships.push({ objectId: id, qualifier: '' });
  return doc;
};

test('O01 objects, events and their links are carried with the type the log states, and counted', () => {
  const r = read();
  assert.deepEqual([r.counts.objects, r.counts.events, r.counts.links], [5, 6, 11]);
  assert.deepEqual(r.counts.objectTypes, 3);
  assert.deepEqual(r.input.objects[2], { id: 'demo::invoice:INV-1', type: 'invoice' });
  const ev3 = r.input.events.find((e) => e.id === 'EV-3');
  assert.deepEqual(ev3.objects, [{ id: 'demo::invoice:INV-1', type: 'invoice' }, { id: 'demo::order:O-1', type: 'order' }]);
  assert.equal(ev3.objects[0].role, undefined, 'the log states an empty qualifier, so no role is invented');
  assert.equal(ev3.activity, 'invoice_issued');
  assert.equal(ev3.timestamp, '2026-01-05T09:12:00+01:00');
});

test('O02 an object-to-object link becomes a typed relation the engine counts and can traverse', () => {
  const r = read();
  assert.equal(r.counts.objectToObjectLinks, 4);
  assert.equal(r.counts.objectToObjectWithoutQualifier, 1, 'INV-2 names its order with no qualifier');
  assert.deepEqual(r.input.relations[0], { type: 'order_ids', from: 'demo::invoice:INV-1', to: 'demo::order:O-1' });
  const a = analyzeOCEL(r.input);
  assert.equal(a.metrics.relationCount, 3, 'three typed relations; the one with no qualifier is named and not loaded');
  assert.deepEqual(a.metrics.relationTypeCounts, { invoice_ids: 2, order_ids: 1 });
  const g = createOCELGraph(r.input);
  assert.deepEqual(g.traverseRelations('settlement:demo::settlement:SET-1', { types: ['invoice_ids'], direction: 'out' }).visited.map((v) => v.objectKey).sort(), ['invoice:demo::invoice:INV-1', 'invoice:demo::invoice:INV-2']);
});

test('O03 a relationship naming an object that is not in the log reaches the engine, which names it', () => {
  const r = read();
  assert.equal(r.counts.missingLinks, 1);
  assert.deepEqual(r.missingLinkTargets, ['demo::settlement_line:SL-ABSENT']);
  assert.equal(r.input.events[5].objects[1].type, undefined, 'no type is guessed for an object the log does not hold');
  const a = analyzeOCEL(r.input);
  const unknown = a.diagnostics.filter((x) => x.code === 'UNKNOWN_OBJECT_REFERENCE');
  assert.equal(unknown.length, 1);
  assert.equal(unknown[0].detail.objectId, 'demo::settlement_line:SL-ABSENT');
  assert.equal(unknown[0].detail.eventId, 'EV-6');
  assert.equal(a.eventCoverage.unknownReferences, 1);
  // the same document with the object present: the finding is gone, so the check can come out false
  const doc = file();
  doc.objects.push({ id: 'demo::settlement_line:SL-ABSENT', type: 'settlement_line', attributes: [], relationships: [] });
  assert.deepEqual(analyzeOCEL(read(doc).input).diagnostics.filter((x) => x.code === 'UNKNOWN_OBJECT_REFERENCE'), []);
});

test('O04 an object-to-object link with no qualifier is carried without a type and named, not dropped', () => {
  const a = analyzeOCEL(read().input);
  const diag = a.diagnostics.filter((x) => x.code === 'RELATION_WITHOUT_TYPE');
  assert.equal(diag.length, 1);
  assert.deepEqual([diag[0].detail.from, diag[0].detail.to], ['demo::invoice:INV-2', 'demo::order:O-2']);
  assert.equal(a.metrics.relationCount, 3, 'the other three relations are loaded');
});

test('O05 an attribute stamped 1970-01-01 is counted as "no time", and no date in 1970 reaches the engine', () => {
  const r = read();
  assert.equal(r.counts.attributesWithEpochTime, 5);
  assert.ok(r.notes.some((n) => n.includes(OCEL2_NOTES.attributeTimeEpoch) && n.includes('"no time"')));
  assert.equal(JSON.stringify(r.input).includes('1970'), false);
});

test('O06 the reader says in words what it carried and what it could not', () => {
  const r = read();
  assert.deepEqual(r.notes, [
    '1 relationship names an object that is not in the log; the link is handed to the engine with that id and no type, so the engine reports the reference it could not resolve rather than the reader dropping it',
    '4 object-to-object links are carried as 4 relations, typed by the qualifier the log states; 1 of them states no qualifier and is carried without a type, for the engine to name',
    '5 attributes carry 1970-01-01T00:00:00Z, which the exporting side uses for "no time"'
  ]);
  const clean = read({ objectTypes: [], eventTypes: [], objects: [], events: [] });
  assert.deepEqual(clean.notes, []);
  assert.deepEqual(clean.input, { objects: [], events: [], relations: [] });
});

test('O07 the same document read twice is the same bytes, and the order of the objects in the file does not change the analysis', () => {
  const once = read();
  const twice = read();
  assert.equal(JSON.stringify(once.input), JSON.stringify(twice.input));
  const shuffled = file();
  shuffled.objects.reverse();
  shuffled.events.reverse();
  assert.equal(JSON.stringify(analyzeOCEL(read(shuffled).input)), JSON.stringify(analyzeOCEL(once.input)));
  assert.equal(JSON.stringify(read(shuffled).input.relations).length > 0, true);
});

test('O08 a document that is not an OCEL 2.0 object is refused in words, not thrown', () => {
  assert.deepEqual(ocel2ToEngineInput(null).input, null);
  assert.deepEqual(ocel2ToEngineInput('nope').notes, ['the file is not an OCEL 2.0 JSON object']);
  assert.equal(codes([]).length, 0);
});
