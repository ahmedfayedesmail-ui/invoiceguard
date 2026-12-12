// Partial payment allocation: one invoice settled by several payments, in any order, possibly short,
// possibly over. Every amount is an integer number of minor units; nothing here converts currency and
// nothing rounds silently.
//
// The conventions this file had to choose, because the records do not settle them (README.md lists
// them for the owner to confirm):
//   - A payment settles an invoice only in its own currency. No exchange rate is invented.
//   - Payments are handled oldest first (received date, then id), so the result does not depend on the
//     order they arrive in the file.
//   - A payment that names invoices is applied to those. With amounts, the amounts are taken as
//     recorded; without, the payment is split across them in proportion to what is still owed, and the
//     split is exact (largest remainder, ties to the earlier invoice).
//   - A payment that names nothing is applied to the oldest invoice that existed when it arrived and
//     still has money owed, then the next, until it runs out.
//   - Overpayment: the extra is never dropped. It is reported as money not applied to any invoice, with
//     what to do about it. A payment that names an invoice AND an amount larger than that invoice keeps
//     the extra on the invoice as a credit, because the record itself says it was applied there.
//   - Underpayment: the invoice keeps the amount still owed, as a finding of its own.
//   - A payment that arrives before any invoice exists is left unapplied and reported: a prepayment is
//     real money, but it is not a settled invoice.

import { normaliseCurrency, formatMinor, allocateMinor, MoneyError } from './money.js';
import { createFinding, integrityIssue } from './findings.js';

export const RULES = {
  order: { id: 'FIN-ALLOC-01', version: '1', source: 'sfa/process/finance/README.md' },
  split: { id: 'FIN-ALLOC-02', version: '1', source: 'sfa/process/finance/README.md' },
  over: { id: 'FIN-ALLOC-03', version: '1', source: 'sfa/process/finance/README.md' },
  under: { id: 'FIN-ALLOC-04', version: '1', source: 'sfa/process/finance/README.md' },
  currency: { id: 'FIN-ALLOC-05', version: '1', source: 'sfa/process/finance/README.md' },
  target: { id: 'FIN-ALLOC-06', version: '1', source: 'sfa/process/finance/README.md' },
};

const MAX_DAY = '9999-12-31';

function invoiceRecord(raw, index) {
  const id = String(raw?.id ?? '').trim();
  if (!id) throw new MoneyError('INVOICE_NO_ID', 'An invoice in row ' + (index + 1) + ' has no id, so a payment cannot point at it.');
  const currency = normaliseCurrency(raw?.currency);
  if (!Number.isSafeInteger(raw?.totalMinor) || raw.totalMinor < 0) throw new MoneyError('INVOICE_AMOUNT_UNREADABLE', 'Invoice ' + id + ' does not carry a whole number of minor units as its total.');
  return {
    id, currency, totalMinor: raw.totalMinor,
    issuedOn: typeof raw.issuedOn === 'string' ? raw.issuedOn : null,
    dueOn: typeof raw.dueOn === 'string' ? raw.dueOn : null,
    orderId: raw.orderId ? String(raw.orderId) : null,
    row: index + 1,
  };
}

