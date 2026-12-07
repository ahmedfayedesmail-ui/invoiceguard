// Deliberately broken engines, and which benchmark row catches each one.
//
//   node tools/peer-mutations.mjs
//
// Each mutation is a real defect an engineer could commit, applied to the source as a one-line replacement, written to a
// sibling temp module, imported with a cache-busting query, and run through a benchmark. A mutation is caught only when a
// row differs for the right reason: a figure, a missing mustFind, or a mustNotFind that fires. A mutation that only makes
// the run throw does not count as caught, and a mutation nothing catches is a hole in the benchmark, not in the engine.
//
// Two benchmarks, because a rule is only proven able to fail where its inputs exist: the 38-row peer and own-scenario
// table (runner 'peer', the default) and the simulation corpus (runner 'sim'), which is the only place the settlement
// unit check and the settlement view comparison have anything to read.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPeerBenchmark } from './peer-benchmark.mjs';
import { runSimBenchmark } from './finance-sim-benchmark.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIN = join(HERE, '../src/process/finance');

const MUTATIONS = [
  { id: 'CONTROL-open-off-by-one', file: 'reconcile.js',
    find: 'inv.openMinor = inv.grossMinor - inv.creditedMinor - inv.allocatedMinor;',
    replace: 'inv.openMinor = inv.grossMinor - inv.creditedMinor - inv.allocatedMinor + 1;',
    why: 'a control: one minor unit of drift in what is open. If this one survives, the harness is broken, not the benchmark.', control: true },
  { id: 'open-ignores-credit-notes', file: 'reconcile.js',
    find: 'inv.openMinor = inv.grossMinor - inv.creditedMinor - inv.allocatedMinor;',
    replace: 'inv.openMinor = inv.grossMinor - inv.allocatedMinor;',
    why: 'an invoice credited in full still reads as open' },
  { id: 'duplicate-ids-not-collapsed', file: 'reconcile.js',
    find: 'if (group.length === 1) { unique.push(group[0]); continue; }',
    replace: 'if (group.length >= 1) { unique.push(...group); continue; }',
    why: 'a repeated id is counted as two objects, so the money doubles' },
  { id: 'allocation-capped-at-invoice', file: 'reconcile.js',
    find: 'inv.allocatedMinor += a.amountMinor;',
    replace: 'inv.allocatedMinor += (inv.grossMinor === null ? a.amountMinor : Math.min(a.amountMinor, inv.grossMinor));',
    why: 'an allocation larger than the invoice is capped instead of reported' },
  { id: 'non-integer-amount-accepted', file: 'reconcile.js',
    find: "if (minorOf(row[f]) === null) findings.push(finding('AMOUNT_NOT_AN_INTEGER'",
    replace: "if (false) findings.push(finding('AMOUNT_NOT_AN_INTEGER'",
    why: 'a decimal amount is carried instead of refused' },
  { id: 'credit-subtracted-twice', file: 'reconcile.js',
    find: 'inv.openMinor = inv.grossMinor - inv.creditedMinor - inv.allocatedMinor;',
    replace: 'inv.openMinor = inv.grossMinor - 2 * inv.creditedMinor - inv.allocatedMinor;',
    why: 'what was credited is taken off the invoice twice' },
  { id: 'settlement-total-ignored', file: 'reconcile.js',
    find: 'const total = s.totalMinor === undefined ? lineSum : s.totalMinor;',
    replace: 'const total = lineSum;',
    why: "the settlement's own stated total is replaced by the sum of its lines" },
  { id: 'bank-leg-dropped', file: 'reconcile.js',
    find: "findings.push(finding('BANK_TRANSACTION_NOT_PAYOUT'",
    replace: "if (false) findings.push(finding('BANK_TRANSACTION_NOT_PAYOUT'",
    why: 'a payout whose bank transaction carries a different amount is not reported', all: true },
  { id: 'split-invented-oldest-first', file: 'reconcile.js',
    find: "findings.push(finding('ALLOCATION_SPLIT_NOT_STATED'",
    replace: "if (false) findings.push(finding('ALLOCATION_SPLIT_NOT_STATED'",
    why: 'a payment covering several invoices with no stated split is credited to no one and nobody is told, where the honest answer is to say so; the same defect as allocating it to the oldest invoice first, which is what an engine does when it will not abstain' },
  { id: 'split-allocated-oldest-first', file: 'reconcile.js',
    find: "      if (p.splitUnstated === true) {\n        findings.push(finding('ALLOCATION_SPLIT_NOT_STATED', 'Payment ' + p.id + ' covers several invoices and the source never says how the money was split, so no invoice is credited with it.', { paymentId: String(p.id), namedInvoiceIds: (Array.isArray(p.namedInvoiceIds) ? p.namedInvoiceIds.map(String) : []) }, amount));\n      } else {",
    replace: "      if (false) {\n        findings.push(finding('ALLOCATION_SPLIT_NOT_STATED', 'Payment ' + p.id + ' covers several invoices and the source never says how the money was split, so no invoice is credited with it.', { paymentId: String(p.id), namedInvoiceIds: (Array.isArray(p.namedInvoiceIds) ? p.namedInvoiceIds.map(String) : []) }, amount));\n      } else if (p.splitUnstated === true) {\n        let left = amount;\n        for (const id of (Array.isArray(p.namedInvoiceIds) ? p.namedInvoiceIds.map(String) : []).sort()) {\n          const inv = invoiceById.get(id);\n          if (!inv || left <= 0 || inv.grossMinor === null) continue;\n          const give = Math.min(left, inv.grossMinor - inv.allocatedMinor);\n          if (give <= 0) continue;\n          inv.allocatedMinor += give;\n          allocatedTotal += give;\n          left -= give;\n        }\n      } else {",
    why: 'a payment covering several invoices with no stated split is paid to them oldest-first by id instead of being left uncredited and reported: the engine will not abstain, so it invents a split' },
  { id: 'units-charged-not-compared', file: 'reconcile.js', runner: 'sim',
    find: 'if (!(u.chargedUnits > u.orderedUnits)) continue;',
    replace: 'if (true) continue;',
    why: 'a per-unit charge for more units than the order states is read and then ignored, so the settlement says nothing about it' },
  { id: 'views-ignore-orphan-money', file: 'process-intelligence.js', runner: 'sim',
    find: 'const comparableMinor = lineSum === null ? null : lineSum - orphanMinor;',
    replace: 'const comparableMinor = lineSum;',
    why: 'money the file puts on no order is compared against an event log that cannot hold it, so an adjustment becomes a false accusation that the two views disagree' },
  { id: 'charged-above-agreed-not-reported', file: 'agreed-rate.js', runner: 'sim',
    find: 'if (overMinor <= TOLERANCE_MINOR) continue;',
    replace: 'if (true) continue;',
    why: 'a fee charged above the agreed fee per unit is computed and then not reported, so the product says nothing about the money it exists to find' },
  { id: 'currencies-summed-together', file: 'from-peer-entities.js',
    find: 'if (ordered.length > 1) return { ok: false,',
    replace: 'if (false) return { ok: false,',
    why: 'a scenario in two currencies is reconciled as if it were in one' }
];

