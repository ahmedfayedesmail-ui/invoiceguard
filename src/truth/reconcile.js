// src/truth/reconcile.js
// Many-to-many payment allocation and discrepancy detection from canonical records.
// All arithmetic is BigInt. Numbers are never created from floats here.
//
// Explicit Sign Semantics (M1 Correction Round):
// - invoice:     total.minor MUST be > 0n (positive billed amount). Zero or negative invoices are quarantined (invalid_document_sign).
// - payment:     total.minor MUST be > 0n (positive settled payment). Zero or negative payments (e.g. unmodelled refunds/reversals) are quarantined (invalid_document_sign) and never allocated.
// - credit_note: total.minor MUST be > 0n (positive credit magnitude reducing invoice outstanding). Zero or negative credit notes are quarantined (invalid_document_sign) and never increase outstanding balances.

import { money, sum, serialize as serializeMoney, allocate } from '../core/money.js';
import { createFinding } from '../core/evidence.js';
import { createHash } from 'node:crypto';

function hashOf(parts) { return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 16); }

export const FINDING_KINDS = Object.freeze({
  OVERPAYMENT: 'overpayment_detected',
  UNDERPAYMENT: 'underpayment_detected',
  UNMATCHED_INVOICE: 'unmatched_invoice',
  UNMATCHED_PAYMENT: 'unmatched_payment',
  DUPLICATE_PAYMENT: 'duplicate_payment',
  CREDIT_UNAPPLIED: 'credit_note_unapplied',
  CREDIT_AMBIGUOUS: 'credit_note_ambiguous_match',
  INVALID_SIGN: 'invalid_document_sign',
  PARTIAL_ALLOCATION: 'partial_allocation'
});

function quarantineInvalidSign(doc, runId, reason) {
  const absMinor = doc.total.minor < 0n ? -doc.total.minor : doc.total.minor;
  return createFinding({
    id: 'invalid-sign-' + hashOf([doc.key, doc.total.minor.toString()]),
    kind: FINDING_KINDS.INVALID_SIGN,
    severity: 'high',
    title: 'A ' + doc.type.replace('_', ' ') + ' carries a non-positive amount and was quarantined.',
    action: 'Verify whether this record is a refund, reversal, or malformed sign before including it in reconciliation.',
    valueClass: 'observed',
    financialClass: 'detected_exposure',
    direction: 'unknown',
    confidence: 1.0,
    confidenceMethod: 'sign-invariant-check',
    amount: money(absMinor, doc.currency),
    objects: [{ type: doc.type, id: doc.id }],
    events: [],
    evidence: [doc.provenance],
    calculation: doc.type + ' ' + doc.id + ' arrived with total ' + serializeMoney(doc.total).decimal + ' ' + doc.currency + ' (' + reason + ').',
    assumptions: ['Invoices, payments, and credit notes must carry strictly positive amounts in canonical reconciliation; refunds/reversals require explicit modelling.'],
    limits: ['Quarantined records are excluded from outstanding balances and allocations until corrected or modelled explicitly.'],
    tenantId: null,
    datasetId: runId
  });
}

