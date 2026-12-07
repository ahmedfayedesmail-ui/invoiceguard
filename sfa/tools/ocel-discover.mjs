#!/usr/bin/env node
// The discovered object-centric graph of a source in this tree, per object type, with the verdict a reader needs first:
// whether the ordering in that graph exists in the data at all, or rests on sequencing rows that share one instant.
//   node tools/ocel-discover.mjs                       # every source in the tree
//   node tools/ocel-discover.mjs <source-id> [...]     # just the named ones
import { analyzeOCEL, discoverObjectCentric } from '../src/process/ocel/index.js';
import { REPO_SOURCES, ocelFromRepoSource } from '../src/process/ocel/from-sources.js';

const named = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ids = named.length ? named : REPO_SOURCES.map((s) => s.id);
let failed = 0;
for (const id of ids) {
  const a = ocelFromRepoSource(id);
  if (!a.ok) {
    console.log(id + ': ' + a.reason);
    failed += 1;
    continue;
  }
  const d = discoverObjectCentric(analyzeOCEL(a.input));
  console.log(id + '  [' + (a.source.synthetic ? 'synthetic' : 'real') + ']  ' + a.source.path);
  for (const [type, o] of Object.entries(d.objectTypes)) {
    console.log('  ' + type + ': ' + o.objects + ' object(s), ' + o.events + ' event(s), ' + o.edgeCount + ' edge(s), ' + o.ties.pairs + ' tie pair(s)');
    for (const [k, e] of Object.entries(o.edges)) {
      console.log('    ' + k + '  x' + e.count + (e.dependsOnTie ? '  (rests on a tie: ' + e.tieCount + ' of ' + e.count + ')' : ''));
    }
    console.log('    starts ' + JSON.stringify(o.starts) + '  ends ' + JSON.stringify(o.ends));
    console.log('    verdict: ' + o.tieVerdict.statement);
  }
  console.log('');
}
process.exitCode = failed ? 1 : 0;
