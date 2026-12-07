// References that point at nothing.
//
// The engine we ship keeps a link to an object it never saw and says nothing about it; a clean step may
// later drop the link, and the money that hung from it goes with it. So every financial reference is
// resolved here against the data that is actually present, and anything that does not resolve is
// reported with the exact reference, the record it sits on, and what to do about it.
//
// Checked references: a payment's bank transaction, a settlement line's settlement, a movement's invoice
// and settlement, a refund's original charge, and every invoice a payment was applied to.
//
// Conventions (README.md lists them for the owner to confirm):
//   - A missing reference is reported, never repaired and never silently dropped: the money stays in
//     the dataset and is excluded from the matched totals only where a total is explicitly a total of
//     matched money.
//   - Matching is exact and case-sensitive on the id as written, because ids are opaque.

import { normaliseCurrency, formatMinor } from './money.js';
import { createFinding, integrityIssue } from './findings.js';

export const RULES = { ref: { id: 'FIN-REF-01', version: '1', source: 'sfa/process/finance/README.md' } };

const ids = (list) => new Set((list ?? []).map((x) => String(x?.id ?? x)).filter(Boolean));

function danglingFinding(spec) {
  return createFinding({
    rule: RULES.ref, kind: 'dangling_reference',
    title: spec.title,
    action: spec.action,
    status: 'needs_review', currency: spec.currency, amountMinor: spec.amountMinor, direction: 'unknown', basis: 'observed',
    objects: spec.objects ?? [],
    events: spec.events,
    rows: spec.rows,
    calculation: spec.calculation,
    confidence: 'high',
    limits: ['The money is real; only the link is missing, so this record cannot be matched to the document it names.'],
  });
}

/**
 * findDanglingReferences({ invoices, payments, bankTransactions, settlements, settlementLines, events, allocations })
 * -> { findings, problems, checked, ok }
 */
