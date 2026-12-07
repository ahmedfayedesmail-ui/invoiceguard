// One call from a source to the money: read it, reconcile it, read the process out of it, and say what could not be
// established. This is the interface the rest of the app uses; nothing here needs five objects assembled by hand.
//
// The result shape is fixed and documented in RESULT_KEYS. `financial.lines` and `financial.activities` are the two fields
// the money screen already reads from its data, so a caller can put this result straight into it.
import { parseSettlement } from '../../ingest/index.js';
import { logFromSettlementText } from '../from-settlement.js';
import { datasetFromSettlement, datasetFromVendorCsv } from './from-real-data.js';
import { datasetFromPeerEntities } from './from-peer-entities.js';
import { reconcile } from './reconcile.js';
import { financialProcess } from './process-intelligence.js';
import { agreedRateFindings } from './agreed-rate.js';
import { formatMinor } from '../../report/money.js';
import { count } from '../../contracts/plural.js';

export const RESULT_KEYS = Object.freeze([
  'ok',
  'status',
  'source',
  'currency',
  'counts',
  'dataset',
  'reconcile',
  'process',
  'findings',
  'notEstablished',
  'financial',
  'agreed',
]);

export const SOURCE_KINDS = Object.freeze(['settlement', 'vendor-csv', 'peer-entities', 'dataset']);

/* The fields each source kind reads. A field the pipeline does not read is named in notEstablished rather than ignored,
   the same discipline the engine applies to an event or object field it does not carry. */
export const SOURCE_FIELDS = Object.freeze({
  settlement: Object.freeze(['kind', 'id', 'label', 'text', 'fileName', 'origin', 'agreement']),
  'vendor-csv': Object.freeze(['kind', 'id', 'label', 'text', 'fileName', 'origin', 'decimal']),
  'peer-entities': Object.freeze(['kind', 'id', 'label', 'entities', 'origin']),
  dataset: Object.freeze(['kind', 'id', 'label', 'dataset', 'origin'])
});

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const money = (m, c) => (m === null || m === undefined ? 'nothing' : formatMinor(m, c));

/* A refusal is a result with the documented shape, never a throw and never a half-built object: the caller reads the same
   keys whatever happened, and status says which. `extra` carries whatever the refusal did establish (the findings that
   caused it, the dataset it could not reconcile) and nothing it did not. */
function refused(source, message, reason, extra = {}) {
  return {
    ok: false,
    status: 'refused',
    source: source,
    currency: extra.currency === undefined ? null : extra.currency,
    counts: extra.counts === undefined ? null : extra.counts,
    dataset: extra.dataset === undefined ? null : extra.dataset,
    reconcile: extra.reconcile === undefined ? null : extra.reconcile,
    process: null,
    findings: extra.findings || [{ code: 'SOURCE_REFUSED', severity: 'error', message: message, subject: { reason: reason }, source: 'source' }],
    notEstablished: extra.notEstablished || ['nothing: the source was refused before anything was read'],
    financial: { lines: extra.lines || [message], activities: [] },
    agreed: extra.agreed === undefined ? null : extra.agreed
  };
}

/**
 * runFinancePipeline(input, options) -> result
 *
 * input: { kind, text?, fileName?, origin?, decimal?, entities?, dataset?, label? }
 *   kind 'settlement'      text of a settlement report, read by the existing parseSettlement
 *   kind 'vendor-csv'      text of the vendor invoice export, with the decimal convention stated
 *   kind 'peer-entities'   a parsed entities.json from the fixture package
 *   kind 'dataset'         a dataset already in this model, for callers that build one themselves
 *
 * options: { origin: 'uploaded' | 'synthetic' | 'third-party' } -- required for settlement text, because whether the rows
 * are a real upload or a fixture is a fact about the file, not a default.
 */
