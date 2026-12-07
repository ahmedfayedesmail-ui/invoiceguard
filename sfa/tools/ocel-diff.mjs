// The differential harness. One harness, any second implementation: a peer engine built against the same contract, or
// Ocelescope, or a file someone hands us. The comparison surface is the same for all of them; only the transport differs,
// so there is no second harness to keep in step.
//
//   node tools/ocel-diff.mjs                        # our surface for every source in the tree
//   node tools/ocel-diff.mjs --export-ocel2 DIR     # write DIR/<id>.ocel2.json (OCEL 2.0 JSON), the format a comparison exchanges
//   node tools/ocel-diff.mjs --compare FILE         # compare one source against FILE (a surface, an OCEL 2.0 doc, or a full result)
//   node tools/ocel-diff.mjs --compare FILE --source <id>   # pick the source (default: the first)
//   node tools/ocel-diff.mjs --reachable            # what is reachable here, and what is not
//
// The surface: object types and counts, event types and counts, event-to-object links by qualifier, object-to-object
// relations by type, variant signatures per object type, the multi-object share, the delivered event count, the distinct
// event count after duplicate collapsing, and the refusal and diagnostic codes. Those are the facts two engines can
// disagree about without either being wrong about a number, which is why they are compared before any total is.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { analyzeOCEL, OUTPUT_KEYS } from '../src/process/ocel/index.js';
import { REPO_SOURCES, ocelFromRepoSource } from '../src/process/ocel/from-sources.js';

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const has = (k) => argv.includes(k);

const countBy = (rows, key) => {
  const out = {};
  for (const x of rows) out[key(x)] = (out[key(x)] || 0) + 1;
  return out;
};

/** The comparison surface of one analysis, from the engine's own result and the input it was given. */
export function comparisonSurface(input) {
  const r = analyzeOCEL(input);
  const objectTypes = countBy(r.objectSummaries, (s) => s.type);
  const eventTypes = countBy(input.events, (e) => e.activity);
  const e2o = {};
  for (const e of input.events) {
    for (const l of e.objects || []) {
      const q = (l.role || '(none)') + ':' + (l.type || '(untyped)');
      e2o[q] = (e2o[q] || 0) + 1;
    }
  }
  const o2o = countBy(input.relations || [], (x) => x.type);
  const variantsByObjectType = {};
  for (const v of r.variants) {
    for (const t of v.objectTypes) {
      variantsByObjectType[t] = variantsByObjectType[t] || {};
      variantsByObjectType[t][v.key] = (variantsByObjectType[t][v.key] || 0) + v.objectCount;
    }
  }
  return {
    objectTypes: objectTypes,
    eventTypes: eventTypes,
    eventToObjectLinks: e2o,
    objectToObjectRelations: o2o,
    variantsByObjectType: variantsByObjectType,
    multiObjectEvents: r.metrics.multiObjectEvents,
    deliveredEvents: input.events.length,
    distinctEvents: r.metrics.eventCount,
    refusals: countBy(r.refusals, (x) => x.code),
    diagnostics: countBy(r.diagnostics, (x) => x.code)
  };
}

/** The same surface built from an OCEL 2.0 JSON document, so a second implementation can be compared without being run. */
export function surfaceFromOCEL2(doc) {
  const objects = doc.objects || [];
  const events = doc.events || [];
  const typeOf = new Map(objects.map((o) => [o.id, o.type]));
  const e2o = {};
  const eventTypes = {};
  for (const e of events) {
    eventTypes[e.type] = (eventTypes[e.type] || 0) + 1;
    for (const l of e.relationships || []) {
      const q = (l.qualifier || '(none)') + ':' + (typeOf.get(l.objectId) || '(untyped)');
      e2o[q] = (e2o[q] || 0) + 1;
    }
  }
  return {
    objectTypes: countBy(objects, (o) => o.type),
    eventTypes: eventTypes,
    eventToObjectLinks: e2o,
    objectToObjectRelations: {},
    variantsByObjectType: {},
    multiObjectEvents: null,
    deliveredEvents: events.length,
    distinctEvents: null,
    refusals: {},
    diagnostics: {}
  };
}

/** compare(ours, theirs) -> differences, each naming the path and both values. A cap keeps a broken document readable. */
export function compareSurfaces(ours, theirs, limit = 200) {
  const diffs = [];
  const walk = (a, b, path) => {
    if (diffs.length >= limit) return;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
      if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push({ path: path, ours: a === undefined ? null : a, theirs: b === undefined ? null : b });
      return;
    }
    for (const k of Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort()) walk(a[k], b[k], path ? path + '.' + k : k);
  };
  walk(ours, theirs, '');
  return diffs;
}

export function toOCEL2(input) {
  const objectTypes = Array.from(new Set(input.objects.map((o) => o.type))).sort();
  const eventTypes = Array.from(new Set(input.events.map((e) => e.activity))).sort();
  return {
    objectTypes: objectTypes.map((name) => ({ name: name, attributes: [] })),
    eventTypes: eventTypes.map((name) => ({ name: name, attributes: [] })),
    objects: input.objects.map((o) => ({ id: o.id, type: o.type, attributes: [], relationships: [] })),
    events: input.events.map((e) => ({
      id: e.id,
      type: e.activity,
      time: new Date(e.timestamp).toISOString(),
      attributes: [],
      relationships: (e.objects || []).map((l) => ({ objectId: l.id, qualifier: l.role || '' }))
    }))
  };
}

