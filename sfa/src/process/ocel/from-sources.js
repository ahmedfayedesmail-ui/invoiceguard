// Adapter: the inputs the sfa side already produces or consumes in this tree -> the object-centric input analyzeOCEL reads.
// Three sources exist in the repository and nothing else is invented here:
//   settlement        fixtures/settlement/*.txt   read by parseSettlement, through logFromSettlementText (the reader the
//                                                 money side already uses)
//   vendor invoices   fixtures/generic/*.csv      read by the csv-generic connector, the same one the data page is proved on
//   planted log       src/process/planted.js      the synthetic order log the Process page itself renders
// Every one of them is synthetic, and each result says so: the log carries ORIGINS and SYNTHETIC_LABEL from
// src/process/event-log.js, and the mapping returned here repeats it. Generated data is never presented as real material.
import { readFileSync } from 'node:fs';
import { csvGeneric } from '../../connectors/csv-generic.js';
import { createRegistry } from '../../connectors/contract.js';
import { SYNTHETIC_LABEL } from '../event-log.js';
import { logFromSettlementText } from '../from-settlement.js';
import { makePlantedLog } from '../planted.js';
import { logToOCEL } from './from-log.js';

const ROOT = new URL('../../../', import.meta.url);

/** The columns of the generic invoice list, mapped by hand because the file comes from a system this tool does not know. */
export const VENDOR_INVOICE_MAPPING = Object.freeze({
  date: 'Invoice date',
  amount: 'Amount',
  currency: 'Currency',
  reference: 'Invoice no',
  counterparty: 'Vendor',
  description: 'Description'
});

/** The object types each source's own data proves. Anything else in the adapted input is invented, and is refused. */
export const PROVEN_OBJECT_TYPES = Object.freeze({
  settlement: Object.freeze(['Order', 'Settlement']),
  'vendor-invoices': Object.freeze(['Order']),
  'planted-log': Object.freeze(['Order'])
});

/** Every source of this kind that exists in the tree. A source not listed here is not wired, and says so rather than being guessed at. */
export const REPO_SOURCES = Object.freeze([
  Object.freeze({
    id: 'settlement-distinct-instants-2026-03',
    kind: 'settlement',
    path: 'fixtures/settlement/settlement-distinct-instants-2026-03.txt',
    synthetic: true,
    what: 'A settlement file in the same reader shape, hand-authored so that every row of an order carries its own instant. No file, reader or generator in this tree produces distinct instants: the generated files stamp every row of an order with one moment. It exists to show the graph that rests on time instead of on an event id.'
  }),
  Object.freeze({
    id: 'settlement-synthetic-2026-01',
    kind: 'settlement',
    path: 'fixtures/settlement/settlement-synthetic-2026-01.txt',
    synthetic: true,
    what: 'A settlement file, one row per fee line, read by the repository settlement reader.'
  }),
  Object.freeze({
    id: 'settlement-days-2026-02',
    kind: 'settlement',
    path: 'fixtures/settlement/settlement-days-2026-02.txt',
    synthetic: true,
    what: 'A settlement file whose dates are day-only, so the precision rule has something to refuse.'
  }),
  Object.freeze({
    id: 'vendor-invoices-2026-11',
    kind: 'vendor-invoices',
    path: 'fixtures/generic/vendor-invoices-2026-11.csv',
    synthetic: true,
    what: 'The delimited invoice list the neutral reader and the data page are proved on. One invoice per row: it is a list, not a lifecycle.'
  }),
  Object.freeze({
    id: 'planted-process-log',
    kind: 'planted-log',
    synthetic: true,
    path: 'src/process/planted.js',
    what: 'The synthetic order log the Process page renders, seed 5, 300 orders. Faults are planted on purpose.'
  })
]);

/**
 * logFromVendorInvoices(bytes, { name }) -> { ok:false, reason } | { ok:true, log, counts }
 * One invoice becomes one Order and one event. The file is a list of invoices, so no order has a second event and the
 * engine will report every order as a single-event object; that is the shape of the data, not a defect of the adapter.
 * Money is not carried: amountCents stays 0 and the mapping says so, because the object-centric contract has no money field.
 */