function paymentRecord(raw, index) {
  const id = String(raw?.id ?? '').trim();
  if (!id) throw new MoneyError('PAYMENT_NO_ID', 'A payment in row ' + (index + 1) + ' has no id, so it cannot be followed.');
  const currency = normaliseCurrency(raw?.currency);
  if (!Number.isSafeInteger(raw?.amountMinor)) throw new MoneyError('PAYMENT_AMOUNT_UNREADABLE', 'Payment ' + id + ' does not carry a whole number of minor units.');
  if (raw.amountMinor < 0) throw new MoneyError('PAYMENT_NEGATIVE', 'Payment ' + id + ' is negative. A refund is not a payment and must be recorded as a refund.');
  const targets = Array.isArray(raw?.targets)
    ? raw.targets.map((t) => (typeof t === 'string' ? { invoiceId: t } : { invoiceId: String(t?.invoiceId ?? ''), amountMinor: t?.amountMinor ?? null }))
    : [];
  for (const t of targets) if (!t.invoiceId) throw new MoneyError('PAYMENT_TARGET_NO_ID', 'Payment ' + id + ' names a target with no invoice id.');
  for (const t of targets) if (t.amountMinor != null && (!Number.isSafeInteger(t.amountMinor) || t.amountMinor < 0)) throw new MoneyError('PAYMENT_TARGET_AMOUNT_UNREADABLE', 'Payment ' + id + ' names an amount for ' + t.invoiceId + ' that is not a whole number of minor units.');
  return {
    id, currency, amountMinor: raw.amountMinor,
    receivedOn: typeof raw.receivedOn === 'string' ? raw.receivedOn : null,
    reference: raw.reference != null && String(raw.reference).trim() !== '' ? String(raw.reference).trim() : null,
    targets,
    row: index + 1,
  };
}

