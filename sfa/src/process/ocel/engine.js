/*
 * Object-Centric Process Intelligence engine (experimental, isolated).
 *
 * Design rules this file obeys on purpose:
 *  - Zero dependencies, ES modules, no network, no filesystem, no clock, no randomness.
 *    The output is a pure function of the input, so permuting input arrays cannot
 *    change a single byte of the result. That is why nothing here reports an input
 *    position: a position is not a property of the data. Identical problems are
 *    counted, not repeated.
 *  - No Case ID. An event carries a list of (object, role) links, an object can sit
 *    in many events, and one event can join many objects of different types.
 *  - Missing and ambiguous references are reported, never silently repaired.
 */

export const VERSION = '0.1.0-experimental';

export const OUTPUT_KEYS = Object.freeze([
  'objectSummaries',
  'objectTraces',
  'variants',
  'eventCoverage',
  'metrics',
  'diagnostics',
  'refusals'
]);

export const CANONICAL_OBJECT_TYPES = Object.freeze([
  'Order',
  'Invoice',
  'Settlement',
  'Payment',
  'Payout',
  'BankTransaction',
  'Claim'
]);

export const REWORK_RULE_KINDS = Object.freeze(['repeat_count', 'repeat_within']);

export const DEFAULT_OPTIONS = Object.freeze({
  /* Off by default. Late arrival is a statement about the order the caller listed the events in, not about the process,
     so it is the one finding that can move when the same events arrive in another order. It is opt-in and, when it is on,
     metrics.orderDependence names it. */
  detectLateArrivals: false,
  /* No rule, no classification. A repeat is counted either way (metrics.repetition); calling a repeat rework needs a rule
     the caller supplies. There is no default threshold: a number the engine invented would look like a finding. */
  reworkRule: null,
  maxDiagnostics: 5000
});

/* ------------------------------------------------------------------ *
 * small pure helpers
 * ------------------------------------------------------------------ */