export function logFromVendorInvoices(bytes, opts = {}) {
  const name = opts.name ?? 'vendor-invoices.csv';
  const registry = createRegistry([csvGeneric]);
  const claim = registry.forFile(bytes);
  if (!claim.connector) return { ok: false, reason: 'NO_CONNECTOR_CLAIMED: ' + claim.why };
  const out = claim.connector.read(bytes, VENDOR_INVOICE_MAPPING, { name: name, locale: 'eu', dateFormat: 'YYYY-MM-DD' });
  if (!out.ok) return { ok: false, reason: out.reason };
  const events = [];
  let noReference = 0;
  let noReadableDate = 0;
  for (const r of out.records) {
    const reference = r.values.reference;
    if (typeof reference !== 'string' || reference.trim() === '') { noReference += 1; continue; }
    const day = r.values.day;
    const ms = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day + 'T00:00:00Z') : NaN;
    if (!Number.isSafeInteger(ms)) { noReadableDate += 1; continue; }
    events.push({
      caseId: reference,
      activity: 'Invoice issued',
      timestamp: ms,
      precision: 'day',
      actor: typeof r.values.counterparty === 'string' ? r.values.counterparty : null,
      amountCents: 0,
      currency: typeof r.values.currency === 'string' ? r.values.currency : null,
      source: { file: 0, line: r.source.row, settlementId: '' },
      synthetic: true
    });
  }
  const log = { meta: { origin: 'synthetic', label: SYNTHETIC_LABEL }, events: events };
  return {
    ok: true,
    log: log,
    counts: {
      rowsRead: out.records.length,
      rowsRefused: out.refusals.length,
      refusals: out.refusals.map(function (x) {
        return { row: x.row, column: x.key, reason: x.reason };
      }),
      events: events.length,
      noReference: noReference,
      noReadableDate: noReadableDate,
      delimiter: out.delimiter,
      sha256: out.sha256
    }
  };
}

/** logFromPlanted({ seed, cases }): the log the Process page renders, from the module that produces it. */
export function logFromPlanted(opts = {}) {
  const seed = opts.seed ?? 5;
  const cases = opts.cases ?? 300;
  const planted = makePlantedLog({ seed: seed, cases: cases });
  return {
    ok: true,
    log: planted.log,
    truth: planted.truth,
    counts: { cases: planted.truth.cases, events: planted.truth.events }
  };
}

/**
 * ocelFromRepoSource(id, opts) -> { ok:false, reason } | { ok:true, source, read, log, input, mapping }
 * opts.settlementObjects is passed through to logToOCEL; nothing else is a knob here.
 */
export function ocelFromRepoSource(id, opts = {}) {
  const source = REPO_SOURCES.find(function (s) {
    return s.id === id;
  });
  if (!source) {
    return { ok: false, reason: 'UNKNOWN_SOURCE: ' + id + ' is not one of the sources that exist in this tree (' + REPO_SOURCES.map(function (s) { return s.id; }).join(', ') + ')' };
  }
  let read;
  if (source.kind === 'settlement') {
    const text = readFileSync(new URL(source.path, ROOT), 'utf8');
    const r = logFromSettlementText(text, { origin: 'synthetic' });
    if (!r.ok) return { ok: false, source: source, reason: r.error + ': ' + r.message };
    read = { log: r.log, counts: r.counts };
  } else if (source.kind === 'vendor-invoices') {
    read = logFromVendorInvoices(readFileSync(new URL(source.path, ROOT)), { name: source.path.split('/').pop() });
    if (!read.ok) return { ok: false, source: source, reason: read.reason };
  } else if (source.kind === 'planted-log') {
    read = logFromPlanted(opts.planted);
  } else {
    return { ok: false, source: source, reason: 'UNKNOWN_KIND: ' + source.kind };
  }
  const adapted = logToOCEL(read.log, { settlementObjects: opts.settlementObjects });
  if (!adapted.ok) return { ok: false, source: source, reason: 'LOG_NOT_ADAPTABLE: ' + adapted.problems.join('; ') };
  /* A Payout or a BankTransaction is never assumed. The adapter reports the types the source's own data proves, and refuses
     an input that carries any other type rather than passing an invented object through to the engine. */
  const proven = PROVEN_OBJECT_TYPES[source.kind];
  const byType = {};
  for (const o of adapted.input.objects) byType[o.type] = (byType[o.type] || 0) + 1;
  const invented = Object.keys(byType).filter(function (t) {
    return proven.indexOf(t) === -1;
  }).sort();
  if (invented.length) {
    return { ok: false, source: source, reason: 'INVENTED_OBJECT_TYPE: this source proves ' + proven.join(', ') + ' and the adapted input carries ' + invented.join(', ') };
  }
  return {
    ok: true,
    source: {
      id: source.id,
      kind: source.kind,
      path: source.path,
      synthetic: source.synthetic,
      label: source.synthetic ? SYNTHETIC_LABEL : null,
      what: source.what
    },
    read: read.counts,
    log: read.log,
    input: adapted.input,
    mapping: adapted.mapping,
    provenance: { typesProven: proven.slice(), objectsByType: byType, inventedTypes: [] }
  };
}