const outcomeOf = (rows) => {
  const differing = rows.filter((r) => r.outcome === 'differs');
  if (!differing.length) return { caught: false, rows: [] };
  return {
    caught: true,
    rows: differing.map((r) => ({
      scenario: r.scenario,
      kind: (r.differences || []).length ? 'figure ' + r.differences.map((d) => d.field).join(',') : (r.missingFindings || []).length ? 'missing mustFind ' + r.missingFindings.join(',') : 'mustNotFind ' + (r.forbiddenFindings || []).join(',')
    }))
  };
};

/* The simulation baseline, measured once on the unmutated tree, so a sim mutation is judged against the same numbers the
   report quotes. */
const simBaseline = (() => {
  const t = runSimBenchmark({ from: 1, to: 40 }).totals;
  return { found: t.found, missed: t.missed, falseAlarms: t.falseAlarms, abstainingFiles: t.abstainingFiles, byKind: t.byKind };
})();
const simSignature = (t) => JSON.stringify({ found: t.found, missed: t.missed, falseAlarms: t.falseAlarms, abstainingFiles: t.abstainingFiles });

const results = [];
for (const m of MUTATIONS) {
  const source = readFileSync(join(FIN, m.file), 'utf8');
  const occurrences = source.split(m.find).length - 1;
  if (occurrences === 0) { results.push({ mutation: m.id, why: m.why, outcome: 'could not be applied: the line is not in the source' }); continue; }
  const mutated = m.all ? source.split(m.find).join(m.replace) : source.replace(m.find, m.replace);
  const temp = join(FIN, '.__mutant_' + m.id.replace(/[^a-z0-9]+/gi, '_') + '.js');
  writeFileSync(temp, mutated);
  let rows = null;
  let sim = null;
  let threw = null;
  try {
    const mod = await import(pathToFileURL(temp).href + '?v=' + Date.now());
    if (m.runner === 'sim') {
      const injected = m.file === 'reconcile.js' ? { reconcile: mod.reconcile } : m.file === 'process-intelligence.js' ? { financialProcess: mod.financialProcess } : m.file === 'agreed-rate.js' ? { agreedRateFindings: mod.agreedRateFindings } : { datasetFromSettlement: mod.datasetFromSettlement };
      sim = runSimBenchmark({ from: 1, to: 40, injected: injected }).totals;
    } else {
      rows = runPeerBenchmark(m.file === 'reconcile.js' ? { reconcile: mod.reconcile } : { datasetFromPeerEntities: mod.datasetFromPeerEntities });
    }
  } catch (error) {
    threw = String(error && error.message ? error.message : error);
  } finally {
    unlinkSync(temp);
  }
  if (threw) { results.push({ mutation: m.id, why: m.why, outcome: 'the run threw, which does not count as caught: ' + threw.slice(0, 120) }); continue; }
  if (m.runner === 'sim') {
    const same = simSignature(sim) === simSignature(simBaseline);
    const changed = [];
    for (const k of ['found', 'missed', 'falseAlarms', 'abstainingFiles']) if (sim[k] !== simBaseline[k]) changed.push(k + ' ' + simBaseline[k] + ' -> ' + sim[k]);
    results.push({ mutation: m.id, why: m.why, outcome: same ? 'SURVIVED: the simulation table is unchanged' : 'caught by the simulation table: ' + changed.join(', ') });
    continue;
  }
  const o = outcomeOf(rows);
  results.push({ mutation: m.id, why: m.why, outcome: o.caught ? 'caught by ' + o.rows.length + ' row(s): ' + o.rows.slice(0, 3).map((r) => r.scenario + ' (' + r.kind + ')').join('; ') : 'SURVIVED: no row differs' });
}

for (const r of results) console.log(r.mutation.padEnd(34) + ' ' + r.outcome + '\n' + ' '.repeat(35) + 'defect: ' + r.why);
const control = results.find((r) => r.mutation.startsWith('CONTROL'));
console.log('');
console.log('control: ' + (control && control.outcome.startsWith('caught') ? 'caught, so the harness can catch a one-unit drift' : 'NOT CAUGHT, so the harness proves nothing below'));
const survived = results.filter((r) => r.outcome.startsWith('SURVIVED'));
console.log('');
console.log('simulation baseline: ' + JSON.stringify({ found: simBaseline.found, missed: simBaseline.missed, falseAlarms: simBaseline.falseAlarms, abstainingFiles: simBaseline.abstainingFiles }));
console.log('mutations ' + results.length + ': ' + (results.length - survived.length - results.filter((r) => r.outcome.startsWith('could not') || r.outcome.startsWith('the run threw')).length) + ' caught, ' + survived.length + ' survived, ' + results.filter((r) => r.outcome.startsWith('could not') || r.outcome.startsWith('the run threw')).length + ' inconclusive');
if (survived.length) { console.log('survivors: ' + survived.map((r) => r.mutation).join(', ')); process.exit(1); }
