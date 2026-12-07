#!/usr/bin/env node
// Compare the peer fixture package against its variants, scenario by scenario, over the seven keys the contract returns.
// Every number that moves is listed with its before and after value, and every diagnostic or refusal code that appears,
// changes or disappears is listed with its count. The variant roots live outside the repository, because the variant
// archives are third-party files: pass them in.
//   node tools/ocel-peer-variants.mjs clean=<dir> duplicates=<dir> missing_references=<dir>
// A root may be either the directory holding the scenario folders or the directory above it.
import { existsSync, readdirSync } from 'node:fs';
import { analyzeOCEL } from '../src/process/ocel/index.js';
import { peerScenarios, ocelFromPeerScenario } from '../src/process/ocel/from-peer-fixtures.js';

function scenarioRoot(dir) {
  if (existsSync(dir + '/s01_partial_payment/events.json')) return dir;
  for (const name of readdirSync(dir)) {
    const inner = dir + '/' + name;
    if (existsSync(inner + '/s01_partial_payment/events.json')) return inner;
    if (existsSync(inner + '/fixtures/s01_partial_payment/events.json')) return inner + '/fixtures';
  }
  return dir;
}

function flat(prefix, value, out) {
  if (value === null || typeof value !== 'object') {
    out[prefix] = value;
    return out;
  }
  if (Array.isArray(value)) {
    out[prefix + '.length'] = value.length;
    return out;
  }
  for (const k of Object.keys(value).sort()) flat(prefix ? prefix + '.' + k : k, value[k], out);
  return out;
}

/** The seven keys, each reduced to numbers: arrays to lengths, code lists to counts per code. */
export function surface(result) {
  const out = {};
  out['objectSummaries.length'] = result.objectSummaries.length;
  out['objectTraces.length'] = result.objectTraces.length;
  out['variants.length'] = result.variants.length;
  for (const [k, v] of Object.entries(result.eventCoverage)) if (typeof v === 'number') out['eventCoverage.' + k] = v;
  for (const [k, v] of Object.entries(result.metrics)) {
    if (typeof v === 'number') out['metrics.' + k] = v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) if (typeof v2 === 'number') out['metrics.' + k + '.' + k2] = v2;
    }
  }
  const diag = {};
  for (const d of result.diagnostics) diag[d.code] = (diag[d.code] || 0) + d.count;
  for (const code of Object.keys(diag).sort()) out['diagnostics.' + code] = diag[code];
  const ref = {};
  for (const d of result.refusals) ref[d.code] = (ref[d.code] || 0) + d.count;
  for (const code of Object.keys(ref).sort()) out['refusals.' + code] = ref[code];
  return out;
}

const args = process.argv.slice(2).filter((a) => a.indexOf('=') !== -1);
if (!args.length) {
  console.log('usage: node tools/ocel-peer-variants.mjs clean=<dir> <variant>=<dir> ...');
  process.exitCode = 2;
} else {
  const roots = {};
  for (const a of args) {
    const i = a.indexOf('=');
    roots[a.slice(0, i)] = scenarioRoot(a.slice(i + 1));
  }
  const base = Object.keys(roots)[0];
  const scenarios = peerScenarios();
  const surfaces = {};
  for (const name of Object.keys(roots)) {
    surfaces[name] = {};
    for (const id of scenarios) {
      const a = ocelFromPeerScenario(id, { root: roots[name] });
      surfaces[name][id] = a.ok ? surface(analyzeOCEL(a.input)) : { 'not.expressible': a.reason };
    }
  }
  console.log('scenario\tvariant\tkey\t' + base + '\tvalue');
  let moved = 0;
  for (const id of scenarios) {
    for (const name of Object.keys(roots).slice(1)) {
      const b = surfaces[base][id];
      const v = surfaces[name][id];
      const keys = Array.from(new Set(Object.keys(b).concat(Object.keys(v)))).sort();
      for (const k of keys) {
        const before = b[k] === undefined ? '(absent)' : b[k];
        const after = v[k] === undefined ? '(absent)' : v[k];
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          console.log(id + '\t' + name + '\t' + k + '\t' + before + '\t' + after);
          moved += 1;
        }
      }
    }
  }
  console.log('');
  console.log('rows that moved: ' + moved);
}
