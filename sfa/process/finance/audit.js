// One dataset in, one result envelope out (docs/platform/FINDINGS-CONTRACT.md v1).
//
// The checks run in an order that matters: references first (so a link to a document that is not there
// is reported before anything tries to use it), then duplicates (so a movement counted twice is reported
// before a total counts it), then allocation, then reconciliation, then net revenue. Each check keeps
// its own findings; this file only collects them, orders them and states what ran and what did not.
//
// The envelope carries the contract's fields, plus four additive sections the contract has no shape for
// yet and which the platform can ignore: totals, allocation, reconciliation and netRevenueDetail. They
// are reported to the platform lane as proposed additions, not slipped in silently.

import { SCHEMA, sortFindings, integrityIssue, unclaimable, REAL_DATA_LIMIT } from './findings.js';
import { normaliseCurrency, formatMinor } from './money.js';
import { allocatePayments } from './allocation.js';
import { reconcileSettlement } from './reconcile.js';
import { findDuplicateMovements } from './duplicates.js';
import { findDanglingReferences } from './dangling.js';
import { computeNetRevenue } from './net-revenue.js';
import { sha256Hex } from './hash.js';

const stable = (value) => {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  return JSON.stringify(value ?? null);
};

/**
 * auditFinances(dataset, options) -> contract result envelope.
 * options.parsedSettlements: parseSettlement() output, for the net revenue section.
 */
