// Differential-testing PREPARATION against Ocelescope. This harness defines the comparison surface and exports OCEL 2.0.
// It does not run Ocelescope: that needs a package this tree does not have and a dependency the owner has not approved.
//
//   node tools/ocel-diff-ocelescope.mjs                     # print the comparison surface for every source in the tree
//   node tools/ocel-diff-ocelescope.mjs --export-ocel2 DIR  # write DIR/<id>.ocel2.json (OCEL 2.0 JSON) for each source
//   node tools/ocel-diff-ocelescope.mjs --reachable         # report whether an Ocelescope install is reachable here
//
// The comparison surface is the smallest set of facts two engines can disagree about without either being "wrong about a
// number": the object types and their counts, the event types and their counts, the event-to-object links by qualifier,
// the object-to-object relations by type, and the variant signature per object type.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { analyzeOCEL } from '../src/process/ocel/index.js';
import { REPO_SOURCES, ocelFromRepoSource } from '../src/process/ocel/from-sources.js';

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const has = (k) => argv.includes(k);

export function comparisonSurface(input) {
  const r = analyzeOCEL(input);
  const objectTypes = {};
  for (const s of r.objectSummaries) objectTypes[s.type] = (objectTypes[s.type] || 0) + 1;
  const eventTypes = {};
  for (const e of input.events) eventTypes[e.activity] = (eventTypes[e.activity] || 0) + 1;
  const e2o = {};
  for (const e of input.events) {
    for (const l of e.objects || []) {
      const q = (l.role || '(none)') + ':' + ((l.type || '(untyped)'));
      e2o[q] = (e2o[q] || 0) + 1;
    }
  }
  const o2o = {};
  for (const rel of input.relations || []) o2o[rel.type] = (o2o[rel.type] || 0) + 1;
  const variantsByType = {};
  for (const v of r.variants) {
    for (const t of v.objectTypes) {
      variantsByType[t] = variantsByType[t] || {};
      variantsByType[t][v.key] = (variantsByType[t][v.key] || 0) + v.objectCount;
    }
  }
  return {
    objectTypes: objectTypes,
    eventTypes: eventTypes,
    eventToObjectLinks: e2o,
    objectToObjectRelations: o2o,
    variantsByObjectType: variantsByType,
    events: input.events.length,
    objects: input.objects.length,
    multiObjectEvents: r.metrics.multiObjectEvents
  };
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

function ocelescopeReachable() {
  const r = spawnSync('python3', ['-c', 'import ocelescope, sys; sys.stdout.write(getattr(ocelescope, "__version__", "unknown"))'], { encoding: 'utf8' });
  if (r.status === 0) return { reachable: true, version: r.stdout.trim() };
  return { reachable: false, why: (r.stderr || r.error?.message || '').split('\n').filter(Boolean).slice(-1)[0] || 'python3 import failed' };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  if (has('--reachable')) {
    const reach = ocelescopeReachable();
    console.log(JSON.stringify(reach, null, 2));
    console.log('REACHABLE: the harness itself, every source in this tree, OCEL 2.0 export.');
    console.log('NOT REACHABLE here: an installed Ocelescope. PyPI serves a distribution named ocelescope (0.13.0, github.com/promi4s/ocelescope), but installing it is a new dependency and needs the owner\'s approval, so this harness does not install it.');
    process.exit(0);
  }
  const outDir = opt('--export-ocel2');
  if (outDir) mkdirSync(outDir, { recursive: true });
  for (const s of REPO_SOURCES) {
    const a = ocelFromRepoSource(s.id);
    if (!a.ok) { console.log(s.id + ': REFUSED ' + a.reason); continue; }
    const surface = comparisonSurface(a.input);
    console.log('\n' + s.id + '  [synthetic=' + a.source.synthetic + ']');
    console.log('  objects ' + JSON.stringify(surface.objectTypes) + '  events ' + surface.events + '  relations ' + JSON.stringify(surface.objectToObjectRelations));
    console.log('  event types ' + JSON.stringify(surface.eventTypes));
    console.log('  e2o links ' + JSON.stringify(surface.eventToObjectLinks));
    console.log('  multi-object events ' + JSON.stringify(surface.multiObjectEvents));
    if (outDir) {
      const p = join(outDir, s.id + '.ocel2.json');
      writeFileSync(p, JSON.stringify(toOCEL2(a.input), null, 2) + '\n');
      console.log('  wrote ' + p);
    }
  }
}
