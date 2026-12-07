// Benchmark the OCEL 2.0 reader and the engine over a directory of OCEL 2.0 JSON logs.
//
//   node tools/ocel2-benchmark.mjs <directory-of-json-logs>
//
// The package this was written for is 28 scenarios exported three ways (clean, duplicates, missing_references), 84 files.
// Every property is recomputed from the bytes in front of us and printed with the files it holds in, rather than taken
// from a description of the package. The tool reads the logs, never writes one, and needs no network.
//
// What the duplicates variant shows, and why: its two same-id repeats are s01 and s13, and those files come out identical
// to clean because the export that produced this OCEL form had already collapsed the repeat. Its two new-id
// re-deliveries are s03 and s11, and those are the only duplicates files that differ from clean, each by one added event
// under a new id. So the variant is consistent with its description; the OCEL form simply cannot show a repeat by id. This
// contract carries no event attributes, so the engine reads those two added events as CONTENT_IDENTICAL_EVENTS rather than
// as a repeat of a known id.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ocel2ToEngineInput, analyzeOCEL } from '../src/process/ocel/index.js';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node tools/ocel2-benchmark.mjs <directory-of-json-logs>');
  process.exit(2);
}

const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
if (!files.length) {
  console.error('no .json log in ' + dir);
  process.exit(2);
}

const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
const split = (name) => {
  const at = name.lastIndexOf('__');
  return at === -1 ? [name, ''] : [name.slice(0, at), name.slice(at + 2)];
};

const rows = [];
for (const file of files) {
  const text = readFileSync(join(dir, file), 'utf8');
  const doc = JSON.parse(text);
  const conv = ocel2ToEngineInput(doc);
  const started = process.hrtime.bigint();
  const result = analyzeOCEL(conv.input);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  const again = analyzeOCEL(JSON.parse(JSON.stringify(conv.input)));
  const codes = new Map();
  for (const d of result.diagnostics) codes.set(d.code, (codes.get(d.code) || 0) + (d.count || 1));
  rows.push({
    file: file,
    scenario: split(file.replace(/\.json$/, ''))[0],
    variant: split(file.replace(/\.json$/, ''))[1],
    objects: conv.counts.objects,
    events: conv.counts.events,
    links: conv.counts.links,
    missingLinks: conv.counts.missingLinks,
    objectToObjectLinks: conv.counts.objectToObjectLinks,
    objectToObjectWithoutQualifier: conv.counts.objectToObjectWithoutQualifier,
    epochAttributes: conv.counts.attributesWithEpochTime,
    engineObjects: result.metrics.objectCount,
    engineEvents: result.metrics.eventCount,
    engineRelations: result.metrics.relationCount,
    brokenRelations: result.metrics.brokenRelationCount,
    activities: result.metrics.activityCount,
    variants: result.metrics.variantCount,
    diagnostics: result.diagnostics.length,
    refusals: result.refusals.length,
    ms: ms,
    identical: JSON.stringify(result) === JSON.stringify(again),
    codes: codes,
    doc: doc,
    conv: conv
  });
}

console.log('OCEL 2.0 benchmark: ' + rows.length + ' logs in ' + dir);
console.log('');

// 1. What the bytes are. Recomputed, not taken from anyone's description of the package.
console.log('THE BYTES');
console.log('  objects ' + sum(rows, 'objects') + ', events ' + sum(rows, 'events') + ', event-to-object links ' + sum(rows, 'links') + ', object-to-object links ' + sum(rows, 'objectToObjectLinks'));
const withMissing = rows.filter((r) => r.missingLinks);
console.log('  event links naming an object the log does not hold: ' + sum(rows, 'missingLinks') + (withMissing.length ? ' in ' + withMissing.map((r) => r.file).join(', ') : ' in any file'));
const noQualifier = rows.filter((r) => r.objectToObjectWithoutQualifier);
console.log('  object-to-object links with no qualifier: ' + sum(rows, 'objectToObjectWithoutQualifier') + (noQualifier.length ? ' in ' + noQualifier.map((r) => r.file).join(', ') : ' in any file'));
const qualifiers = new Map();
for (const r of rows) for (const rel of r.conv.input.relations) qualifiers.set(rel.type || '(none)', (qualifiers.get(rel.type || '(none)') || 0) + 1);
console.log('  object-to-object link types the logs state: ' + [...qualifiers.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => t + ' ' + n).join(', '));
console.log('  attributes stamped 1970-01-01T00:00:00Z ("no time"): ' + sum(rows, 'epochAttributes'));
const repeatedIds = rows.filter((r) => {
  const ids = r.doc.events.map((e) => String(e.id));
  return new Set(ids).size !== ids.length;
});
console.log('  files that repeat an event id: ' + repeatedIds.length);
console.log('');