function cmpStr(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function normId(v) {
  if (typeof v === 'string') {
    const s = v.trim();
    return s.length ? s : null;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

function normType(v) {
  return normId(v);
}

const TS_WITH_ZONE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/;
const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/* An event's instant must not depend on where the code runs. Date.parse reads a timestamp with no zone in the machine's
   own zone, so the same file gave two different answers on two machines (2026-12-01T10:00:00 was 10:00Z under TZ=UTC
   and 08:00Z under TZ=Africa/Cairo). A timestamp that carries an offset is an instant; a bare date is a day at UTC
   midnight; anything else is refused rather than read in some zone. */
function placeTimestamp(ts) {
  if (typeof ts !== 'string' || ts.trim() === '') return { ms: null, reason: 'TIMESTAMP_MISSING' };
  const t = ts.trim();
  if (BARE_DATE.test(t) || TS_WITH_ZONE.test(t)) {
    const ms = Date.parse(t);
    return Number.isFinite(ms) ? { ms: ms, reason: null } : { ms: null, reason: 'TIMESTAMP_UNREADABLE' };
  }
  return { ms: null, reason: 'TIMESTAMP_WITHOUT_ZONE' };
}

const INPUT_FIELDS = Object.freeze(['objects', 'events', 'relations', 'provenance', 'declarations']);
const EVENT_FIELDS = Object.freeze(['id', 'activity', 'timestamp', 'precision', 'objects']);
const OBJECT_FIELDS = Object.freeze(['id', 'type']);
const EVENT_OBJECT_FIELDS = Object.freeze(['id', 'type', 'role']);
const unrecognised = (obj, known) => Object.keys(obj).filter(function (k) {
  return known.indexOf(k) === -1;
}).sort(cmpStr);

const PRECISIONS = Object.freeze(['time', 'day']);

/* A timestamp known only to the day is not a moment. Declared precision wins; a bare 'YYYY-MM-DD' is a day;
   anything else with a readable timestamp is a moment. A declaration the engine does not know is not guessed
   at: it stays null, and every wait that touches it is refused. */
function precisionOf(declared, ts) {
  if (declared === 'time' || declared === 'day') return { precision: declared, problem: null };
  if (declared === undefined || declared === null || declared === '') {
    const isDay = typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ts.trim());
    return { precision: isDay ? 'day' : 'time', problem: null };
  }
  return { precision: null, problem: 'unreadable_precision' };
}

function round(n, places) {
  if (!Number.isFinite(n)) return null;
  const f = Math.pow(10, places === undefined ? 3 : places);
  return Math.round(n * f) / f;
}

function sortedUnique(arr) {
  const out = arr.slice().sort(cmpStr);
  const res = [];
  for (const v of out) {
    if (res.length === 0 || res[res.length - 1] !== v) res.push(v);
  }
  return res;
}

function normalizeEventObject(entry) {
  if (typeof entry === 'string' || typeof entry === 'number') {
    const id = normId(entry);
    return id ? { id, type: null, role: null } : null;
  }
  if (!isPlainObject(entry)) return null;
  const id = normId(entry.id !== undefined ? entry.id : entry.objectId);
  if (!id) return null;
  return {
    id,
    type: entry.type === undefined || entry.type === null ? null : normType(entry.type),
    role: entry.role === undefined || entry.role === null ? null : normId(entry.role)
  };
}

function normalizeEndpoint(v) {
  if (typeof v === 'string' || typeof v === 'number') {
    const id = normId(v);
    return id ? { id, type: null } : null;
  }
  if (!isPlainObject(v)) return null;
  const id = normId(v.id !== undefined ? v.id : v.objectId);
  if (!id) return null;
  return { id, type: v.type === undefined || v.type === null ? null : normType(v.type) };
}

/* ------------------------------------------------------------------ *
 * object registry
 * ------------------------------------------------------------------ */

export class ObjectRegistry {
  constructor() {
    this.byKey = new Map(); // "Type:id" -> { id, type, declaredIndex }
    this.byId = new Map();  // id -> [key, ...] sorted
  }

  static keyOf(type, id) {
    return type + ':' + id;
  }

  add(id, type, declaredIndex) {
    const key = ObjectRegistry.keyOf(type, id);
    if (this.byKey.has(key)) return { key, duplicate: true };
    this.byKey.set(key, { key, id, type, declaredIndex });
    const list = this.byId.get(id) || [];
    list.push(key);
    list.sort(cmpStr);
    this.byId.set(id, list);
    return { key, duplicate: false };
  }

  has(key) {
    return this.byKey.has(key);
  }

  get(key) {
    return this.byKey.get(key) || null;
  }

  all() {
    const out = Array.from(this.byKey.values());
    out.sort(function (a, b) {
      return cmpStr(a.type, b.type) || cmpStr(a.id, b.id);
    });
    return out;
  }

  /*
   * status: resolved | unknown | ambiguous | type_mismatch
   * A bare id that matches objects of more than one type is ambiguous, never guessed.
   */
  resolve(ref) {
    if (!ref || !ref.id) return { status: 'unknown', id: ref ? ref.id : null, candidates: [] };
    if (ref.type) {
      const key = ObjectRegistry.keyOf(ref.type, ref.id);
      if (this.byKey.has(key)) return { status: 'resolved', key: key, candidates: [key] };
      const others = (this.byId.get(ref.id) || []).slice();
      if (others.length) return { status: 'type_mismatch', key: null, candidates: others };
      return { status: 'unknown', key: null, candidates: [] };
    }
    const cands = (this.byId.get(ref.id) || []).slice();
    if (cands.length === 1) return { status: 'resolved', key: cands[0], candidates: cands };
    if (cands.length === 0) return { status: 'unknown', key: null, candidates: [] };
    return { status: 'ambiguous', key: null, candidates: cands };
  }

  /* accepts "Invoice:INV-1" or a bare id */
  resolveAny(v) {
    if (typeof v !== 'string') return { status: 'unknown', key: null, candidates: [] };
    if (this.byKey.has(v)) return { status: 'resolved', key: v, candidates: [v] };
    return this.resolve({ id: v, type: null });
  }
}

/* ------------------------------------------------------------------ *
 * graph
 * ------------------------------------------------------------------ */

export class OCELGraph {
  constructor(input, options) {
    this.options = Object.assign({}, DEFAULT_OPTIONS, options || {});
    this.input = input;
    this.registry = new ObjectRegistry();
    this.diagnostics = [];
    this.refusals = [];
    this._diagIndex = new Map();
    this._refuseIndex = new Map();
    this.rawEvents = [];   // accepted events in input order
    this.events = new Map(); // id -> event
    this.relationList = [];
    this.traces = new Map(); // objectKey -> [eventId...]
    this.lateEventIds = [];
    this.invalid = false;
    this._analysis = null;
    this._parse();
  }

  /* ---------------- diagnostics / refusals ---------------- */

  /* An input position is not a property of the data: it changes when the caller
     reorders the same input. Positions are dropped and identical findings are
     counted, so the result is the same for every permutation of the input. */
  static _stableDetail(detail) {
    const POSITION_KEYS = ['index', 'entryIndex', 'duplicateIndex', 'keptIndex', 'indexes', 'declaredIndex'];
    const out = {};
    for (const k of Object.keys(detail || {}).sort(cmpStr)) {
      if (POSITION_KEYS.indexOf(k) === -1) out[k] = detail[k];
    }
    return out;
  }

  _diag(code, severity, message, detail, count) {
    const clean = OCELGraph._stableDetail(detail);
    const sortKey = code + '\u0000' + JSON.stringify(clean);
    const existing = this._diagIndex.get(sortKey);
    if (existing) {
      existing.count += 1;
      return;
    }
    const entry = { code: code, severity: severity, message: message, detail: clean, count: count === undefined ? 1 : count, sortKey: sortKey };
    this._diagIndex.set(sortKey, entry);
    this.diagnostics.push(entry);
  }

  _refuse(code, message, subject) {
    const clean = OCELGraph._stableDetail(subject);
    const sortKey = code + '\u0000' + JSON.stringify(clean);
    const existing = this._refuseIndex.get(sortKey);
    if (existing) {
      existing.count += 1;
      return;
    }
    const entry = { code: code, message: message, subject: clean, count: 1, sortKey: sortKey };
    this._refuseIndex.set(sortKey, entry);
    this.refusals.push(entry);
  }

  /* ---------------- parsing ---------------- */

  _parse() {
    const input = this.input;

    if (!isPlainObject(input)) {
      this._refuse('REFUSED_INVALID_INPUT', 'Input must be an object with objects[], events[] and relations[].', {
        received: input === null ? 'null' : typeof input
      });
      this.invalid = true;
      return;
    }

    const objects = input.objects;
    const events = input.events;
    const relations = input.relations === undefined || input.relations === null ? [] : input.relations;
    /* A top-level field this contract does not read is named, not dropped. Object-to-object relations are a real OCEL 2.0
       construct and this engine does not model them, so an input carrying them says so instead of losing them in silence. */
    for (const field of unrecognised(input, INPUT_FIELDS)) {
      this._diag('UNSUPPORTED_INPUT_FIELD', 'warning', 'Input carries a top-level field this contract does not read; it was ignored and nothing in this result reflects it.', { field: field });
    }

    const shapeProblems = [];
    if (!Array.isArray(objects)) shapeProblems.push('objects is not an array');
    if (!Array.isArray(events)) shapeProblems.push('events is not an array');
    if (!Array.isArray(relations)) shapeProblems.push('relations is not an array');
    if (shapeProblems.length) {
      this._refuse('REFUSED_INVALID_INPUT', 'Input must be an object with objects[], events[] and relations[].', {
        problems: shapeProblems
      });
      this.invalid = true;
      return;
    }

    this._parseObjects(objects);
    this._parseEvents(events);
    this._parseRelations(relations);
    this._linkEvents();
    this._buildTraces();
    /* Late arrival is a statement about the order the caller supplied, not about the process. It is the one part of
       the result that can change when the same events are handed over in another order, so it is off unless the caller
       asks for it, and metrics.orderDependence says when it was asked for. Everything else is order-independent by
       construction. */
    if (this.options.detectLateArrivals === true) this._detectLateArrivals();

    /* A declaration list is optional and most inputs do not carry one: our own sources derive their objects from the
       events, so every object is both declared and referenced and nothing here fires. When an input does carry one, both
       directions of the mismatch are named, object by object. */
    if (Array.isArray(this.input.declarations)) {
      const declared = new Set();
      for (const d of this.input.declarations) {
        if (!d || typeof d.id !== 'string' || typeof d.type !== 'string') continue;
        declared.add(ObjectRegistry.keyOf(d.type, d.id));
        this.registry.add(d.id, d.type, -1);
      }
      const referenced = new Set();
      for (const ev of this.events.values()) {
        for (const l of ev.links) referenced.add(l.objectKey);
      }
      for (const key of Array.from(this.registry.byKey.keys()).sort(cmpStr)) {
        if (declared.has(key) && !referenced.has(key)) {
          this._diag('OBJECT_DECLARED_NOT_REFERENCED', 'warning', 'Object is declared by the input and no event references it.', { objectKey: key });
        } else if (!declared.has(key) && referenced.has(key)) {
          this._diag('OBJECT_REFERENCED_NOT_DECLARED', 'warning', 'An event references this object and the input does not declare it; the object exists only because an event named it.', { objectKey: key });
        }
      }
    }

    /* Identical content under different ids cannot be told apart from a re-delivery and two real events, so this is a
       finding and never a refusal, and it carries every id in the group. An event whose id is reused is a different case:
       it is dropped before it reaches here, with DUPLICATE_EVENT_DROPPED, so nothing is raised twice for one duplicate. */
    const byContent = new Map();
    for (const ev of this.events.values()) {
      const links = ev.links.map(function (l) {
        return l.objectKey;
      }).sort(cmpStr);
      const sig = JSON.stringify([ev.activity, ev.ms, ev.precision, links]);
      const list = byContent.get(sig) || [];
      list.push(ev.id);
      byContent.set(sig, list);
    }
    for (const ids of byContent.values()) {
      if (ids.length < 2) continue;
      const sortedIds = ids.slice().sort(cmpStr);
      const first = this.events.get(sortedIds[0]);
      this._diag('CONTENT_IDENTICAL_EVENTS', 'warning', 'Events carry identical content under different ids: same activity, same instant and precision, same object links. Whether this is a re-delivery or two real events cannot be told from the data.', { eventIds: sortedIds, activity: first.activity, instant: first.timestamp }, sortedIds.length);
    }
  }

  _parseObjects(objects) {
    for (let i = 0; i < objects.length; i++) {
      const raw = objects[i];
      if (!isPlainObject(raw)) {
        this._refuse('REFUSED_INVALID_OBJECT', 'Object entry is not an object with id and type.', { index: i });
        continue;
      }
      const id = normId(raw.id);
      const type = normType(raw.type);
      if (!id || !type) {
        this._refuse('REFUSED_INVALID_OBJECT', 'Object entry is missing a usable id or type.', {
          index: i,
          id: id,
          type: type
        });
        continue;
      }
      const added = this.registry.add(id, type, i);
      if (added.duplicate) {
        this._diag('DUPLICATE_OBJECT_DECLARATION', 'warning', 'The same object id and type was declared more than once; the extra declaration was merged.', {
          objectKey: added.key,
          index: i
        });
      }
      if (CANONICAL_OBJECT_TYPES.indexOf(type) === -1) {
        this._diag('NON_CANONICAL_OBJECT_TYPE', 'info', 'Object type is outside the seven canonical registry types; it was accepted as declared.', {
          objectKey: added.key,
          type: type
        });
      }
      const extraObjectFields = unrecognised(raw, OBJECT_FIELDS);
      if (extraObjectFields.length) {
        this._diag('UNRECOGNISED_OBJECT_FIELD', 'warning', 'Object carries a field this contract does not define; the field was not carried into the analysis.', {
          objectKey: added.key,
          fields: extraObjectFields
        });
      }
    }
  }

  _parseEvents(events) {
    const seen = new Map();
    const conflicted = new Set();

    for (let i = 0; i < events.length; i++) {
      const raw = events[i];
      if (!isPlainObject(raw)) {
        this._refuse('REFUSED_INVALID_EVENT', 'Event entry is not an object.', { index: i });
        continue;
      }
      const id = normId(raw.id);
      const activity = normId(raw.activity);
      const placed = placeTimestamp(raw.timestamp);
      const ms = placed.ms;
      const missing = [];
      if (!id) missing.push('id');
      if (!activity) missing.push('activity');
      if (ms === null) missing.push('timestamp');
      if (missing.length) {
        if (placed.reason === 'TIMESTAMP_WITHOUT_ZONE') {
          this._refuse('REFUSED_TIMESTAMP_WITHOUT_ZONE', 'Event timestamp carries no time zone, so it cannot be placed on an absolute timeline; the event was excluded rather than read in the machine\u2019s own zone.', {
            index: i,
            eventId: id,
            timestamp: raw.timestamp
          });
        } else {
          this._refuse('REFUSED_INVALID_EVENT', 'Event is missing a usable id, activity or timestamp.', {
            index: i,
            eventId: id,
            missing: missing,
            reason: placed.reason
          });
        }
        continue;
      }
      /* An extra field is not an error, so it is not a refusal, but it is not carried either: the caller is told which
         field was dropped instead of being left to believe the whole event was read. */
      const extraEventFields = unrecognised(raw, EVENT_FIELDS);
      if (extraEventFields.length) {
        this._diag('UNRECOGNISED_EVENT_FIELD', 'warning', 'Event carries a field this contract does not define; the field was not carried into the analysis.', {
          eventId: id,
          fields: extraEventFields
        });
      }
      if (raw.objects !== undefined && raw.objects !== null && !Array.isArray(raw.objects)) {
        this._refuse('REFUSED_INVALID_EVENT', 'Event objects must be an array of { id, role } entries.', {
          index: i,
          eventId: id,
          reason: 'objects is not an array'
        });
        continue;
      }
      const rawEntries = Array.isArray(raw.objects) ? raw.objects : [];
      const entries = [];
      let bad = false;
      for (let j = 0; j < rawEntries.length; j++) {
        const n = normalizeEventObject(rawEntries[j]);
        if (!n) {
          bad = true;
          this._refuse('REFUSED_INVALID_EVENT', 'Event object entry has no usable object id.', {
            index: i,
            eventId: id,
            entryIndex: j
          });
          break;
        }
        entries.push(n);
        const extraLinkFields = unrecognised(rawEntries[j], EVENT_OBJECT_FIELDS);
        if (extraLinkFields.length) {
          this._diag('UNRECOGNISED_EVENT_OBJECT_FIELD', 'warning', 'Event object link carries a field this contract does not define; the field was not carried into the analysis.', {
            eventId: id,
            objectId: n.id,
            fields: extraLinkFields
          });
        }
      }
      if (bad) continue;

      const prec = precisionOf(raw.precision, raw.timestamp);

      const fingerprint = JSON.stringify({
        activity: activity,
        ms: ms,
        precision: prec.precision,
        links: entries
          .map(function (e) {
            return [e.id, e.type || '', e.role || ''];
          })
          .sort(function (a, b) {
            return cmpStr(a[0], b[0]) || cmpStr(a[1], b[1]) || cmpStr(a[2], b[2]);
          })
      });

      if (seen.has(id)) {
        const first = seen.get(id);
        if (first.fingerprint === fingerprint) {
          this._diag('DUPLICATE_EVENT_DROPPED', 'warning', 'An identical duplicate of an event id was dropped.', {
            eventId: id,
            duplicateIndex: i,
            keptIndex: first.index
          });
        } else {
          this._refuse('REFUSED_CONFLICTING_EVENT_DUPLICATE', 'Two events share one id but carry different data; both were excluded rather than one being chosen.', {
            eventId: id,
            indexes: [first.index, i]
          });
          conflicted.add(id);
        }
        continue;
      }

      seen.set(id, { fingerprint: fingerprint, index: i });
      this.rawEvents.push({
        id: id,
        activity: activity,
        timestamp: raw.timestamp,
        ms: ms,
        precision: prec.precision,
        entries: entries,
        inputIndex: i,
        links: [],
        unresolved: [],
        ambiguous: [],
        mismatched: []
      });
    }

    if (conflicted.size) {
      this.rawEvents = this.rawEvents.filter(function (ev) {
        return !conflicted.has(ev.id);
      });
    }

    for (const ev of this.rawEvents) {
      this.events.set(ev.id, ev);
      if (ev.precision === null) {
        this._diag('EVENT_PRECISION_UNREADABLE', 'warning', 'Event declares a precision the engine does not know; waits that touch it are refused rather than assumed.', {
          eventId: ev.id
        });
      }
    }
  }

  _parseRelations(relations) {
    const seen = new Set();
    for (let i = 0; i < relations.length; i++) {
      const raw = relations[i];
      if (!isPlainObject(raw)) {
        this._refuse('REFUSED_INVALID_RELATION', 'Relation entry is not an object.', { index: i });
        continue;
      }
      const type = normType(raw.type);
      const fromRef = normalizeEndpoint(raw.from !== undefined ? raw.from : raw.source);
      const toRef = normalizeEndpoint(raw.to !== undefined ? raw.to : raw.target);
      if (!fromRef || !toRef) {
        this._refuse('REFUSED_INVALID_RELATION', 'Relation is missing a usable from or to endpoint.', {
          index: i,
          type: type
        });
        continue;
      }
      if (!type) {
        this._diag('RELATION_WITHOUT_TYPE', 'warning', 'Relation has no type; it was not loaded.', {
          index: i,
          from: fromRef.id,
          to: toRef.id
        });
        continue;
      }
      const fromRes = this.registry.resolve(fromRef);
      const toRes = this.registry.resolve(toRef);

      if (fromRes.status === 'ambiguous' || toRes.status === 'ambiguous') {
        this._diag('AMBIGUOUS_RELATION_REFERENCE', 'warning', 'Relation endpoint matches objects of more than one type; the relation was not loaded.', {
          index: i,
          type: type,
          from: fromRef.id,
          to: toRef.id,
          fromCandidates: fromRes.candidates,
          toCandidates: toRes.candidates
        });
        this._refuse('REFUSED_AMBIGUOUS_RELATION', 'Relation endpoint is ambiguous; it was excluded from traversal.', {
          index: i,
          type: type,
          from: fromRef.id,
          to: toRef.id
        });
        continue;
      }
      if (fromRes.status === 'type_mismatch' || toRes.status === 'type_mismatch') {
        this._diag('RELATION_ENDPOINT_TYPE_MISMATCH', 'warning', 'Relation endpoint names a type the registry does not hold for that id; the relation was not loaded.', {
          index: i,
          type: type,
          from: fromRef.id,
          to: toRef.id,
          fromCandidates: fromRes.candidates,
          toCandidates: toRes.candidates
        });
        this._refuse('REFUSED_INVALID_RELATION', 'Relation endpoint type does not match the registry.', {
          index: i,
          type: type,
          from: fromRef.id,
          to: toRef.id
        });
        continue;
      }
      if (fromRes.status === 'unknown' || toRes.status === 'unknown') {
        this._diag('RELATION_UNKNOWN_ENDPOINT', 'warning', 'Relation points at an object the registry does not hold; it was kept as a broken relation and is visible in queries.', {
          index: i,
          type: type,
          from: fromRef.id,
          to: toRef.id,
          unknown: [
            fromRes.status === 'unknown' ? fromRef.id : null,
            toRes.status === 'unknown' ? toRef.id : null
          ].filter(Boolean)
        });
      }

      const dedupeKey = type + '\u0000' + (fromRes.key || fromRef.id) + '\u0000' + (toRes.key || toRef.id);
      if (seen.has(dedupeKey)) {
        this._diag('RELATION_DUPLICATE', 'warning', 'An identical relation was declared more than once; the duplicate was dropped.', {
          index: i,
          type: type,
          from: fromRef.id,
          to: toRef.id
        });
        continue;
      }
      seen.add(dedupeKey);

      if (fromRes.key && toRes.key && fromRes.key === toRes.key) {
        this._diag('RELATION_SELF_REFERENCE', 'info', 'Relation connects an object to itself.', {
          index: i,
          type: type,
          objectKey: fromRes.key
        });
      }

      this.relationList.push({
        type: type,
        fromKey: fromRes.key,
        toKey: toRes.key,
        fromId: fromRef.id,
        toId: toRef.id,
        resolved: Boolean(fromRes.key && toRes.key),
        index: i
      });
    }

    this.relationList.sort(function (a, b) {
      return cmpStr(a.type, b.type) || cmpStr(a.fromKey || a.fromId, b.fromKey || b.fromId) || cmpStr(a.toKey || a.toId, b.toKey || b.toId);
    });
  }

  _linkEvents() {
    const registry = this.registry;
    const ordered = this.rawEvents.slice().sort(function (a, b) {
      return a.ms - b.ms || cmpStr(a.id, b.id);
    });

    for (const ev of ordered) {
      const links = [];
      const used = new Set();
      for (const entry of ev.entries) {
        const res = registry.resolve(entry);
        if (res.status === 'unknown') {
          ev.unresolved.push(entry.id);
          this._diag('UNKNOWN_OBJECT_REFERENCE', 'warning', 'Event references an object the registry does not hold; the link was not made.', {
            eventId: ev.id,
            objectId: entry.id,
            objectType: entry.type || null
          });
          continue;
        }
        if (res.status === 'ambiguous') {
          ev.ambiguous.push(entry.id);
          this._diag('AMBIGUOUS_OBJECT_REFERENCE', 'warning', 'Event references an id held by objects of more than one type; the link was not made and no type was guessed.', {
            eventId: ev.id,
            objectId: entry.id,
            candidates: res.candidates
          });
          continue;
        }
        if (res.status === 'type_mismatch') {
          ev.mismatched.push(entry.id);
          this._diag('OBJECT_TYPE_MISMATCH', 'warning', 'Event names an object id with a type the registry does not hold for it; the link was not made.', {
            eventId: ev.id,
            objectId: entry.id,
            declaredType: entry.type,
            candidates: res.candidates
          });
          continue;
        }
        if (used.has(res.key)) {
          this._diag('DUPLICATE_EVENT_OBJECT_LINK', 'warning', 'Event lists the same object more than once; the repeat was dropped.', {
            eventId: ev.id,
            objectKey: res.key
          });
          continue;
        }
        used.add(res.key);
        this.linkTotal = (this.linkTotal || 0) + 1;
        if (!entry.role) {
          this._diag('ROLE_MISSING', 'warning', 'Event link has no role; the object is linked with a null role rather than an invented one.', {
            eventId: ev.id,
            objectKey: res.key
          });
        }
        links.push({ objectKey: res.key, role: entry.role || null });
      }
      links.sort(function (a, b) {
        return cmpStr(a.objectKey, b.objectKey);
      });
      ev.links = links;
      if (links.length === 0) {
        this._diag('EVENT_WITHOUT_OBJECTS', 'warning', 'Event is connected to no resolvable object.', {
          eventId: ev.id,
          unresolved: ev.unresolved.slice().sort(cmpStr),
          ambiguous: ev.ambiguous.slice().sort(cmpStr)
        });
      }
    }
  }

  _buildTraces() {
    for (const obj of this.registry.all()) {
      this.traces.set(obj.key, []);
    }
    for (const ev of this.events.values()) {
      for (const link of ev.links) {
        const list = this.traces.get(link.objectKey);
        if (list) list.push(ev.id);
      }
    }
    const self = this;
    for (const list of this.traces.values()) {
      list.sort(function (a, b) {
        const ea = self.events.get(a);
        const eb = self.events.get(b);
        return ea.ms - eb.ms || cmpStr(a, b);
      });
    }
  }

  _detectLateArrivals() {
    let runningMax = -Infinity;
    const late = [];
    for (const ev of this.rawEvents) {
      if (ev.ms < runningMax) late.push(ev.id);
      if (ev.ms > runningMax) runningMax = ev.ms;
    }
    this.lateEventIds = sortedUnique(late);
    if (this.lateEventIds.length) {
      this._diag('LATE_EVENTS_DETECTED', 'warning', 'Some events arrive after a later event in input order; every trace is still ordered by timestamp then event id.', {
        count: this.lateEventIds.length,
        eventIds: this.lateEventIds.slice(0, 20)
      });
    }
  }

  /* Rework is a classification, not a count. It happens only when the caller hands over the rule that makes a repeat
     rework, and the rule is echoed in the output by name so the figure can be audited. No rule, no classification, and
     the output says so instead of leaving a zero that reads like a finding. */
  _classifyRework(repeatIndex) {
    const out = { classified: false, rule: null, reason: null, objectCount: 0, objects: [], byActivity: {} };
    const rule = this.options.reworkRule;
    if (rule === null || rule === undefined) {
      out.reason =
        'not_attempted: no rework rule was supplied in options.reworkRule. A repeat is counted in metrics.repetition; whether a repeat is rework is a judgement about behaviour, so the engine does not classify it on its own.';
      return out;
    }
    const problems = [];
    if (!isPlainObject(rule)) problems.push('reworkRule must be an object');
    else {
      if (typeof rule.name !== 'string' || rule.name.trim() === '') {
        problems.push('reworkRule.name is required: a rule that cannot be named in the output cannot be audited');
      }
      if (REWORK_RULE_KINDS.indexOf(rule.kind) === -1) {
        problems.push('reworkRule.kind must be one of ' + REWORK_RULE_KINDS.join(', '));
      }
      if (rule.kind === 'repeat_count' && !Number.isSafeInteger(rule.minRepeats)) {
        problems.push('reworkRule.minRepeats must be an integer number of repeats (1 means a second occurrence counts)');
      }
      if (rule.kind === 'repeat_within' && !Number.isSafeInteger(rule.maxGapMs)) {
        problems.push('reworkRule.maxGapMs must be an integer number of milliseconds');
      }
      if (rule.activities !== undefined && (!Array.isArray(rule.activities) || rule.activities.some(function (a) {
        return typeof a !== 'string' || a.trim() === '';
      }))) problems.push('reworkRule.activities must be a list of activity names');
    }
    const echo = isPlainObject(rule)
      ? {
        name: typeof rule.name === 'string' ? rule.name : null,
        kind: typeof rule.kind === 'string' ? rule.kind : null,
        minRepeats: rule.minRepeats === undefined ? null : rule.minRepeats,
        maxGapMs: rule.maxGapMs === undefined ? null : rule.maxGapMs,
        activities: Array.isArray(rule.activities) ? rule.activities.slice().sort(cmpStr) : null
      }
      : null;
    if (problems.length) {
      out.rule = echo;
      out.reason = 'REWORK_RULE_NOT_APPLIED: ' + problems.join('; ');
      this._diag('REWORK_RULE_NOT_APPLIED', 'warning', 'A rework rule was supplied but could not be applied, so no repeat was classified as rework.', {
        problems: problems
      });
      return out;
    }
    const wanted = Array.isArray(rule.activities) ? new Set(rule.activities) : null;
    const objects = [];
    const byActivity = new Map();
    for (const row of repeatIndex) {
      let hit = false;
      for (const r of row.repeats) {
        if (wanted && !wanted.has(r.activity)) continue;
        let matched = false;
        if (rule.kind === 'repeat_count') {
          matched = r.count - 1 >= rule.minRepeats;
        } else {
          for (let i = 1; i < r.times.length; i++) {
            if (r.times[i] - r.times[i - 1] <= rule.maxGapMs) matched = true;
          }
        }
        if (matched) {
          hit = true;
          byActivity.set(r.activity, (byActivity.get(r.activity) || 0) + 1);
        }
      }
      if (hit) objects.push(row.objectKey);
    }
    const byActivityObj = {};
    for (const entry of Array.from(byActivity.entries()).sort(function (a, b) {
      return cmpStr(a[0], b[0]);
    })) byActivityObj[entry[0]] = entry[1];
    out.classified = true;
    out.rule = echo;
    out.objectCount = objects.length;
    out.objects = objects.sort(cmpStr);
    out.byActivity = byActivityObj;
    return out;
  }

  /* ---------------- queries ---------------- */

  resolveRef(ref) {
    return this.registry.resolveAny(ref);
  }

  getEvent(eventId) {
    return this.events.get(normId(eventId)) || null;
  }

  getObjectSummary(objectKey) {
    const analysis = this.analyze();
    for (const s of analysis.objectSummaries) {
      if (s.objectKey === objectKey) return s;
    }
    return null;
  }

  getObjectHistory(ref) {
    const res = this.resolveRef(ref);
    if (res.status !== 'resolved') return { status: res.status, candidates: res.candidates, events: [] };
    const obj = this.registry.get(res.key);
    const ids = this.traces.get(res.key) || [];
    const events = ids.map(
      function (id) {
        const ev = this.events.get(id);
        const link = ev.links.filter(function (l) {
          return l.objectKey === res.key;
        })[0];
        return {
          eventId: ev.id,
          activity: ev.activity,
          timestamp: ev.timestamp,
          timestampMs: ev.ms,
          role: link ? link.role : null,
          sharedWith: ev.links
            .filter(function (l) {
              return l.objectKey !== res.key;
            })
            .map(function (l) {
              return l.objectKey;
            })
        };
      }.bind(this)
    );
    return { status: 'resolved', objectKey: res.key, id: obj.id, type: obj.type, events: events };
  }

  getEventObjects(eventId) {
    const ev = this.getEvent(eventId);
    if (!ev) return { status: 'unknown_event', eventId: eventId, objects: [] };
    return {
      status: 'resolved',
      eventId: ev.id,
      activity: ev.activity,
      objects: ev.links.map(
        function (l) {
          const obj = this.registry.get(l.objectKey);
          return { objectKey: l.objectKey, id: obj.id, type: obj.type, role: l.role };
        }.bind(this)
      )
    };
  }

  traverseRelations(ref, options) {
    const opts = Object.assign({ types: null, direction: 'out', depth: 1 }, options || {});
    const res = this.resolveRef(ref);
    if (res.status !== 'resolved') return { status: res.status, candidates: res.candidates, visited: [] };

    const typeFilter = opts.types ? new Set(opts.types) : null;
    const visited = [];
    const seen = new Set([res.key]);
    let frontier = [{ key: res.key, depth: 0 }];

    while (frontier.length) {
      const next = [];
      for (const node of frontier) {
        if (node.depth >= opts.depth) continue;
        for (const rel of this.relationList) {
          if (!rel.resolved) continue;
          if (typeFilter && !typeFilter.has(rel.type)) continue;
          let targetKey = null;
          let direction = null;
          if ((opts.direction === 'out' || opts.direction === 'both') && rel.fromKey === node.key) {
            targetKey = rel.toKey;
            direction = 'out';
          } else if ((opts.direction === 'in' || opts.direction === 'both') && rel.toKey === node.key) {
            targetKey = rel.fromKey;
            direction = 'in';
          }
          if (!targetKey) continue;
          if (seen.has(targetKey)) continue;
          seen.add(targetKey);
          const obj = this.registry.get(targetKey);
          visited.push({
            objectKey: targetKey,
            id: obj.id,
            type: obj.type,
            relationType: rel.type,
            direction: direction,
            depth: node.depth + 1
          });
          next.push({ key: targetKey, depth: node.depth + 1 });
        }
      }
      frontier = next;
    }

    visited.sort(function (a, b) {
      return a.depth - b.depth || cmpStr(a.objectKey, b.objectKey);
    });
    return { status: 'resolved', objectKey: res.key, visited: visited };
  }

  findIncompletePaths() {
    const analysis = this.analyze();
    const out = [];
    for (const s of analysis.objectSummaries) {
      if (s.reasons.length) {
        out.push({ objectKey: s.objectKey, id: s.id, type: s.type, reasons: s.reasons.slice() });
      }
    }
    out.sort(function (a, b) {
      return cmpStr(a.type, b.type) || cmpStr(a.id, b.id);
    });
    return out;
  }

  /* ---------------- analysis ---------------- */

  analyze() {
    if (this._analysis) return this._analysis;
    if (this.invalid) {
      this._analysis = this._emptyAnalysis();
      return this._analysis;
    }

    const self = this;
    const objectList = this.registry.all();
    const eventList = Array.from(this.events.values()).sort(function (a, b) {
      return a.ms - b.ms || cmpStr(a.id, b.id);
    });

    const relationCountByObject = new Map();
    for (const rel of this.relationList) {
      if (rel.fromKey) relationCountByObject.set(rel.fromKey, (relationCountByObject.get(rel.fromKey) || 0) + 1);
      if (rel.toKey) relationCountByObject.set(rel.toKey, (relationCountByObject.get(rel.toKey) || 0) + 1);
    }
    const brokenRelationObjects = new Set();
    for (const rel of this.relationList) {
      if (rel.resolved) continue;
      if (rel.fromKey) brokenRelationObjects.add(rel.fromKey);
      if (rel.toKey) brokenRelationObjects.add(rel.toKey);
    }

    /* object traces + summaries */
    const objectTraces = [];
    const objectSummaries = [];
    const variantGroups = new Map();
    /* A repeated activity is counted, with its name and the objects it repeated in. It is not called rework here: that
       is a judgement about behaviour and it needs a rule the caller supplies (options.reworkRule, applied by
       _classifyRework). The count is what the data says; the classification is a separate, named step. */
    const repetitionByActivity = new Map(); // activity -> { repeatCount, objects:Set(objectKey) }
    const repeatIndex = [];                 // one row per object with a repeat, for the rule to read
    let objectsWithRepeatedActivity = 0;
    let repeatTotal = 0;
    const waitTotals = { time: { samples: 0, totalMs: 0, maxMs: 0 }, day: { samples: 0, totalMs: 0, maxMs: 0 } };
    let mixedPrecisionRefused = 0;
    let unknownPrecisionRefused = 0;
    let objectsWithWait = 0;
    let eventCountsPerObjectSum = 0;
    let eventCountsPerObjectMin = Infinity;
    let eventCountsPerObjectMax = 0;

    for (const obj of objectList) {
      const ids = this.traces.get(obj.key) || [];
      const traceEvents = ids.map(function (id) {
        return self.events.get(id);
      });

      const trace = {
        objectKey: obj.key,
        id: obj.id,
        type: obj.type,
        eventCount: traceEvents.length,
        events: traceEvents.map(function (ev) {
          const link = ev.links.filter(function (l) {
            return l.objectKey === obj.key;
          })[0];
          return {
            eventId: ev.id,
            activity: ev.activity,
            timestamp: ev.timestamp,
            timestampMs: ev.ms,
            precision: ev.precision,
            role: link ? link.role : null,
            sharedWith: ev.links
              .filter(function (l) {
                return l.objectKey !== obj.key;
              })
              .map(function (l) {
                return l.objectKey;
              })
          };
        })
      };
      objectTraces.push(trace);

      const activities = trace.events.map(function (e) {
        return e.activity;
      });
      const variantKey = activities.join(' > ');

      if (ids.length) {
        /* push, not concat: concat copies the whole member list on every object, which made this loop quadratic in the
           size of the largest variant (measured: 50k -> 200k events took 881 ms -> 14,698 ms). Same order, same output. */
        const members = variantGroups.get(variantKey);
        if (members) members.push(obj.key);
        else variantGroups.set(variantKey, [obj.key]);
        eventCountsPerObjectSum += ids.length;
        if (ids.length < eventCountsPerObjectMin) eventCountsPerObjectMin = ids.length;
        if (ids.length > eventCountsPerObjectMax) eventCountsPerObjectMax = ids.length;
      }

      /* repetition: an activity that happens more than once inside one object's own trace, counted, not classified */
      const counts = new Map();
      const timesByActivity = new Map();
      for (const e of trace.events) {
        counts.set(e.activity, (counts.get(e.activity) || 0) + 1);
        const seen = timesByActivity.get(e.activity);
        if (seen) seen.push(e.timestampMs);
        else timesByActivity.set(e.activity, [e.timestampMs]);
      }
      let objectRepeats = 0;
      const repeated = [];
      for (const entry of Array.from(counts.entries()).sort(function (a, b) {
        return cmpStr(a[0], b[0]);
      })) {
        const activity = entry[0];
        const count = entry[1];
        if (count > 1) {
          objectRepeats += count - 1;
          repeated.push({ activity: activity, count: count });
          const row = repetitionByActivity.get(activity);
          if (row) {
            row.repeatCount += count - 1;
            row.objects.add(obj.key);
          } else {
            repetitionByActivity.set(activity, { repeatCount: count - 1, objects: new Set([obj.key]) });
          }
        }
      }
      if (objectRepeats > 0) {
        objectsWithRepeatedActivity += 1;
        repeatTotal += objectRepeats;
        repeatIndex.push({
          objectKey: obj.key,
          repeats: repeated.map(function (r) {
            return { activity: r.activity, count: r.count, times: timesByActivity.get(r.activity).slice() };
          })
        });
      }

      /* Waiting time. A wait is computed only between two moments of the same precision. A timestamp known only to
         the day is not a moment, so a wait that touches one is refused and counted: it is never coarsened into an
         exact duration and never quietly dropped. This is the rule sfa/src/process/analysis.js already applies. */
      const objectWaits = { time: { samples: 0, totalMs: 0, maxMs: 0 }, day: { samples: 0, totalMs: 0, maxMs: 0 } };
      let objectRefusedWaits = 0;
      for (let i = 1; i < trace.events.length; i++) {
        const before = trace.events[i - 1];
        const after = trace.events[i];
        const delta = after.timestampMs - before.timestampMs;
        if (!Number.isFinite(delta) || delta < 0) continue;
        if (before.precision === null || after.precision === null) {
          objectRefusedWaits += 1;
          unknownPrecisionRefused += 1;
          this._diag('WAIT_REFUSED_UNKNOWN_PRECISION', 'warning', 'A wait touches an event whose precision is unknown; it was refused, not assumed.', {
            objectKey: obj.key
          });
          continue;
        }
        if (before.precision !== after.precision) {
          objectRefusedWaits += 1;
          mixedPrecisionRefused += 1;
          this._diag('WAIT_REFUSED_MIXED_PRECISION', 'warning', 'A wait runs between a moment and a day; it was refused rather than reported as an exact duration.', {
            objectKey: obj.key
          });
          continue;
        }
        const bucket = objectWaits[before.precision];
        bucket.samples += 1;
        bucket.totalMs += delta;
        if (delta > bucket.maxMs) bucket.maxMs = delta;
      }
      for (const p of PRECISIONS) {
        waitTotals[p].samples += objectWaits[p].samples;
        waitTotals[p].totalMs += objectWaits[p].totalMs;
        if (objectWaits[p].maxMs > waitTotals[p].maxMs) waitTotals[p].maxMs = objectWaits[p].maxMs;
      }
      const objectWaitKinds = PRECISIONS.filter(function (p) {
        return objectWaits[p].samples > 0;
      });
      if (objectWaitKinds.length) objectsWithWait += 1;
      const tracePrecisions = new Set(trace.events.map(function (e) { return e.precision === null ? 'unknown' : e.precision; }));

      const reasons = [];
      if (ids.length === 0) reasons.push('no_events');
      if (brokenRelationObjects.has(obj.key)) reasons.push('broken_relation_endpoint');
      const relCount = relationCountByObject.get(obj.key) || 0;
      if (ids.length === 1 && relCount === 0) reasons.push('single_event_no_relation');
      if (ids.length > 0 && trace.events[0].sharedWith.length === 0 && relCount === 0 && ids.length > 1) {
        reasons.push('no_shared_events_or_relations');
      }

      objectSummaries.push({
        objectKey: obj.key,
        id: obj.id,
        type: obj.type,
        eventCount: ids.length,
        relationCount: relCount,
        firstEventAt: ids.length ? trace.events[0].timestamp : null,
        lastEventAt: ids.length ? trace.events[trace.events.length - 1].timestamp : null,
        firstEventMs: ids.length ? trace.events[0].timestampMs : null,
        lastEventMs: ids.length ? trace.events[trace.events.length - 1].timestampMs : null,
        durationMs: ids.length ? trace.events[trace.events.length - 1].timestampMs - trace.events[0].timestampMs : null,
        waitMs: objectWaitKinds.length === 1 ? objectWaits[objectWaitKinds[0]].totalMs : objectWaitKinds.length === 0 ? 0 : null,
        waitSamples: objectWaits.time.samples + objectWaits.day.samples,
        waitPrecision: objectWaitKinds.length === 1 ? objectWaitKinds[0] : null,
        waitsByPrecision: {
          time: { samples: objectWaits.time.samples, totalMs: objectWaits.time.totalMs, maxMs: objectWaits.time.samples ? objectWaits.time.maxMs : null },
          day: { samples: objectWaits.day.samples, totalMs: objectWaits.day.totalMs, maxMs: objectWaits.day.samples ? objectWaits.day.maxMs : null }
        },
        refusedWaits: objectRefusedWaits,
        durationPrecision: tracePrecisions.size === 1 ? Array.from(tracePrecisions)[0] : 'mixed',
        activities: activities,
        variantKey: ids.length ? variantKey : null,
        repetitions: repeated,
        disconnected: ids.length === 0 && relCount === 0,
        isolated: ids.length === 1 && relCount === 0,
        reasons: reasons
      });
    }

    /* variants */
    const variants = Array.from(variantGroups.entries())
      .map(function (entry) {
        const key = entry[0];
        const objectKeys = entry[1].slice().sort(cmpStr);
        const types = sortedUnique(
          objectKeys.map(function (k) {
            return self.registry.get(k).type;
          })
        );
        return {
          key: key,
          activities: key.split(' > '),
          objectCount: objectKeys.length,
          objectKeys: objectKeys,
          objectTypes: types
        };
      })
      .sort(function (a, b) {
        return b.objectCount - a.objectCount || cmpStr(a.key, b.key);
      });

    /* event coverage */
    let resolvedLinks = 0;
    let unknownLinks = 0;
    let ambiguousLinks = 0;
    let mismatchedLinks = 0;
    let sharedEvents = 0;
    let eventsWithResolvedObjects = 0;
    const coveredObjects = new Set();

    for (const ev of eventList) {
      resolvedLinks += ev.links.length;
      unknownLinks += ev.unresolved.length;
      ambiguousLinks += ev.ambiguous.length;
      mismatchedLinks += ev.mismatched.length;
      if (ev.links.length) eventsWithResolvedObjects += 1;
      if (ev.links.length > 1) sharedEvents += 1;
      for (const l of ev.links) coveredObjects.add(l.objectKey);
    }

    const totalRefs = resolvedLinks + unknownLinks + ambiguousLinks + mismatchedLinks;
    const eventCoverage = {
      totalEvents: eventList.length,
      eventsWithResolvedObjects: eventsWithResolvedObjects,
      eventsWithNoResolvedObjects: eventList.length - eventsWithResolvedObjects,
      objectReferences: totalRefs,
      resolvedReferences: resolvedLinks,
      unknownReferences: unknownLinks,
      ambiguousReferences: ambiguousLinks,
      typeMismatchReferences: mismatchedLinks,
      objectsWithEvents: coveredObjects.size,
      objectsWithoutEvents: objectList.length - coveredObjects.size,
      sharedEvents: sharedEvents,
      referenceCoverageRatio: totalRefs === 0 ? null : round(resolvedLinks / totalRefs, 6)
    };

    /* metrics */
    const activityCounts = new Map();
    for (const ev of eventList) activityCounts.set(ev.activity, (activityCounts.get(ev.activity) || 0) + 1);
    const relationTypeCounts = new Map();
    for (const rel of this.relationList) {
      relationTypeCounts.set(rel.type, (relationTypeCounts.get(rel.type) || 0) + 1);
    }
    const objectTypeCounts = new Map();
    for (const obj of objectList) objectTypeCounts.set(obj.type, (objectTypeCounts.get(obj.type) || 0) + 1);

    const variantCountByType = {};
    for (const v of variants) {
      for (const t of v.objectTypes) {
        if (!variantCountByType[t]) variantCountByType[t] = new Set();
        variantCountByType[t].add(v.key);
      }
    }
    const variantCountByObjectType = {};
    for (const t of Object.keys(variantCountByType).sort(cmpStr)) {
      variantCountByObjectType[t] = variantCountByType[t].size;
    }

    /* the repeated activities, by name, each with the objects it repeated in */
    const repetitionByActivityRows = Array.from(repetitionByActivity.entries())
      .sort(function (a, b) {
        return cmpStr(a[0], b[0]);
      })
      .map(function (entry) {
        return {
          activity: entry[0],
          repeatCount: entry[1].repeatCount,
          objects: Array.from(entry[1].objects).sort(cmpStr)
        };
      });

    const activityCountObj = {};
    for (const entry of Array.from(activityCounts.entries()).sort(function (a, b) {
      return cmpStr(a[0], b[0]);
    })) {
      activityCountObj[entry[0]] = entry[1];
    }

    const relationTypeObj = {};
    for (const entry of Array.from(relationTypeCounts.entries()).sort(function (a, b) {
      return cmpStr(a[0], b[0]);
    })) {
      relationTypeObj[entry[0]] = entry[1];
    }

    const objectTypeObj = {};
    for (const entry of Array.from(objectTypeCounts.entries()).sort(function (a, b) {
      return cmpStr(a[0], b[0]);
    })) {
      objectTypeObj[entry[0]] = entry[1];
    }

    const metrics = {
      objectCount: objectList.length,
      eventCount: eventList.length,
      relationCount: this.relationList.length,
      brokenRelationCount: this.relationList.filter(function (r) {
        return !r.resolved;
      }).length,
      activityCount: activityCounts.size,
      variantCount: variants.length,
      objectTypeCounts: objectTypeObj,
      activityCounts: activityCountObj,
      relationTypeCounts: relationTypeObj,
      variantCountByObjectType: variantCountByObjectType,
      eventsPerObject: {
        min: objectList.length ? (eventCountsPerObjectMin === Infinity ? 0 : eventCountsPerObjectMin) : 0,
        max: eventCountsPerObjectMax,
        mean: objectList.length ? round(eventCountsPerObjectSum / objectList.length, 3) : 0
      },
      sharedEventCount: sharedEvents,
      /* How much of this log is actually object-centric: events that hold more than one object. An event-centric log
         reads as one case per event and scores 0 here, so the figure is the evidence that multi-object relations are
         reported and not only stored. */
      multiObjectEvents: (function () {
        let multi = 0;
        let max = 0;
        for (const ev of eventList) {
          const n = ev.links.length;
          if (n > 1) multi += 1;
          if (n > max) max = n;
        }
        return {
          eventsWithMoreThanOneObject: multi,
          shareOfEvents: eventList.length ? round(multi / eventList.length, 6) : null,
          maxObjectsInOneEvent: max
        };
      })(),
      waitingTime: (function () {
        const kinds = PRECISIONS.filter(function (p) {
          return waitTotals[p].samples > 0;
        });
        const single = kinds.length === 1 ? waitTotals[kinds[0]] : null;
        const byPrecision = {};
        for (const p of PRECISIONS) {
          const b = waitTotals[p];
          byPrecision[p] = {
            samples: b.samples,
            totalMs: b.samples ? b.totalMs : null,
            meanMs: b.samples ? round(b.totalMs / b.samples, 3) : null,
            maxMs: b.samples ? b.maxMs : null,
            resolution: p === 'time' ? 'second' : 'day'
          };
        }
        return {
          sampleCount: waitTotals.time.samples + waitTotals.day.samples,
          objectsWithWait: objectsWithWait,
          byPrecision: byPrecision,
          refusedWaits: {
            count: mixedPrecisionRefused + unknownPrecisionRefused,
            mixedPrecision: mixedPrecisionRefused,
            unknownPrecision: unknownPrecisionRefused
          },
          totalMs: single ? single.totalMs : null,
          meanMs: single ? round(single.totalMs / single.samples, 3) : null,
          maxMs: single ? single.maxMs : null
        };
      })(),
      repetition: {
        objectsWithRepeatedActivity: objectsWithRepeatedActivity,
        repeatCount: repeatTotal,
        byActivity: repetitionByActivityRows
      },
      rework: this._classifyRework(repeatIndex),
      orderDependence: {
        lateArrivalDetection: this.options.detectLateArrivals === true ? 'on' : 'off',
        orderDependentFindings: this.lateEventIds.length
          ? [{ code: 'LATE_EVENTS_DETECTED', dependsOn: 'the order the caller listed the events in', optedIn: true }]
          : []
      },
      lateEventCount: this.lateEventIds.length,
      diagnosticsTruncated: false
    };

    /* object summaries ordering */
    objectSummaries.sort(function (a, b) {
      return cmpStr(a.type, b.type) || cmpStr(a.id, b.id);
    });
    objectTraces.sort(function (a, b) {
      return cmpStr(a.type, b.type) || cmpStr(a.id, b.id);
    });

    /* diagnostics for objects with no events */
    for (const s of objectSummaries) {
      if (s.eventCount === 0) {
        this._diag('OBJECT_WITHOUT_EVENTS', 'warning', 'Registered object appears in no event.', {
          objectKey: s.objectKey
        });
      }
      if (s.isolated) {
        this._diag('ISOLATED_OBJECT', 'info', 'Object has one event and no typed relation.', {
          objectKey: s.objectKey
        });
      }
    }

    /* A uniform absence is one finding, not one per link. When most links in an input carry no role, a warning per link
       buries every other diagnostic in the output, which is how a real finding gets missed. Above a threshold the roleless
       links are reported once, with a deterministic sample and the total. */
    const roleMissing = this.diagnostics.filter(function (d) {
      return d.code === 'ROLE_MISSING';
    });
    const totalLinks = roleMissing.reduce(function (n, d) {
      return n + d.count;
    }, 0);
    /* Uniform, not merely frequent: every link in the input has to be roleless for the absence to be one finding. A mixed
       input keeps a warning per link, because there the missing role is a fact about particular links. */
    if (totalLinks > 1 && totalLinks === this.linkTotal) {
      const sample = roleMissing.map(function (d) {
        return String(d.detail.eventId) + ' / ' + String(d.detail.objectKey);
      }).sort(cmpStr).slice(0, 5);
      this.diagnostics = this.diagnostics.filter(function (d) {
        return d.code !== 'ROLE_MISSING';
      });
      const detail = { sample: sample, totalLinks: totalLinks, collapsed: true };
      const entry = {
        code: 'ROLE_MISSING',
        severity: 'warning',
        message: 'Every link in this input carries no role, so each object is linked with a null role rather than an invented one. One finding with a sample, not one per link.',
        detail: detail,
        count: totalLinks,
        sortKey: 'ROLE_MISSING\u0000' + JSON.stringify(detail)
      };
      this.diagnostics.push(entry);
      this._diagIndex.set(entry.sortKey, entry);
    }

    /* diagnostics + refusals, deterministic order */
    const diagnostics = this.diagnostics.slice().sort(function (a, b) {
      return cmpStr(a.sortKey, b.sortKey);
    });
    let truncated = false;
    let capped = diagnostics;
    if (diagnostics.length > this.options.maxDiagnostics) {
      capped = diagnostics.slice(0, this.options.maxDiagnostics);
      truncated = true;
      metrics.diagnosticsTruncated = true;
    }
    const cleanDiagnostics = capped.map(function (d) {
      return { code: d.code, severity: d.severity, message: d.message, detail: d.detail, count: d.count };
    });

    const refusals = this._refusalOutput();

    const result = {
      objectSummaries: objectSummaries,
      objectTraces: objectTraces,
      variants: variants,
      eventCoverage: eventCoverage,
      metrics: metrics,
      diagnostics: cleanDiagnostics,
      refusals: refusals
    };

    this._analysis = result;
    return result;
  }

  _refusalOutput() {
    return this.refusals
      .slice()
      .map(function (r, i) {
        return { r: r, i: i };
      })
      .sort(function (a, b) {
        return cmpStr(a.r.code, b.r.code) || cmpStr(JSON.stringify(a.r.subject), JSON.stringify(b.r.subject)) || a.i - b.i;
      })
      .map(function (w) {
        return { code: w.r.code, message: w.r.message, subject: w.r.subject, count: w.r.count };
      });
  }

  /* Input that could not be read at all: the seven keys are still returned, with nothing counted and the refusal named. */
  _emptyAnalysis() {
    return {
      objectSummaries: [],
      objectTraces: [],
      variants: [],
      eventCoverage: {
        totalEvents: 0,
        eventsWithResolvedObjects: 0,
        eventsWithNoResolvedObjects: 0,
        objectReferences: 0,
        resolvedReferences: 0,
        unknownReferences: 0,
        ambiguousReferences: 0,
        typeMismatchReferences: 0,
        objectsWithEvents: 0,
        objectsWithoutEvents: 0,
        sharedEvents: 0,
        referenceCoverageRatio: null
      },
      metrics: {
        objectCount: 0,
        eventCount: 0,
        relationCount: 0,
        brokenRelationCount: 0,
        activityCount: 0,
        variantCount: 0,
        objectTypeCounts: {},
        activityCounts: {},
        relationTypeCounts: {},
        variantCountByObjectType: {},
        eventsPerObject: { min: 0, max: 0, mean: 0 },
        sharedEventCount: 0,
        multiObjectEvents: { eventsWithMoreThanOneObject: 0, shareOfEvents: null, maxObjectsInOneEvent: 0 },
        waitingTime: {
          sampleCount: 0,
          objectsWithWait: 0,
          byPrecision: {
            time: { samples: 0, totalMs: null, meanMs: null, maxMs: null, resolution: 'second' },
            day: { samples: 0, totalMs: null, meanMs: null, maxMs: null, resolution: 'day' }
          },
          refusedWaits: { count: 0, mixedPrecision: 0, unknownPrecision: 0 },
          totalMs: null,
          meanMs: null,
          maxMs: null
        },
        repetition: { objectsWithRepeatedActivity: 0, repeatCount: 0, byActivity: [] },
        rework: {
          classified: false,
          rule: null,
          reason: 'not_attempted: no rework rule was supplied in options.reworkRule. A repeat is counted in metrics.repetition; whether a repeat is rework is a judgement about behaviour, so the engine does not classify it on its own.',
          objectCount: 0,
          objects: [],
          byActivity: {}
        },
        orderDependence: {
          lateArrivalDetection: this.options.detectLateArrivals === true ? 'on' : 'off',
          orderDependentFindings: []
        },
        lateEventCount: 0,
        diagnosticsTruncated: false
      },
      diagnostics: [],
      refusals: this._refusalOutput()
    };
  }
}

/* ------------------------------------------------------------------ *
 * public entry point
 * ------------------------------------------------------------------ */

export function analyzeOCEL(input, options) {
  const graph = new OCELGraph(input, options);
  return graph.analyze();
}

export function createOCELGraph(input, options) {
  return new OCELGraph(input, options);
}
