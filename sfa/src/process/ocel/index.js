// Object-centric process intelligence: the experimental entry point.
//
// analyzeOCEL(input, options) -> { objectSummaries, objectTraces, variants, eventCoverage, metrics, diagnostics, refusals }
// The result always carries exactly these seven keys, in this order, and is a pure function of the input:
// permuting objects, events or relations cannot change a byte of it.
//
// INPUT
//   objects:   [{ id, type }]                 type is free text; CANONICAL_OBJECT_TYPES lists the seven registry types.
//   events:    [{ id, activity, timestamp, precision?, objects: [{ id, type?, role? }] }]
//             timestamp must carry a time zone (Z or +02:00) or be a bare 'YYYY-MM-DD'. A timestamp with a time of day and
//             no zone is REFUSED_TIMESTAMP_WITHOUT_ZONE: Date.parse would read it in the machine's own zone, so the same
//             file would give two different answers on two machines. A bare date is a day at UTC midnight, precision
//             'day'. Event ids are unique. precision is 'time' or 'day'; when it is absent a bare 'YYYY-MM-DD' timestamp is
//             a day and anything else is a moment. A precision the engine does not know is kept as null and every wait that
//             touches it is refused.
//             A field this contract does not define on an event, an object or an event's object link is not carried, and
//             is named in an UNRECOGNISED_EVENT_FIELD, UNRECOGNISED_OBJECT_FIELD or UNRECOGNISED_EVENT_OBJECT_FIELD
//             diagnostic. It is not a refusal: an extra field is not necessarily an error, but dropping it in silence is.
//             An event is not tied to one case: it lists every object it touched, with the role each object played.
//             A bare { id } link is resolved only when exactly one registered object carries that id; otherwise the
//             link is reported as unknown or ambiguous and is not made. No type is ever guessed.
//   relations: [{ type, from, to }]           from/to are { id, type? } or a bare id. Typed, many-to-many.
//
// OUTPUT
//   objectSummaries  one row per registered object: objectKey ("Type:id"), eventCount, relationCount, first/last event,
//                    duration, waitMs, activities, variantKey, rework, disconnected, isolated, reasons[] (why it is
//                    incomplete: no_events, broken_relation_endpoint, single_event_no_relation, ...).
//   objectTraces     the same objects with their ordered event list: eventId, activity, timestamp, role this object
//                    played, and sharedWith (the other objects in that event). Order: timestamp, then event id.
//   variants         [{ key, activities, objectCount, objectKeys, objectTypes }] one row per distinct activity
//                    sequence, most objects first, ties by key. A variant belongs to objects, not to a case.
//   eventCoverage    totals and reference accounting: resolved, unknown, ambiguous and type-mismatched references,
//                    events with no resolvable object, objects with and without events, shared events, coverage ratio.
//   metrics          counts (objects, events, relations, activities, variants), per-type and per-activity counts,
//                    events per object, waiting time, repetition, rework, order dependence, late event count.
//                    repetition counts an activity that happens more than once inside one object's own trace, by name and
//                    with the objects it happened in. rework is a classification, not a count: it is made only when the
//                    caller supplies options.reworkRule, the rule is echoed by name in the output, and without a rule the
//                    output says the classification was not attempted and why. No threshold is invented.
//                    orderDependence says whether late-arrival detection was on and lists any finding that depends on the
//                    order the caller listed the events in. With the default options that list is empty.
//                    Waiting time obeys one rule: a wait is computed only between two events of the same
//                    precision. A wait that runs between a moment and a day, or touches an unknown precision, is refused
//                    and counted in waitingTime.refusedWaits, never coarsened into an exact duration. A day-precision
//                    wait is reported under byPrecision.day with resolution 'day'.
//   diagnostics      [{ code, severity, message, detail, count }] findings that do not stop the analysis, including
//                    WAIT_REFUSED_MIXED_PRECISION, WAIT_REFUSED_UNKNOWN_PRECISION, EVENT_PRECISION_UNREADABLE and the
//                    UNRECOGNISED_*_FIELD codes that name a field which was dropped.
//   refusals         [{ code, message, subject, count }] input the engine declined to process, and why. Refused input
//                    is excluded from every number above rather than repaired. Codes: REFUSED_INVALID_INPUT,
//                    REFUSED_INVALID_OBJECT, REFUSED_INVALID_EVENT, REFUSED_INVALID_RELATION, REFUSED_AMBIGUOUS_RELATION,
//                    REFUSED_CONFLICTING_EVENT_DUPLICATE, REFUSED_TIMESTAMP_WITHOUT_ZONE.
//
// OPTIONS
//   detectLateArrivals: false  off by default, because it is the one finding that is about the order the caller listed
//                            the events in and not about the process. Set true to report events that arrive after a later
//                            event; metrics.orderDependence then names the finding as order-dependent and opted in.
//   reworkRule: null         no rule, no rework classification. Supply { name, kind, ... } to classify repeats:
//                            kind 'repeat_count' with minRepeats (1 = a second occurrence counts), or kind 'repeat_within'
//                            with maxGapMs (a repeat within that many milliseconds of the previous one). Optional
//                            activities restricts the rule to named activities. name is required and appears in the output.
//   maxDiagnostics: 5000     caps the diagnostics array; metrics.diagnosticsTruncated says when it was hit.
//
// QUERIES (createOCELGraph(input, options) returns the same analysis plus)
//   getObjectHistory(ref)              an object's event history, in order, with roles and sharedWith
//   getEventObjects(eventId)           the objects connected to one event, with their roles
//   traverseRelations(ref, { types, direction: 'out'|'in'|'both', depth })   typed traversal, deterministic order
//   findIncompletePaths()              objects that are disconnected, isolated or end on a broken relation
//
// from-log.js adapts the existing case-centric event log (sfa/src/process/from-settlement.js) into this input: one case id
// becomes an Order, the settlement a row came from becomes a Settlement, and each event keeps the precision the reader
// gave it. sfa/tools/ocel-from-settlement.mjs runs that path on a settlement file.
//
// from-sources.js runs the same adapter over every input the sfa side already produces or consumes in this tree: the
// settlement fixtures through the repository reader, the generic invoice list through the csv-generic connector, and the
// synthetic order log the Process page renders (src/process/planted.js). Each source is synthetic and says so.
// sfa/tools/ocel-from-sources.mjs runs all of them.
//
// This module is experimental and is imported by nothing in src/ or sfa/src/. It changes no production behaviour.
export {
  VERSION,
  OUTPUT_KEYS,
  CANONICAL_OBJECT_TYPES,
  DEFAULT_OPTIONS,
  analyzeOCEL,
  createOCELGraph,
  OCELGraph,
  ObjectRegistry
} from './engine.js';
export { discoverObjectCentric, crossTypeHandoffs, checkConformance } from './discovery.js';
export { ocel2ToEngineInput, OCEL2_NOTES } from './from-ocel2.js';
