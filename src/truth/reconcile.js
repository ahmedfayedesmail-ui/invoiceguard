// src/truth/reconcile.js
// Many-to-many payment allocation and discrepancy detection from canonical records.
// All arithmetic is BigInt. Numbers are never created from floats here.
 
import { money, add, subtract, zero, isZero, isNegative, isPositive, sum, serialize as serializeMoney, allocate, isMoney } from '../core/money.js';
import { createFinding, provenance } from '../core/evidence.js';
import { createHash } from 'node:crypto';
 
function hashOf(parts) { return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 16); }
 
const FINDING_KINDS = Object.freeze({
  OVERPAYMENT: 'overpayment_detected',
  UNDERPAYMENT: 'underpayment_detected',
  UNMATCHED_INVOICE: 'unmatched_invoice',
  UNMATCHED_PAYMENT: 'unmatched_payment',
  DUPLICATE_PAYMENT: 'duplicate_payment',
  CREDIT_UNAPPLIED: 'credit_note_unapplied',
  PARTIAL_ALLOCATION: 'partial_allocation'
});
 
/** Match payments and credit notes to invoices, returning allocations and findings. */
export function reconcile(canonical, { datasetValidated = false } = {}) {
  const docs = canonical.documents ?? [];
  const issues = [];
  const findings = [];
 
  const invoices = docs.filter((d) => d.type === 'invoice');
  const creditNotes = docs.filter((d) => d.type === 'credit_note');
  const payments = docs.filter((d) => d.type === 'payment');
 
  if (!invoices.length && !payments.length) {
    return { schema: 'invoiceguard.reconciliation.v1', status: 'EMPTY', allocations: [], findings: [], issues };
  }
 
  // Index invoices by every normalised reference they carry.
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
 
  // Apply credit notes first.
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
    const targets = invoiceByRef.get(targetRef.toLowerCase().trim()) ?? [];
    for (const inv of targets) {
      if (cn.currency !== inv.currency) continue;
      const before = outstanding.get(inv.key) ?? 0n;
      const applied = cn.total.minor < before ? cn.total.minor : before;
      outstanding.set(inv.key, before - applied);
      creditApplied.set(inv.key, (creditApplied.get(inv.key) ?? 0n) + applied);
    }
  }
 
  // Allocations: for each payment, find matching invoices by reference and reduce outstanding.
  const allocations = [];
  const paymentKeysSeen = new Map(); // normalised fingerprint -> first payment key
 
  for (const pay of payments) {
    // Duplicate payment detection: same amount, same currency, same set of references, within the dataset.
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
 
    // Match invoices.
    const matched = new Set();
    for (const ref of [pay.id, ...(pay.references ?? [])]) {
      const targets = invoiceByRef.get(ref.toLowerCase().trim()) ?? [];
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
        objects: [{ type: 'payment', id: pay.id }], events: [],
        evidence: [pay.provenance],
        calculation: 'Payment ' + pay.id + ' references ' + (pay.references.join(', ') || 'none') + '; no invoice in this dataset carries those references.',
        assumptions: [],
        limits: ['The invoice may exist in a different dataset or time window.'],
        tenantId: null, datasetId: canonical.runId
      }));
      allocations.push({ paymentKey: pay.key, invoiceKey: null, allocatedMinor: pay.total.minor.toString(), currency: pay.currency, status: 'UNMATCHED' });
      continue;
    }
 
    // Distribute payment across matched invoices by outstanding balance (largest-remainder).
    const matchedList = [...matched];
    const weights = matchedList.map((inv) => outstanding.get(inv.key) ?? 0n).map((n) => (n < 0n ? 0n : n));
    const totalWeight = weights.reduce((a, b) => a + b, 0n);
    let remainingPayment = pay.total.minor;
 
    if (totalWeight === 0n) {
      // All matched invoices already settled — overpayment against this group.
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
 
    // Allocate by weight.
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
        objects: [{ type: 'payment', id: pay.id }, ...matchedList.map((inv) => ({ type: inv.type, id: inv.id }))],
        events: [],
        evidence: [pay.provenance],
        calculation: 'Payment ' + pay.id + ' total ' + serializeMoney(pay.total).decimal + ' - allocated ' + (pay.total.minor - remainingPayment).toString() + ' minor units = ' + remainingPayment.toString() + ' minor units unallocated.',
        assumptions: [],
        limits: ['Additional invoices outside this dataset may absorb the remainder.'],
        tenantId: null, datasetId: canonical.runId
      }));
    }
  }
 
  // Unmatched invoices with positive outstanding balance.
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
      objects: [{ type: inv.type, id: inv.id }], events: [],
      evidence: [inv.provenance],
      calculation: 'Invoice ' + inv.id + ' total ' + serializeMoney(inv.total).decimal + ' - credits applied ' + (creditApplied.get(inv.key) ?? 0n).toString() + ' - payments matched 0 = outstanding ' + bal.toString() + ' minor units.',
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
    invoiceCount: invoices.length, paymentCount: payments.length, creditNoteCount: creditNotes.length,
    allocations, findings,
    summary: {
      matched, partial, unmatched: allocations.filter((a) => a.status === 'UNMATCHED').length,
      totalInvoiced: totalInvoiced ? serializeMoney(totalInvoiced) : null,
      totalPaid: totalPaid ? serializeMoney(totalPaid) : null,
      findingsBySeverity: { high: findings.filter((f) => f.severity === 'high').length, medium: findings.filter((f) => f.severity === 'medium').length }
    },
    issues,
    statement: 'Allocations in this dataset are advisory. A matched allocation here does not confirm that the payment was received; it shows the references align.'
  });
}