// 2. How the variants differ from the clean file of the same scenario. Set differences, so the shape of each variant is
//    stated rather than counted.
console.log('HOW EACH VARIANT DIFFERS FROM ITS CLEAN FILE');
const byScenario = new Map();
for (const r of rows) {
  if (!byScenario.has(r.scenario)) byScenario.set(r.scenario, new Map());
  byScenario.get(r.scenario).set(r.variant, r);
}
const idsOf = (r) => ({
  objects: new Set(r.doc.objects.map((o) => String(o.id))),
  events: new Set(r.doc.events.map((e) => String(e.id))),
  o2o: new Set(r.doc.objects.flatMap((o) => (o.relationships || []).map((x) => o.id + ' -> ' + x.objectId + ' [' + (x.qualifier || '') + ']')))
});
const diff = (a, b) => [...a].filter((x) => !b.has(x)).sort();
for (const [scenario, variants] of [...byScenario.entries()].sort()) {
  const clean = variants.get('clean');
  if (!clean) continue;
  for (const [variant, r] of [...variants.entries()].sort()) {
    if (variant === 'clean') continue;
    const c = idsOf(clean);
    const v = idsOf(r);
    const added = { objects: diff(v.objects, c.objects), events: diff(v.events, c.events), o2o: diff(v.o2o, c.o2o) };
    const removed = { objects: diff(c.objects, v.objects), events: diff(c.events, v.events), o2o: diff(c.o2o, v.o2o) };
    const any = added.objects.length || added.events.length || added.o2o.length || removed.objects.length || removed.events.length || removed.o2o.length;
    if (!any) continue;
    const say = (label, list) => (list.length ? ' ' + label + ' ' + list.join(' | ') : '');
    console.log('  ' + scenario + ' [' + variant + ']:' + say('+objects', added.objects) + say('-objects', removed.objects) + say('+events', added.events) + say('-events', removed.events) + say('+o2o', added.o2o) + say('-o2o', removed.o2o));
  }
}
console.log('');

// 2b. Each event a variant adds, held against the events already in that file: is it the same event arriving twice?
console.log('EVENTS A VARIANT ADDS, AGAINST THE FILE THEY LAND IN');
const twinOf = (ev, others) => others.find((o) => String(o.type) === String(ev.type) && String(o.time) === String(ev.time) &&
  JSON.stringify((o.relationships || []).map((x) => String(x.objectId)).sort()) === JSON.stringify((ev.relationships || []).map((x) => String(x.objectId)).sort()));
let addedCount = 0;
for (const r of rows) {
  const clean = rows.find((x) => x.scenario === r.scenario && x.variant === 'clean');
  if (!clean || r.variant === 'clean') continue;
  const cleanIds = new Set(clean.doc.events.map((e) => String(e.id)));
  const added = r.doc.events.filter((e) => !cleanIds.has(String(e.id)));
  for (const ev of added) {
    addedCount++;
    const twin = twinOf(ev, r.doc.events.filter((e) => String(e.id) !== String(ev.id)));
    const attrsDiffer = twin ? JSON.stringify(ev.attributes || []) !== JSON.stringify(twin.attributes || []) : false;
    const names = twin ? [...new Set([...(ev.attributes || []), ...(twin.attributes || [])].map((a) => a.name))].sort().join(', ') : '';
    console.log('  ' + r.file.replace(/\.json$/, '') + ': ' + ev.id + ' (' + ev.type + ' at ' + ev.time + ') ' +
      (twin ? 'matches ' + twin.id + ' in activity, instant and objects' + (attrsDiffer ? '; its attributes differ (' + names + ')' : '; its attributes are the same') : 'matches no other event'));
  }
}
console.log('  events added by a variant: ' + addedCount);
console.log('');

// 2c. Objects that state no object-to-object link, per scenario's clean file. A re-export that drops relationship-less
//     objects is visible here as a smaller count for that scenario.
const noRel = (r) => r.doc.objects.filter((o) => !(o.relationships || []).length).length;
const cleanRows = rows.filter((r) => r.variant === 'clean').sort((a, b) => (a.scenario < b.scenario ? -1 : 1));
console.log('OBJECTS THAT STATE NO OBJECT-TO-OBJECT LINK');
console.log('  ' + rows.reduce((n, r) => n + noRel(r), 0) + ' objects across ' + rows.length + ' files');
console.log('  per scenario, clean file: ' + cleanRows.map((r) => r.scenario + ' ' + noRel(r)).join(', '));
console.log('');

// 3. What the engine made of them.
const codeTotals = new Map();
const refusalTotals = new Map();
for (const r of rows) {
  for (const [code, n] of r.codes) codeTotals.set(code, (codeTotals.get(code) || 0) + n);
  for (const x of analyzeOCEL(r.conv.input).refusals) refusalTotals.set(x.code, (refusalTotals.get(x.code) || 0) + (x.count || 1));
}
console.log('THE ENGINE');
console.log('  objects ' + sum(rows, 'engineObjects') + ', events ' + sum(rows, 'engineEvents') + ', relations ' + sum(rows, 'engineRelations') + ', broken relations ' + sum(rows, 'brokenRelations') + ', activities ' + sum(rows, 'activities') + ', variants ' + sum(rows, 'variants'));
console.log('  refusals: ' + ([...refusalTotals.entries()].sort().map(([c, n]) => c + ' ' + n).join(', ') || 'none'));
console.log('  diagnostics, counted: ' + ([...codeTotals.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => c + ' ' + n).join(', ') || 'none'));
console.log('  same input analysed twice gives the same bytes: ' + rows.filter((r) => r.identical).length + ' of ' + rows.length);
console.log('  slowest ' + Math.max(...rows.map((r) => r.ms)).toFixed(1) + ' ms, total ' + sum(rows, 'ms').toFixed(0) + ' ms');
console.log('');

// 4. One line per file, so a reader can check any single log.
console.log('PER FILE');
console.log('  file | objects events links missingLinks o2o | engine objects events relations | diagnostics refusals | ms');
for (const r of rows) {
  console.log('  ' + [r.file.replace(/\.json$/, ''), r.objects, r.events, r.links, r.missingLinks, r.objectToObjectLinks, r.engineObjects, r.engineEvents, r.engineRelations, r.diagnostics, r.refusals, r.ms.toFixed(1)].join(' | '));
}
console.log('');

console.log('PER FILE DIAGNOSTICS');
for (const r of rows) {
  const codes = [...r.codes.entries()].sort().map(([c, n]) => c + ' ' + n).join(', ');
  if (codes) console.log('  ' + r.file.replace(/\.json$/, '') + ' | ' + codes);
}