const byDateThenId = (a, b) => {
  const ad = a.receivedOn ?? MAX_DAY, bd = b.receivedOn ?? MAX_DAY;
  if (ad !== bd) return ad < bd ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

const invoiceRow = (inv) => ({ file: 'invoices', line: inv.row, excerpt: [inv.id, inv.dueOn ? 'due ' + inv.dueOn : 'no due date', formatMinor(inv.totalMinor, inv.currency) + ' ' + inv.currency].join(' | ') });
const paymentRow = (p) => ({ file: 'payments', line: p.row, excerpt: [p.id, p.receivedOn ?? 'no date', formatMinor(p.amountMinor, p.currency) + ' ' + p.currency, p.reference ? 'ref ' + p.reference : 'no reference'].join(' | ') });
const invoiceObjects = (inv) => (inv.orderId ? [{ type: 'order', id: inv.orderId }] : []);
// The invoice itself is not one of the contract's object types, so it travels as an event: the finding
// still names the record it is about, and the contract does not have to be stretched to carry it.
const invoiceEvents = (inv, st) => [
  { eventId: inv.id, type: 'invoice', time: inv.issuedOn ?? '', objectIds: [] },
  ...st.allocations.map((a) => ({ eventId: a.paymentId, type: 'payment', time: a.receivedOn ?? '', objectIds: [inv.id], amountMinor: a.amountMinor })),
];

/**
 * allocatePayments({ invoices, payments, options }) -> { invoices, payments, totals, findings, problems }
 * Pure: same input, same output. No I/O, no clock.
 */
export function allocatePayments({ invoices = [], payments = [], options = {} } = {}) {
  const findings = [];
  const problems = [];
  // A copy of a payment that another check has already shown to be a duplicate is kept in the list and
  // left out of the paid totals, so a total never counts the same money twice. It is not dropped
  // silently: its result row says why.
  const excluded = new Map([...(options.excludePaymentIds ?? [])].map((x) => (typeof x === 'string' ? [x, 'DUPLICATE_COPY'] : [String(x.id), String(x.reason ?? 'DUPLICATE_COPY')])));
  const invs = [];
  invoices.forEach((raw, i) => {
    try { invs.push(invoiceRecord(raw, i)); }
    catch (e) {
      problems.push(integrityIssue({ code: e.code ?? 'INVOICE_UNREADABLE', severity: 'warning', message: 'One invoice in row ' + (i + 1) + ' of the invoice list could not be read, so it is left out of the totals: ' + e.message, ids: [], handling: 'flagged_and_excluded' }));
    }
  });
  const pays = [];
  const paymentResults = [];
  payments.forEach((raw, i) => {
    try {
      const rec = paymentRecord(raw, i);
      if (excluded.has(rec.id)) {
        paymentResults.push({ id: rec.id, currency: rec.currency, amountMinor: rec.amountMinor, appliedMinor: 0, unappliedMinor: 0, allocations: [], skipped: excluded.get(rec.id), row: rec.row });
        return;
      }
      pays.push(rec);
    }
    catch (e) {
      problems.push(integrityIssue({ code: e.code ?? 'PAYMENT_UNREADABLE', severity: 'warning', message: 'One payment in row ' + (i + 1) + ' of the payment list could not be read, so it is left out of the totals: ' + e.message, ids: [], handling: 'flagged_and_excluded' }));
      paymentResults.push({ id: String(raw?.id ?? 'row-' + (i + 1)), currency: null, amountMinor: 0, appliedMinor: 0, unappliedMinor: 0, allocations: [], skipped: e.code ?? 'PAYMENT_UNREADABLE', row: i + 1 });
    }
  });

  const state = new Map(invs.map((inv) => [inv.id, { paid: 0, allocations: [] }]));
  const invoiceById = new Map(invs.map((inv) => [inv.id, inv]));
  const openOf = (inv) => inv.totalMinor - (state.get(inv.id)?.paid ?? 0);

  const apply = (inv, payment, amountMinor) => {
    if (amountMinor === 0) return;
    const st = state.get(inv.id);
    st.paid += amountMinor;
    st.allocations.push({ paymentId: payment.id, amountMinor, receivedOn: payment.receivedOn });
    payment.allocationList.push({ invoiceId: inv.id, amountMinor });
    payment.applied += amountMinor;
    payment.left -= amountMinor;
  };

  for (const p of pays.sort(byDateThenId)) {
    const work = { ...p, applied: 0, left: p.amountMinor, allocationList: [] };
    const sameCurrency = invs.filter((inv) => inv.currency === p.currency);
    let targets = p.targets;
    if (targets.length === 0 && p.reference && invoiceById.has(p.reference)) targets = [{ invoiceId: p.reference, amountMinor: null }];

    let eligible = sameCurrency;
    if (targets.length) {
      // Explicit amounts first, in the order the payment lists them, until the payment runs out.
      const withAmounts = targets.filter((t) => t.amountMinor != null);
      const without = targets.filter((t) => t.amountMinor == null);
      for (const t of withAmounts) {
        const inv = invoiceById.get(t.invoiceId);
        if (!inv) { findings.push(targetMissing(work, t.invoiceId)); continue; }
        if (inv.currency !== p.currency) { findings.push(currencyMismatch(work, inv)); continue; }
        const wanted = Math.min(t.amountMinor, work.left);
        apply(inv, work, wanted);
        if (t.amountMinor > wanted) {
          findings.push(createFinding({
            rule: RULES.split, kind: 'payment_split_exceeds_payment',
            title: 'The payment is smaller than the amounts it was split into.',
            action: 'Check the payment against your bank statement, then correct the split so it adds up to the money received.',
            status: 'needs_review', currency: p.currency, amountMinor: t.amountMinor - wanted, direction: 'unknown', basis: 'observed',
            objects: invoiceObjects(inv), events: [{ eventId: p.id, type: 'payment', time: p.receivedOn ?? '', objectIds: [inv.id], amountMinor: p.amountMinor }],
            rows: [paymentRow(p), invoiceRow(inv)],
            calculation: 'split for ' + inv.id + ' ' + formatMinor(t.amountMinor, p.currency) + ' - money left in the payment ' + formatMinor(wanted, p.currency) + ' = ' + formatMinor(t.amountMinor - wanted, p.currency) + ' not applied',
            confidence: 'high', limits: ['This does not prove which record is wrong, only that the two do not agree.'],
          }));
        }
      }
      if (without.length && work.left > 0) {
        const open = without.map((t) => invoiceById.get(t.invoiceId)).filter(Boolean).filter((inv) => inv.currency === p.currency);
        for (const t of without) { const inv = invoiceById.get(t.invoiceId); if (!inv) findings.push(targetMissing(work, t.invoiceId)); else if (inv.currency !== p.currency) findings.push(currencyMismatch(work, inv)); }
        const weights = open.map((inv) => Math.max(0, openOf(inv)));
        const pool = Math.min(work.left, weights.reduce((a, b) => a + b, 0));
        if (pool > 0) {
          const parts = allocateMinor(pool, weights);
          open.forEach((inv, i) => apply(inv, work, parts[i]));
        }
      }
    } else {
      const candidates = sameCurrency
        .filter((inv) => openOf(inv) > 0)
        .filter((inv) => !(p.receivedOn && inv.issuedOn && inv.issuedOn > p.receivedOn))
        .sort((a, b) => {
          const ad = a.dueOn ?? MAX_DAY, bd = b.dueOn ?? MAX_DAY;
          if (ad !== bd) return ad < bd ? -1 : 1;
          const ai = a.issuedOn ?? MAX_DAY, bi = b.issuedOn ?? MAX_DAY;
          if (ai !== bi) return ai < bi ? -1 : 1;
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });
      eligible = candidates;
      for (const inv of candidates) {
        if (work.left <= 0) break;
        apply(inv, work, Math.min(work.left, openOf(inv)));
      }
    }

    if (work.left > 0) findings.push(unapplied(work, eligible));
    paymentResults.push({ id: p.id, currency: p.currency, amountMinor: p.amountMinor, appliedMinor: work.applied, unappliedMinor: work.left, allocations: work.allocationList, row: p.row });
  }

  const invoiceResults = invs.map((inv) => {
    const st = state.get(inv.id);
    const paid = st.paid;
    const status = paid === inv.totalMinor ? 'paid' : paid === 0 ? 'unpaid' : paid < inv.totalMinor ? 'partial' : 'overpaid';
    const credit = Math.max(0, paid - inv.totalMinor);
    if (status === 'overpaid') {
      findings.push(createFinding({
        rule: RULES.over, kind: 'invoice_overpaid',
        title: 'An invoice was paid more than it was for.',
        action: 'Keep the extra as a credit on the next invoice, or return it to the buyer and record that here.',
        status: 'needs_review', currency: inv.currency, amountMinor: credit, direction: 'owed_by_seller', basis: 'observed',
        objects: invoiceObjects(inv), events: invoiceEvents(inv, st),
        rows: [invoiceRow(inv)],
        calculation: 'payments ' + formatMinor(paid, inv.currency) + ' - invoice ' + formatMinor(inv.totalMinor, inv.currency) + ' = ' + formatMinor(credit, inv.currency) + ' over',
        confidence: 'high', limits: ['This does not prove the buyer meant to pay more; it only shows the money received.'],
      }));
    }
    if (status === 'partial' || status === 'unpaid') {
      findings.push(createFinding({
        rule: RULES.under, kind: status === 'unpaid' ? 'invoice_unpaid' : 'invoice_underpaid',
        title: status === 'unpaid' ? 'An invoice has not been paid at all.' : 'An invoice has been paid in part.',
        action: 'Check whether another payment is on its way, then ask the buyer for what is still open.',
        status: 'needs_review', currency: inv.currency, amountMinor: inv.totalMinor - paid, direction: 'owed_to_seller', basis: 'observed',
        objects: invoiceObjects(inv), events: invoiceEvents(inv, st),
        rows: [invoiceRow(inv)],
        calculation: 'invoice ' + formatMinor(inv.totalMinor, inv.currency) + ' - payments ' + formatMinor(paid, inv.currency) + ' = ' + formatMinor(inv.totalMinor - paid, inv.currency) + ' still open',
        confidence: 'high', limits: ['This counts the payments in this dataset only; a payment recorded somewhere else is not seen.'],
      }));
    }
    return {
      id: inv.id, currency: inv.currency, totalMinor: inv.totalMinor, paidMinor: paid,
      outstandingMinor: Math.max(0, inv.totalMinor - paid), creditMinor: credit, status,
      allocations: st.allocations, row: inv.row,
    };
  });

  const totals = {};
  const bucket = (c) => (totals[c] ??= { invoicedMinor: 0, paidMinor: 0, outstandingMinor: 0, unappliedMinor: 0, creditMinor: 0, paymentsMinor: 0 });
  for (const inv of invoiceResults) {
    const t = bucket(inv.currency);
    t.invoicedMinor += inv.totalMinor;
    t.paidMinor += inv.paidMinor;
    t.outstandingMinor += inv.outstandingMinor;
    t.creditMinor += inv.creditMinor;
  }
  for (const p of paymentResults) {
    if (!p.currency || p.skipped) continue; // a copy left out of the totals is not money received twice
    const t = bucket(p.currency);
    t.paymentsMinor += p.amountMinor;
    t.unappliedMinor += p.unappliedMinor;
  }

  return { invoices: invoiceResults, payments: paymentResults, totals, findings, problems };
}

function targetMissing(payment, invoiceId) {
  return createFinding({
    rule: RULES.target, kind: 'payment_target_missing',
    title: 'A payment points at an invoice that is not in the data.',
    action: 'Add the missing invoice or correct the reference on the payment, then run the check again.',
    status: 'needs_review', currency: payment.currency, amountMinor: payment.amountMinor, direction: 'unknown', basis: 'observed',
    objects: [], events: [{ eventId: payment.id, type: 'payment', time: payment.receivedOn ?? '', objectIds: [invoiceId], amountMinor: payment.amountMinor }],
    rows: [paymentRow(payment)],
    calculation: 'payment ' + payment.id + ' names invoice ' + invoiceId + ', which is not in the invoice list',
    confidence: 'high', limits: ['The money is real; only the link is missing, so the amount is not counted against any invoice.'],
  });
}

function currencyMismatch(payment, invoice) {
  return createFinding({
    rule: RULES.currency, kind: 'payment_currency_mismatch',
    title: 'A payment and the invoice it points at are in different currencies.',
    action: 'Record the payment in the currency it was made in, or add the exchange rate you were charged, then check again.',
    status: 'needs_review', currency: payment.currency, amountMinor: payment.amountMinor, direction: 'unknown', basis: 'observed',
    objects: invoiceObjects(invoice), events: [{ eventId: payment.id, type: 'payment', time: payment.receivedOn ?? '', objectIds: [invoice.id], amountMinor: payment.amountMinor }],
    rows: [paymentRow(payment), invoiceRow(invoice)],
    calculation: 'payment in ' + payment.currency + ' against invoice in ' + invoice.currency + ': no rate is applied here',
    confidence: 'high', limits: ['No exchange rate is applied, so this money is not counted against the invoice.'],
  });
}

function unapplied(payment, eligible) {
  const prepayment = eligible.length === 0;
  return createFinding({
    rule: RULES.over, kind: prepayment ? 'payment_before_any_invoice' : 'payment_not_fully_applied',
    title: prepayment ? 'A payment arrived before any invoice it could settle.' : 'A payment is larger than the invoices it could settle.',
    action: prepayment ? 'Hold the money as a credit for the buyer and apply it when the next invoice is issued.' : 'Keep the extra as a credit for the next invoice, or return it to the buyer and record that here.',
    status: 'needs_review', currency: payment.currency, amountMinor: payment.left, direction: 'owed_by_seller', basis: 'observed',
    objects: [], events: [{ eventId: payment.id, type: 'payment', time: payment.receivedOn ?? '', objectIds: [], amountMinor: payment.amountMinor }],
    rows: [paymentRow(payment)],
    calculation: 'payment ' + formatMinor(payment.amountMinor, payment.currency) + ' - applied ' + formatMinor(payment.applied, payment.currency) + ' = ' + formatMinor(payment.left, payment.currency) + ' left over',
    confidence: 'high', limits: ['This does not prove the money is a mistake; it shows money received that no invoice in this data accounts for.'],
  });
}