export function auditFinances(dataset, options = {}) {
  if (!dataset || typeof dataset !== 'object') throw new Error('auditFinances needs a dataset.');
  const label = String(dataset.meta?.label ?? '');
  // A dataset is synthetic when it says so; anything else is the seller's own report. Both are checked:
  // refusing real data left the seller with no allocation and no reconciliation on the only data that
  // matters. What changes is the label and the claim, not whether the checks run.
  const synthetic = dataset.meta?.synthetic === true || /SYNTHETIC/i.test(label);
  const currency = normaliseCurrency(dataset.currency ?? dataset.meta?.currency ?? 'EUR');

  const dangling = findDanglingReferences({
    invoices: dataset.invoices, payments: dataset.payments, bankTransactions: dataset.bankTransactions,
    settlements: dataset.settlements, settlementLines: dataset.settlementLines, events: dataset.events,
  });
  const duplicates = findDuplicateMovements({ events: dataset.events ?? [] });
  // A duplicate copy is left out of the paid totals by id, because a total must not count one movement
  // twice. It is still in the data, and the duplicate finding names it.
  const paymentIds = new Set((dataset.payments ?? []).map((p) => String(p.id)));
  const excludePaymentIds = [
    ...duplicates.excludedIds.filter((id) => paymentIds.has(String(id))).map((id) => ({ id, reason: 'DUPLICATE_COPY' })),
    ...dangling.unresolved.filter((u) => u.kind === 'payment_bank_transaction' && paymentIds.has(u.id)).map((u) => ({ id: u.id, reason: 'DANGLING_BANK_REFERENCE' })),
  ];
  const allocation = allocatePayments({ invoices: dataset.invoices ?? [], payments: dataset.payments ?? [], options: { excludePaymentIds } });
  const settlement = dataset.settlements?.[0];
  const reconciliation = settlement
    ? reconcileSettlement({ settlement: { ...settlement, lines: dataset.settlementLines ?? [] }, invoices: dataset.invoices ?? [] })
    : null;
  const netRevenue = options.parsedSettlements ? computeNetRevenue(options.parsedSettlements) : null;

  const integrity = [...dangling.problems, ...duplicates.problems, ...allocation.problems, ...(reconciliation?.problems ?? [])];
  const blocking = integrity.filter((i) => i.severity === 'blocking');

  const all = [...dangling.findings, ...duplicates.findings, ...allocation.findings, ...(reconciliation?.findings ?? [])];
  // Data we did not generate gets the same checks and the same findings, minus the claim: every finding
  // carries the limit that says these rules were validated on generated data, and none is claimable.
  const labelled = synthetic ? all : all.map(unclaimable);
  const findings = blocking.length ? [] : sortFindings(labelled);

  const notRun = [];
  if (!reconciliation) notRun.push({ rule: 'FIN-REC-01', reason: 'No settlement was in the dataset, so nothing was checked against invoices.' });
  if (!netRevenue) notRun.push({ rule: 'FIN-NET-01', reason: 'The settlement files were not parsed for this run, so net revenue per order was not calculated.' });
  if (blocking.length) notRun.push({ rule: 'ALL', reason: 'A blocking integrity problem means no finding is published from this dataset until it is fixed.' });

  const rowCount = (dataset.invoices?.length ?? 0) + (dataset.payments?.length ?? 0) + (dataset.events?.length ?? 0) + (dataset.settlementLines?.length ?? 0);
  const fingerprint = sha256Hex(stable({
    currency, invoices: dataset.invoices ?? [], payments: dataset.payments ?? [], bankTransactions: dataset.bankTransactions ?? [],
    settlements: dataset.settlements ?? [], settlementLines: dataset.settlementLines ?? [], events: dataset.events ?? [],
  }));

  const totals = {};
  for (const [c, t] of Object.entries(allocation.totals ?? {})) {
    totals[c] = {
      invoiced: formatMinor(t.invoicedMinor, c),
      paid: formatMinor(t.paidMinor, c),
      outstanding: formatMinor(t.outstandingMinor, c),
      unapplied: formatMinor(t.unappliedMinor, c),
      countedTwice: formatMinor(duplicates.totals?.[c]?.extraMinor ?? 0, c),
    };
  }

  return {
    schema: SCHEMA,
    dataset: {
      id: String(dataset.meta?.id ?? (synthetic ? 'synthetic-' + (dataset.meta?.seed ?? 'unknown') : 'supplied-' + fingerprint.slice(0, 12))),
      synthetic,
      label: label || (synthetic ? 'SYNTHETIC generated data' : 'Seller-supplied settlement report'),
      currency,
      periodStart: settlement?.periodStart ?? null,
      periodEnd: settlement?.periodEnd ?? null,
      rowCount,
      sha256: fingerprint,
      validation: {
        dataOrigin: synthetic ? 'generated' : 'supplied',
        rulesValidatedOnGeneratedDataOnly: true,
        findingsCanBeClaimable: synthetic,
        limit: synthetic ? null : REAL_DATA_LIMIT,
      },
    },
    integrity,
    settlementAudit: { ran: !!reconciliation, notRun },
    netRevenue: netRevenue
      ? { ran: true, total: netRevenue.total.amount, totalByCurrency: netRevenue.total.byCurrency, byOrder: netRevenue.byOrder, reconciles: netRevenue.reconciles, residual: netRevenue.residual.amount, residualByCurrency: netRevenue.residual.byCurrency, issues: netRevenue.issues }
      : { ran: false, total: null, byOrder: [], reconciles: false, residual: null },
    process: { ran: false, comparable: false, reason: 'The process view of these movements is produced by the engine lane from the same events; this check does not run it and does not claim its results.' },
    findings,
    totals,
    allocation: { invoices: allocation.invoices, payments: allocation.payments, totals: allocation.totals },
    reconciliation: reconciliation ? { status: reconciliation.status, matched: reconciliation.matched, differences: reconciliation.differences.map((d) => ({ ...d, findingId: d.finding.id })), totals: reconciliation.totals } : null,
    netRevenueDetail: netRevenue,
  };
}

/** Integrity issues for a dataset whose own files could not be read at all (used by the caller). */
export function datasetUnreadable(reason) {
  return integrityIssue({ code: 'DATASET_UNREADABLE', severity: 'blocking', message: reason, ids: [], handling: 'refused' });
}