/** What the file someone hands us is: our surface, an OCEL 2.0 document, or a full seven-key result. */
export function readSecondSide(file) {
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  if (doc && typeof doc === 'object' && OUTPUT_KEYS.every((k) => k in doc)) return { kind: 'result', surface: comparisonSurfaceFromResult(doc) };
  if (doc && Array.isArray(doc.events) && Array.isArray(doc.objects) && ('objectTypes' in doc || 'eventTypes' in doc)) return { kind: 'ocel2', surface: surfaceFromOCEL2(doc) };
  if (doc && typeof doc === 'object' && 'objectTypes' in doc && 'deliveredEvents' in doc) return { kind: 'surface', surface: doc };
  throw new Error('unrecognised second-side document: expected a surface, an OCEL 2.0 document or a seven-key result');
}

/** A surface from a full result, for the peer case where both sides implement the same contract. */
export function comparisonSurfaceFromResult(r) {
  const variantsByObjectType = {};
  for (const v of r.variants || []) {
    for (const t of v.objectTypes || []) {
      variantsByObjectType[t] = variantsByObjectType[t] || {};
      variantsByObjectType[t][v.key] = (variantsByObjectType[t][v.key] || 0) + v.objectCount;
    }
  }
  return {
    objectTypes: countBy(r.objectSummaries || [], (s) => s.type),
    eventTypes: r.metrics && r.metrics.activityCounts ? r.metrics.activityCounts : {},
    eventToObjectLinks: null,
    objectToObjectRelations: r.metrics && r.metrics.relationTypeCounts ? r.metrics.relationTypeCounts : {},
    variantsByObjectType: variantsByObjectType,
    multiObjectEvents: r.metrics ? r.metrics.multiObjectEvents ?? null : null,
    deliveredEvents: r.eventCoverage ? r.eventCoverage.totalEvents : null,
    distinctEvents: r.metrics ? r.metrics.eventCount : null,
    refusals: countBy(r.refusals || [], (x) => x.code),
    diagnostics: countBy(r.diagnostics || [], (x) => x.code)
  };
}

function ocelescopeReachable() {
  const r = spawnSync('python3', ['-c', 'import ocelescope, sys; sys.stdout.write(getattr(ocelescope, "__version__", "unknown"))'], { encoding: 'utf8' });
  if (r.status === 0) return { reachable: true, version: r.stdout.trim() };
  return { reachable: false, why: (r.stderr || r.error?.message || '').split('\n').filter(Boolean).slice(-1)[0] || 'python3 import failed' };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  if (has('--reachable')) {
    console.log(JSON.stringify(ocelescopeReachable(), null, 2));
    console.log('REACHABLE here: this harness, every source in the tree, the OCEL 2.0 export, a second-side file handed to us.');
    console.log('NOT REACHABLE here: an installed Ocelescope. PyPI serves a distribution named ocelescope (0.13.0, github.com/promi4s/ocelescope), but installing it is a new dependency and needs the owner\'s approval, so it is not installed and this harness has never been run against it.');
    process.exit(0);
  }
  const compareTo = opt('--compare');
  const wantSource = opt('--source');
  const outDir = opt('--export-ocel2');
  if (outDir) mkdirSync(outDir, { recursive: true });
  let failed = 0;
  for (const s of REPO_SOURCES) {
    const a = ocelFromRepoSource(s.id);
    if (!a.ok) { console.log(s.id + ': REFUSED ' + a.reason); failed += 1; continue; }
    const surface = comparisonSurface(a.input);
    console.log('\n' + s.id + '  [synthetic=' + a.source.synthetic + ']');
    console.log('  objects ' + JSON.stringify(surface.objectTypes) + '  delivered events ' + surface.deliveredEvents + '  distinct ' + surface.distinctEvents);
    console.log('  event types ' + JSON.stringify(surface.eventTypes));
    console.log('  e2o links ' + JSON.stringify(surface.eventToObjectLinks) + '  o2o ' + JSON.stringify(surface.objectToObjectRelations));
    console.log('  multi-object events ' + JSON.stringify(surface.multiObjectEvents));
    if (outDir) {
      const p = join(outDir, s.id + '.ocel2.json');
      writeFileSync(p, JSON.stringify(toOCEL2(a.input), null, 2) + '\n');
      console.log('  wrote ' + p);
    }
    if (compareTo && (!wantSource || wantSource === s.id)) {
      const second = readSecondSide(compareTo);
      const diffs = compareSurfaces(surface, second.surface);
      console.log('  compared with ' + compareTo + ' (read as a ' + second.kind + '): ' + diffs.length + ' difference(s)');
      for (const d of diffs) console.log('    ' + d.path + ': ours ' + JSON.stringify(d.ours) + ' / theirs ' + JSON.stringify(d.theirs));
      if (diffs.length) failed += 1;
    }
  }
  process.exit(failed ? 1 : 0);
}