export function runFinancePipeline(input, options = {}) {
  if (!input || typeof input !== 'object') return refused({ id: null, kind: null, label: 'no source', origin: null }, 'No source was given, so nothing was read.', 'NO_INPUT');
  const kind = input.kind;
  if (SOURCE_KINDS.indexOf(kind) === -1) return refused({ id: null, kind: String(kind), label: String(kind), origin: null }, 'This source kind is not one the money pipeline reads: ' + String(kind) + '.', 'UNKNOWN_SOURCE_KIND');

  const origin = input.origin || options.origin || (kind === 'peer-entities' ? 'third-party' : null);
  const label = input.label || input.fileName || kind;
  const source = { id: String(input.id || label), kind: kind, label: String(label), origin: origin };

  let built = null;
  let processResult = null;
  let agreedResult = null;
  const notEstablished = [];
  const readFields = SOURCE_FIELDS[kind] || [];
  for (const field of Object.keys(input).sort()) {
    if (readFields.indexOf(field) === -1) notEstablished.push('the input field "' + field + '" is not one this source kind reads, so it was not used');
  }

  if (kind === 'settlement') {
    if (origin !== 'uploaded' && origin !== 'synthetic') {
      return refused(source, 'A settlement report has to say whether it is an upload or a synthetic fixture; that is a fact about the file, not a default.', 'ORIGIN_REQUIRED');
    }
    const parsed = parseSettlement(String(input.text || ''), { fileName: label });
    if (!parsed.ok) return refused(source, 'We could not read this settlement file: ' + String(parsed.message || parsed.error), String(parsed.error));
    built = datasetFromSettlement(parsed);
    const log = logFromSettlementText(String(input.text || ''), { origin: origin });
    if (log.ok) processResult = financialProcess({ parsed: parsed, events: log.log.events, settlements: built.settlements, invoices: built.dataset.invoices });
    if (input.agreement && typeof input.agreement === 'object') agreedResult = agreedRateFindings({ parsed: parsed, feePreviewText: input.agreement.feePreviewText, store: input.agreement.store });
    else notEstablished.push('the process view could not be built from this file: ' + String(log.error));
  } else if (kind === 'vendor-csv') {
    if (origin !== 'uploaded' && origin !== 'synthetic') {
      return refused(source, 'An invoice export has to say whether it is an upload or a synthetic fixture; that is a fact about the file, not a default.', 'ORIGIN_REQUIRED');
    }
    built = datasetFromVendorCsv(String(input.text || ''), { decimal: input.decimal || 'comma' });
    if (!built.dataset) return refused(source, 'We could not read this invoice export: ' + built.notes.join('; '), built.reason || 'VENDOR_CSV_UNREADABLE');
  } else if (kind === 'peer-entities') {
    built = datasetFromPeerEntities(input.entities);
    if (!built.dataset) return refused(source, 'This scenario cannot be held in the money model: ' + built.notes.join('; '), 'NOT_EXPRESSIBLE');
  } else {
    if (!input.dataset || typeof input.dataset !== 'object') return refused(source, 'No dataset was given.', 'NO_DATASET');
    built = { dataset: input.dataset, notes: [], counts: null };
  }

  const result = reconcile(built.dataset);
  /* A dataset the reconciliation refuses has no totals, and every figure below is derived from those totals. Rather than
     build a result out of nothing, the refusal is returned as the result it is, carrying the findings that caused it. */
  if (!result.totals) {
    return refused(source, 'This dataset cannot be reconciled, so no figure is stated about it: ' + result.findings.map((f) => f.message).join(' '), 'NOT_RECONCILABLE', {
      currency: typeof built.dataset.currency === 'string' && built.dataset.currency !== '' ? built.dataset.currency : null,
      counts: built.counts || null,
      dataset: built.dataset,
      reconcile: result,
      findings: result.findings.map((f) => Object.assign({ severity: 'error', source: 'reconcile' }, f)),
      notEstablished: ['nothing: the dataset was refused before any figure was computed'],
      lines: result.findings.map((f) => f.message)
    });
  }
  const currency = result.totals ? result.totals.currency : (built.dataset.currency || null);
  const n = (a) => (Array.isArray(a) ? a.length : 0);
  const counts = Object.assign({}, built.counts || {}, {
    invoices: result.invoices.length,
    payments: result.payments.length,
    settlements: result.settlements.length,
    payouts: result.payouts.length,
    bankTransactions: n(built.dataset.bankTransactions),
    creditNotes: result.creditNotes.length,
    refunds: result.refunds.length,
    events: processResult && processResult.aggregates ? processResult.aggregates.events : 0
  });

  /* What the data could not settle. These are not findings: nothing is wrong, the source simply does not carry the thing,
     and a reader who is not told will assume it was checked. */
  if (!result.payments.length && result.invoices.length) notEstablished.push('no payments are in this source, so no invoice is credited with money received');
  if (!(Array.isArray(built.dataset.bankTransactions) ? built.dataset.bankTransactions : []).length) notEstablished.push('no bank transaction is in this source, so nothing here is checked against the bank');
  if (result.settlements.length && result.settlements.every((s) => s.relation === 'not stated')) notEstablished.push('no settlement names the invoices it covers, so a settlement is checked against its own lines only');
  for (const note of built.notes || []) notEstablished.push(note);
  if (processResult && processResult.aggregates && processResult.aggregates.span.ordersWithSpan === 0 && processResult.aggregates.orders > 0) notEstablished.push('no row in this source carries a time of day, so how long an order took cannot be measured');

  if (agreedResult) for (const note of agreedResult.notEstablished) notEstablished.push(note);
  const findings = []
    .concat(result.findings.map((f) => Object.assign({ severity: 'error', source: 'reconcile' }, f)))
    .concat(agreedResult ? agreedResult.findings.map((f) => Object.assign({ severity: 'error', source: 'agreed' }, f)) : [])
    .concat(processResult ? processResult.findings.map((f) => Object.assign({ severity: 'error', source: 'process' }, f)) : [])
    .sort((a, b) => cmpStr(a.code, b.code) || cmpStr(JSON.stringify(a.subject), JSON.stringify(b.subject)));

  // The two fields the money screen reads, in plain words, with no adjectives and no claim beyond the figures.
  const lines = [];
  lines.push('Read ' + (counts.rows === undefined ? count(counts.invoices, 'invoice') : count(counts.rows, 'line')) + ' from ' + source.label + ': ' + count(counts.invoices, 'invoice') + ', ' + count(counts.payments, 'payment') + ', ' + count(counts.settlements, 'settlement') + ', ' + count(counts.payouts, 'payout') + ' in ' + (currency || 'no stated currency') + '.');
  if (result.totals) {
    lines.push('Invoiced ' + money(result.totals.invoicedMinor, currency) + ', credited ' + money(result.totals.creditedMinor, currency) + ', received ' + money(result.totals.allocatedMinor, currency) + ', still open ' + money(result.totals.openMinor, currency) + '.');
    if (result.settlements.length) lines.push('Settled ' + money(result.totals.settledMinor, currency) + ' and paid out ' + money(result.totals.paidOutMinor, currency) + '.');
  }
  if (processResult && processResult.aggregates && processResult.aggregates.orders) {
    lines.push('The process view reads ' + count(processResult.aggregates.orders, 'order') + ' through ' + count(processResult.aggregates.events, 'event') + '.');
  }
  if (!findings.length) lines.push('Every check this source supports holds.');
  else lines.push(count(findings.length, 'finding') + ', listed below with the object each one is about.');

  return {
    ok: result.ok && (!processResult || processResult.ok) && findings.length === 0,
    status: findings.length ? 'findings' : 'ready',
    source: source,
    currency: currency,
    counts: counts,
    dataset: built.dataset,
    reconcile: result,
    process: processResult,
    findings: findings,
    notEstablished: [...new Set(notEstablished)].sort(cmpStr),
    financial: {
      lines: lines,
      activities: processResult && processResult.aggregates ? processResult.aggregates.activities.map((a) => a.activity) : []
    },
    agreed: agreedResult ? { findings: agreedResult.findings.length, skus: agreedResult.skus.length } : null
  };
}