/** Match payments and credit notes to invoices, returning allocations and findings. */
export function reconcile(canonical, { datasetValidated = false } = {}) {
  const docs = canonical.documents ?? [];
  const issues = [];
  const findings = [];

  const rawInvoices = docs.filter((d) => d.type === 'invoice');
  const rawCreditNotes = docs.filter((d) => d.type === 'credit_note');
  const rawPayments = docs.filter((d) => d.type === 'payment');

  // Finding 3: Only EMPTY when invoices, payments, AND credit notes are all absent.
  if (!rawInvoices.length && !rawPayments.length && !rawCreditNotes.length) {
    return Object.freeze({
      schema: 'invoiceguard.reconciliation.v1',
      status: 'EMPTY',
      invoiceCount: 0,
      paymentCount: 0,
      creditNoteCount: 0,
      allocations: [],
      findings: [],
      summary: { matched: 0, partial: 0, unmatched: 0, totalInvoiced: null, totalPaid: null, findingsBySeverity: { high: 0, medium: 0 } },
      issues,
      statement: 'No invoices, payments, or credit notes were submitted to reconcile.'
    });
  }

  // Finding 2: Enforce strict positive sign semantics and quarantine invalid signs.
  const invoices = [];
  for (const inv of rawInvoices) {
    if (inv.total.minor <= 0n) {
      findings.push(quarantineInvalidSign(inv, canonical.runId, 'invoice total must be strictly positive'));
      issues.push({ code: 'INVALID_DOCUMENT_SIGN', severity: 'blocking', message: inv.key + ' has non-positive total.', ids: [inv.key] });
      continue;
    }
    invoices.push(inv);
  }

  const creditNotes = [];
  for (const cn of rawCreditNotes) {
    if (cn.total.minor <= 0n) {
      findings.push(quarantineInvalidSign(cn, canonical.runId, 'credit note total must be strictly positive; negative credit notes cannot increase balances'));
      issues.push({ code: 'INVALID_DOCUMENT_SIGN', severity: 'blocking', message: cn.key + ' has non-positive total.', ids: [cn.key] });
      continue;
    }
    creditNotes.push(cn);
  }

  const payments = [];
  for (const pay of rawPayments) {
    if (pay.total.minor <= 0n) {
      findings.push(quarantineInvalidSign(pay, canonical.runId, 'payment total must be strictly positive; negative payments/refunds cannot allocate as payments'));
      issues.push({ code: 'INVALID_DOCUMENT_SIGN', severity: 'blocking', message: pay.key + ' has non-positive total.', ids: [pay.key] });
      continue;
    }
    payments.push(pay);
  }

  // Index invoices by every normalised reference they carry (deduplicated per invoice).
  const invoiceByRef = new Map();
  for (const inv of invoices) {
    const seenRefs = new Set();
    for (const ref of [inv.id, ...(inv.references ?? [])]) {
      const key = String(ref).toLowerCase().trim();
      if (!key || seenRefs.has(key)) continue;
      seenRefs.add(key);
      if (!invoiceByRef.has(key)) invoiceByRef.set(key, []);
      invoiceByRef.get(key).push(inv);
    }
  }

  // Mutable outstanding balances per invoice (BigInt).
  const outstanding = new Map(invoices.map((inv) => [inv.key, inv.total.minor]));
  const creditApplied = new Map(invoices.map((inv) => [inv.key, 0n]));

  // Finding 1: Apply credit notes ONCE — never double-apply to multiple invoices via shared reference.
  for (const cn of creditNotes) {
    const targetRef = cn.appliesTo ?? cn.references[0];
    if (!targetRef) {
      findings.push(createFinding({
        id: 'credit-unapplied-' + hashOf([cn.key]),
        kind: FINDING_KINDS.CREDIT_UNAPPLIED, severity: 'medium',
        title: 'A credit note is not linked to any invoice.',
        action: 'Check which invoice this credit note belongs to and link it.',
        valueClass: 'observed', financialClass: 'detected_exposure', direction: 'unknown',
        confidence: 0.9, confidenceMethod: 'no-reference-found',
        amount: cn.total,
        objects: [{ type: cn.type, id: cn.id }], events: [],
        evidence: [cn.provenance],
        calculation: 'Credit note ' + cn.id + ' total ' + serializeMoney(cn.total).decimal + ' ' + cn.currency + ' has no appliesTo reference.',
        assumptions: [],
        limits: ['This note may be linked to an invoice not included in this dataset.'],
        tenantId: null, datasetId: canonical.runId
      }));
      continue;
    }

    const sameCurrencyTargets = (invoiceByRef.get(String(targetRef).toLowerCase().trim()) ?? [])
      .filter((inv) => inv.currency === cn.currency);

    if (sameCurrencyTargets.length === 0) {
      findings.push(createFinding({
        id: 'credit-unapplied-' + hashOf([cn.key, targetRef]),
        kind: FINDING_KINDS.CREDIT_UNAPPLIED, severity: 'medium',
        title: 'A credit note references an invoice not found in this dataset.',
        action: 'Check whether the target invoice is missing from this dataset or uses a different currency.',
        valueClass: 'observed', financialClass: 'detected_exposure', direction: 'unknown',
        confidence: 0.85, confidenceMethod: 'reference-not-found',
        amount: cn.total,
        objects: [{ type: cn.type, id: cn.id }], events: [],
        evidence: [cn.provenance],
        calculation: 'Credit note ' + cn.id + ' references "' + targetRef + '" (' + serializeMoney(cn.total).decimal + ' ' + cn.currency + '), which matched 0 same-currency invoices.',
        assumptions: [],
        limits: ['The referenced invoice may exist outside this dataset or in another period.'],
        tenantId: null, datasetId: canonical.runId
      }));
      continue;
    }

    if (sameCurrencyTargets.length > 1) {
      // Ambiguous multi-invoice match through a shared reference -> hold for review, NEVER apply in full to every invoice.
      findings.push(createFinding({
        id: 'credit-ambiguous-' + hashOf([cn.key, targetRef, ...sameCurrencyTargets.map((i) => i.key)]),
        kind: FINDING_KINDS.CREDIT_AMBIGUOUS, severity: 'medium',
        title: 'A credit note matched multiple invoices through a shared reference and was held for review.',
        action: 'Specify the exact invoice identifier in appliesTo so the credit is not duplicated or misallocated.',
        valueClass: 'observed', financialClass: 'detected_exposure', direction: 'unknown',
        confidence: 0.9, confidenceMethod: 'ambiguous-multi-invoice-reference',
        amount: cn.total,
        objects: [{ type: cn.type, id: cn.id }, ...sameCurrencyTargets.map((i) => ({ type: i.type, id: i.id }))],
        events: [],
        evidence: [cn.provenance, ...sameCurrencyTargets.map((i) => i.provenance)],
        calculation: 'Credit note ' + cn.id + ' (' + serializeMoney(cn.total).decimal + ' ' + cn.currency + ') matched ' + sameCurrencyTargets.length + ' invoices via "' + targetRef + '": ' + sameCurrencyTargets.map((i) => i.id).join(', ') + '.',
        assumptions: ['A single credit note cannot be applied in full to multiple invoices.'],
        limits: ['No invoice balance was reduced by this credit note until an unambiguous target is provided.'],
        tenantId: null, datasetId: canonical.runId
      }));
      continue;
    }

    // Unambiguous single-invoice match: apply once up to outstanding balance.
    const inv = sameCurrencyTargets[0];
    const before = outstanding.get(inv.key) ?? 0n;
    const applied = cn.total.minor < before ? cn.total.minor : before;
    outstanding.set(inv.key, before - applied);
    creditApplied.set(inv.key, (creditApplied.get(inv.key) ?? 0n) + applied);
    const remainder = cn.total.minor - applied;
    if (remainder > 0n) {
      findings.push(createFinding({
        id: 'credit-unapplied-rem-' + hashOf([cn.key, inv.key]),
        kind: FINDING_KINDS.CREDIT_UNAPPLIED, severity: 'medium',
        title: 'A credit note exceeds the outstanding balance of its matched invoice.',
        action: 'Check whether the unapplied credit remainder should be refunded or applied to another invoice.',
        valueClass: 'calculated', financialClass: 'detected_exposure', direction: 'unknown',
        confidence: 0.9, confidenceMethod: 'credit-remainder',
        amount: money(remainder, cn.currency),
        objects: [{ type: cn.type, id: cn.id }, { type: inv.type, id: inv.id }],
        events: [],
        evidence: [cn.provenance, inv.provenance],
        calculation: 'Credit note ' + cn.id + ' (' + cn.total.minor.toString() + ' minor) - applied ' + applied.toString() + ' minor to ' + inv.id + ' = ' + remainder.toString() + ' minor unapplied.',
        assumptions: [],
        limits: ['Another invoice outside this dataset may absorb the unapplied credit remainder.'],
        tenantId: null, datasetId: canonical.runId
      }));
    }
  }

  // Allocations: for each valid positive payment, find matching invoices by reference and reduce outstanding.
  const allocations = [];
  const paymentKeysSeen = new Map();

  for (const pay of payments) {
    const fingerprint = [pay.currency, pay.total.minor.toString(), ...[...pay.references].sort()].join('|');
    if (paymentKeysSeen.has(fingerprint)) {
      findings.push(createFinding({
        id: 'dup-pay-' + hashOf([pay.key, paymentKeysSeen.get(fingerprint)]),
        kind: FINDING_KINDS.DUPLICATE_PAYMENT, severity: 'high',
        title: 'Two payments in this dataset have the same amount, currency and references.',
        action: 'Check whether both payments were actually made or whether one is a duplicate entry.',
        valueClass: 'observed', financialClass: 'detected_exposure', direction: 'owed_to_us',
        confidence: 0.85, confidenceMethod: 'exact-fingerprint-match',
        amount: pay.total,
        objects: [{ type: 'payment', id: pay.id }, { type: 'payment', id: paymentKeysSeen.get(fingerprint).split(':')[1] }],
        events: [],
        evidence: [pay.provenance],
        calculation: 'Payment ' + pay.id + ' fingerprint "' + fingerprint + '" matches a previous payment in this dataset.',
        assumptions: ['Payments with identical amount, currency and references on the same counterparty are probably one event recorded twice.'],
        limits: ['The other payment may be from a different period not in this dataset.'],
        tenantId: null, datasetId: canonical.runId
      }));
    } else {
      paymentKeysSeen.set(fingerprint, pay.key);
    }

    const matched = new Set();
    for (const ref of [pay.id, ...(pay.references ?? [])]) {
      const targets = invoiceByRef.get(String(ref).toLowerCase().trim()) ?? [];
      for (const inv of targets) {
        if (inv.currency === pay.currency) matched.add(inv);
      }
    }

    if (!matched.size) {
      findings.push(createFinding({
        id: 'unmatched-pay-' + hashOf([pay.key]),
        kind: FINDING_KINDS.UNMATCHED_PAYMENT, severity: 'medium',
        title: 'A payment could not be matched to any invoice in this dataset.',
        action: 'Check whether the invoice it belongs to is missing from this dataset or was already settled.',
        valueClass: 'observed', financialClass: 'detected_exposure', direction: 'owed_to_us',
        confidence: 0.75, confidenceMethod: 'no-reference-match',
        amount: pay.total,
        objects: [{ type: 'payment', id: pay.id }],
        events: [],
        evidence: [pay.provenance],
        calculation: 'Payment ' + pay.id + ' references ' + (pay.references.join(', ') || 'none') + '; no invoice in this dataset carries those references.',
        assumptions: [],
        limits: ['The invoice may exist in a different dataset or time window.'],
        tenantId: null, datasetId: canonical.runId
      }));
      allocations.push({ paymentKey: pay.key, invoiceKey: null, allocatedMinor: pay.total.minor.toString(), currency: pay.currency, status: 'UNMATCHED' });
      continue;
    }

    const matchedList = [...matched];
    const weights = matchedList.map((inv) => outstanding.get(inv.key) ?? 0n).map((n) => (n < 0n ? 0n : n));
    const totalWeight = weights.reduce((a, b) => a + b, 0n);
    let remainingPayment = pay.total.minor;

    if (totalWeight === 0n) {
      findings.push(createFinding({
        id: 'overpay-settled-' + hashOf([pay.key]),
        kind: FINDING_KINDS.OVERPAYMENT, severity: 'medium',
        title: 'A payment arrived for invoices that are already fully settled.',
        action: 'Check whether this payment should be refunded or applied to a different invoice.',
        valueClass: 'observed', financialClass: 'detected_exposure', direction: 'owed_to_us',
        confidence: 0.8, confidenceMethod: 'outstanding-balance-zero',
        amount: pay.total,
        objects: matchedList.map((inv) => ({ type: inv.type, id: inv.id })),
        events: [],
        evidence: [pay.provenance, ...matchedList.map((inv) => inv.provenance)],
        calculation: 'Payment ' + pay.id + ' total ' + serializeMoney(pay.total).decimal + ' ' + pay.currency + ' matched invoices that all have outstanding balance 0.',
        assumptions: [],
        limits: ['Earlier payments reducing those balances may not all be in this dataset.'],
        tenantId: null, datasetId: canonical.runId
      }));
      continue;
    }

    const shares = allocate(pay.total, weights);
    for (let i = 0; i < matchedList.length; i += 1) {
      const inv = matchedList[i];
      const share = shares[i];
      const before = outstanding.get(inv.key) ?? 0n;
      const applied = share.minor < before ? share.minor : before;
      outstanding.set(inv.key, before - applied);
      allocations.push({ paymentKey: pay.key, invoiceKey: inv.key, allocatedMinor: applied.toString(), currency: pay.currency, status: applied < share.minor ? 'PARTIAL' : 'MATCHED' });
      remainingPayment -= applied;
    }

    if (remainingPayment > 0n) {
      findings.push(createFinding({
        id: 'overpay-' + hashOf([pay.key]),
        kind: FINDING_KINDS.OVERPAYMENT, severity: 'medium',
        title: 'A payment is larger than the outstanding balance on its invoices.',
        action: 'Check whether the excess should be refunded, credited, or applied to another invoice.',
        valueClass: 'calculated', financialClass: 'detected_exposure', direction: 'owed_to_us',
        confidence: 0.9, confidenceMethod: 'allocation-remainder',
        amount: money(remainingPayment, pay.currency),
        objects: [{ type: pay.type, id: pay.id }, ...matchedList.map((inv) => ({ type: inv.type, id: inv.id }))],
        events: [],
        evidence: [pay.provenance],
        calculation: 'Payment ' + pay.id + ' total ' + serializeMoney(pay.total).decimal + ' - allocated ' + (pay.total.minor - remainingPayment).toString() + ' minor units = ' + remainingPayment.toString() + ' minor units unallocated.',
        assumptions: [],
        limits: ['Additional invoices outside this dataset may absorb the remainder.'],
        tenantId: null, datasetId: canonical.runId
      }));
    }
  }

  for (const inv of invoices) {
    const bal = outstanding.get(inv.key) ?? 0n;
    if (bal <= 0n) continue;
    findings.push(createFinding({
      id: 'unmatched-inv-' + hashOf([inv.key]),
      kind: FINDING_KINDS.UNMATCHED_INVOICE, severity: 'medium',
      title: 'An invoice has an outstanding balance with no matching payment in this dataset.',
      action: 'Check whether a payment for this invoice exists but was not included, or whether it is genuinely overdue.',
      valueClass: 'calculated', financialClass: 'detected_exposure', direction: 'owed_to_us',
      confidence: 0.75, confidenceMethod: 'no-payment-matched',
      amount: money(bal, inv.currency),
      objects: [{ type: inv.type, id: inv.id }],
      events: [],
      evidence: [inv.provenance],
      calculation: 'Invoice ' + inv.id + ' total ' + serializeMoney(inv.total).decimal + ' - credits applied ' + (creditApplied.get(inv.key) ?? 0n).toString() + ' - payments matched = outstanding ' + bal.toString() + ' minor units.',
      assumptions: [],
      limits: ['Payments outside this dataset may already cover this balance.'],
      tenantId: null, datasetId: canonical.runId
    }));
  }

  const invTotals = invoices.map((i) => i.total).filter(Boolean);
  const payTotals = payments.map((p) => p.total).filter(Boolean);
  const sameCur = (arr) => arr.length > 0 && arr.every((m) => m.currency === arr[0].currency);
  const totalInvoiced = sameCur(invTotals) ? sum(invTotals) : null;
  const totalPaid = sameCur(payTotals) ? sum(payTotals) : null;
  const matched = allocations.filter((a) => a.status === 'MATCHED').length;
  const partial = allocations.filter((a) => a.status === 'PARTIAL').length;

  return Object.freeze({
    schema: 'invoiceguard.reconciliation.v1',
    status: findings.length ? 'DIFFERENCES_FOUND' : 'RECONCILED',
    invoiceCount: rawInvoices.length,
    paymentCount: rawPayments.length,
    creditNoteCount: rawCreditNotes.length,
    allocations,
    findings,
    summary: {
      matched,
      partial,
      unmatched: allocations.filter((a) => a.status === 'UNMATCHED').length,
      totalInvoiced: totalInvoiced ? serializeMoney(totalInvoiced) : null,
      totalPaid: totalPaid ? serializeMoney(totalPaid) : null,
      findingsBySeverity: {
        high: findings.filter((f) => f.severity === 'high').length,
        medium: findings.filter((f) => f.severity === 'medium').length
      }
    },
    issues,
    statement: 'Allocations in this dataset are advisory. A matched allocation here does not confirm that the payment was received; it shows the references align.'
  });
}