export function findDanglingReferences(data = {}) {
  const findings = [];
  const problems = [];
  const unresolved = [];
  const invoiceIds = ids(data.invoices);
  const bankIds = ids(data.bankTransactions);
  const settlementIds = ids(data.settlements);
  const eventIds = ids(data.events);
  let checked = 0;

  const report = (spec) => {
    findings.push(danglingFinding(spec));
    if (spec.unresolved) unresolved.push(spec.unresolved);
    problems.push(integrityIssue({
      code: 'DANGLING_OBJECT_REF', severity: 'warning', handling: 'flagged_and_excluded',
      message: spec.integrityMessage,
      ids: spec.ids,
    }));
  };

  for (const [i, p] of (data.payments ?? []).entries()) {
    if (!p?.bankTransactionId) continue;
    checked++;
    if (bankIds.has(String(p.bankTransactionId))) continue;
    const currency = normaliseCurrency(p.currency);
    const row = { file: 'payments', line: Number.isInteger(p.row) ? p.row : i + 1, excerpt: [p.id, p.receivedOn ?? 'no date', formatMinor(p.amountMinor ?? 0, currency) + ' ' + currency, 'bank ' + p.bankTransactionId].join(' | ') };
    report({
      title: 'A payment points at a bank transaction that is not in the data.',
      action: 'Add the missing bank statement line, or correct the bank reference on the payment, then run the check again.',
      currency, amountMinor: p.amountMinor ?? 0,
      objects: [], events: [{ eventId: String(p.id), type: 'payment', time: p.receivedOn ?? '', objectIds: [], amountMinor: p.amountMinor ?? 0 }],
      rows: [row],
      calculation: 'payment ' + p.id + ' names bank transaction ' + p.bankTransactionId + ', which is not in the bank transactions provided',
      ids: [String(p.id), String(p.bankTransactionId)],
      unresolved: { kind: 'payment_bank_transaction', id: String(p.id), reference: String(p.bankTransactionId), amountMinor: p.amountMinor ?? 0, currency },
      integrityMessage: 'Payment ' + p.id + ' points at bank transaction ' + p.bankTransactionId + ', which is not in the data. The payment is kept and left out of the matched total.',
    });
  }

  for (const [i, l] of (data.settlementLines ?? []).entries()) {
    if (!l?.settlementId) continue;
    checked++;
    if (settlementIds.has(String(l.settlementId))) continue;
    const currency = normaliseCurrency(l.currency);
    report({
      title: 'A settlement line points at a settlement that is not in the data.',
      action: 'Upload the settlement this line belongs to, or remove the line if it belongs to another account.',
      currency, amountMinor: l.amountMinor ?? 0,
      objects: [{ type: 'settlement', id: String(l.settlementId) }],
      events: [{ eventId: String(l.id ?? 'line-' + (i + 1)), type: 'settlement_line', time: l.periodEnd ?? '', objectIds: [String(l.settlementId)], amountMinor: l.amountMinor ?? 0 }],
      rows: [{ file: l.file ?? 'settlement', line: Number.isInteger(l.line) ? l.line : i + 1, excerpt: [l.id ?? 'line ' + (i + 1), 'settlement ' + l.settlementId, formatMinor(l.amountMinor ?? 0, currency) + ' ' + currency].join(' | ') }],
      calculation: 'line ' + (l.line ?? i + 1) + ' names settlement ' + l.settlementId + ', which is not in the settlements provided',
      ids: [String(l.settlementId)],
      unresolved: { kind: 'line_settlement', id: String(l.id ?? 'line-' + (i + 1)), reference: String(l.settlementId), amountMinor: l.amountMinor ?? 0, currency },
      integrityMessage: 'A settlement line points at settlement ' + l.settlementId + ', which is not in the data. The line is kept and reported.',
    });
  }

  for (const [i, e] of (data.events ?? []).entries()) {
    const currency = normaliseCurrency(e?.currency ?? 'EUR');
    const row = { file: e?.source ?? 'movements', line: Number.isInteger(e?.row) ? e.row : i + 1, excerpt: [e?.id ?? 'row ' + (i + 1), e?.kind ?? '', e?.occurredAt ?? '', formatMinor(e?.amountMinor ?? 0, currency) + ' ' + currency].join(' | ') };
    if (e?.invoiceId) {
      checked++;
      if (!invoiceIds.has(String(e.invoiceId))) {
        report({
          title: 'A payment or charge points at an invoice that is not in the data.',
          action: 'Add the missing invoice or correct the reference on the record, then run the check again.',
          currency, amountMinor: e.amountMinor ?? 0,
          objects: [], events: [{ eventId: String(e.id), type: String(e.kind ?? 'movement'), time: e.occurredAt ?? '', objectIds: [String(e.invoiceId)], amountMinor: e.amountMinor ?? 0 }],
          rows: [row],
          calculation: 'record ' + e.id + ' names invoice ' + e.invoiceId + ', which is not in the invoice list',
          ids: [String(e.id), String(e.invoiceId)],
          unresolved: { kind: 'movement_invoice', id: String(e.id), reference: String(e.invoiceId), amountMinor: e.amountMinor ?? 0, currency },
          integrityMessage: 'Record ' + e.id + ' points at invoice ' + e.invoiceId + ', which is not in the data. The record is kept and reported.',
        });
      }
    }
    if (e?.settlementId) {
      checked++;
      if (!settlementIds.has(String(e.settlementId))) {
        report({
          title: 'A record points at a settlement that is not in the data.',
          action: 'Upload the settlement it names, or correct the reference on the record, then run the check again.',
          currency, amountMinor: e.amountMinor ?? 0,
          objects: [{ type: 'settlement', id: String(e.settlementId) }],
          events: [{ eventId: String(e.id), type: String(e.kind ?? 'movement'), time: e.occurredAt ?? '', objectIds: [String(e.settlementId)], amountMinor: e.amountMinor ?? 0 }],
          rows: [row],
          calculation: 'record ' + e.id + ' names settlement ' + e.settlementId + ', which is not in the settlements provided',
          ids: [String(e.id), String(e.settlementId)],
          unresolved: { kind: 'movement_settlement', id: String(e.id), reference: String(e.settlementId), amountMinor: e.amountMinor ?? 0, currency },
          integrityMessage: 'Record ' + e.id + ' points at settlement ' + e.settlementId + ', which is not in the data. The record is kept and reported.',
        });
      }
    }
    if (e?.originalChargeId) {
      checked++;
      if (!eventIds.has(String(e.originalChargeId))) {
        report({
          title: 'A refund points at a charge that is not in the data.',
          action: 'Add the original charge, or correct the reference on the refund, then run the check again.',
          currency, amountMinor: e.amountMinor ?? 0,
          objects: [], events: [{ eventId: String(e.id), type: String(e.kind ?? 'refund'), time: e.occurredAt ?? '', objectIds: [String(e.originalChargeId)], amountMinor: e.amountMinor ?? 0 }],
          rows: [row],
          calculation: 'refund ' + e.id + ' names charge ' + e.originalChargeId + ', which is not among the movements',
          ids: [String(e.id), String(e.originalChargeId)],
          unresolved: { kind: 'refund_charge', id: String(e.id), reference: String(e.originalChargeId), amountMinor: e.amountMinor ?? 0, currency },
          integrityMessage: 'Refund ' + e.id + ' points at charge ' + e.originalChargeId + ', which is not in the data. The refund is kept and reported.',
        });
      }
    }
  }

  for (const [i, a] of (data.allocations ?? []).entries()) {
    if (!a?.invoiceId) continue;
    checked++;
    if (invoiceIds.has(String(a.invoiceId))) continue;
    const currency = normaliseCurrency(a.currency ?? 'EUR');
    report({
      title: 'A payment was applied to an invoice that is not in the data.',
      action: 'Add the missing invoice or correct the payment, then run the check again.',
      currency, amountMinor: a.amountMinor ?? 0,
      objects: [], events: [{ eventId: String(a.paymentId ?? 'payment-' + (i + 1)), type: 'payment', time: '', objectIds: [String(a.invoiceId)], amountMinor: a.amountMinor ?? 0 }],
      rows: [{ file: 'payments', line: Number.isInteger(a.row) ? a.row : i + 1, excerpt: [a.paymentId ?? 'payment ' + (i + 1), 'applied to ' + a.invoiceId, formatMinor(a.amountMinor ?? 0, currency) + ' ' + currency].join(' | ') }],
      calculation: 'payment ' + (a.paymentId ?? i + 1) + ' was applied to invoice ' + a.invoiceId + ', which is not in the invoice list',
      ids: [String(a.paymentId ?? ''), String(a.invoiceId)].filter(Boolean),
      unresolved: { kind: 'allocation_invoice', id: String(a.paymentId ?? ''), reference: String(a.invoiceId), amountMinor: a.amountMinor ?? 0, currency },
      integrityMessage: 'A payment was applied to invoice ' + a.invoiceId + ', which is not in the data. The payment is kept and reported.',
    });
  }

  return { findings, problems, unresolved, checked, ok: findings.length === 0 };
}
