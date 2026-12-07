#!/usr/bin/env node
// The peer fixture package, adapted scenario by scenario and run through the engine: what fits, what does not, and what
// comes out of it. NOT_EXPRESSIBLE is a result here, not a failure. Only entities.json and events.json are read; the
// manifests are not opened, because two of them describe the other side's expected answers.
//   node tools/ocel-peer.mjs [scenario-id ...]
import { analyzeOCEL, discoverObjectCentric } from '../src/process/ocel/index.js';
import { peerScenarios, ocelFromPeerScenario } from '../src/process/ocel/from-peer-fixtures.js';

const named = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ids = named.length ? named : peerScenarios();
let expressible = 0;
let notExpressible = 0;
for (const id of ids) {
  const a = ocelFromPeerScenario(id);
  if (!a.ok) {
    notExpressible += 1;
    console.log(id + ': ' + a.reason);
    continue;
  }
  expressible += 1;
  const r = analyzeOCEL(a.input);
  const d = discoverObjectCentric(r);
  const diag = {};
  for (const x of r.diagnostics) diag[x.code] = (diag[x.code] || 0) + x.count;
  const ref = {};
  for (const x of r.refusals) ref[x.code] = (ref[x.code] || 0) + x.count;
  const objTotal = Object.values(a.mapping.objectsByType).reduce((x, y) => x + y, 0);
  console.log(id);
  console.log('  ' + objTotal + ' object(s) ' + JSON.stringify(a.mapping.objectsByType));
  console.log('  ' + r.metrics.eventCount + ' event(s), ' + r.metrics.activityCount + ' activit(ies), ' + r.metrics.variantCount + ' variant(s), ' + r.metrics.objectCount + ' object(s) in the result');
  console.log('  refusals ' + JSON.stringify(ref) + '  diagnostics ' + JSON.stringify(diag) + (r.metrics.diagnosticsTruncated ? '  TRUNCATED' : ''));
  const types = Object.keys(d.objectTypes).sort();
  for (const t of types) {
    const o = d.objectTypes[t];
    console.log('  graph ' + t + ': ' + o.objects + ' object(s), ' + o.edgeCount + ' edge(s), ' + o.ties.pairs + ' tie pair(s), verdict: ' + (o.tieVerdict.allEdgesDependOnTie ? 'whole graph rests on an ordering the data does not contain' : o.tieVerdict.statement));
  }
  if (a.provenance.declaredButUnused.length) console.log('  declared but in no event: ' + a.provenance.declaredButUnused.join(', '));
  if (a.provenance.objectsUndeclaredInEntities.length) console.log('  in an event but not declared: ' + a.provenance.objectsUndeclaredInEntities.join(', '));
}
console.log('expressible ' + expressible + ', not expressible ' + notExpressible + ', of ' + ids.length);
process.exitCode = notExpressible && !named.length ? 0 : 0;
