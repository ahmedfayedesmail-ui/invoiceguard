// Reconciliation: does the money in this dataset add up, and where exactly does it not.
//
// Every figure is integer minor units of one currency through src/contracts/currency.js. The checks are conservation
// statements, not opinions: lines add to the invoice's net, net and tax add to the gross, allocations add to what was
// paid, settlement lines add to what was settled, settlements add to the payout, and the payout appears in the bank as
// the same figure. Each one either holds, or produces a finding that names the object and the exact difference. Nothing
// here decides that a difference is an error in the world: it decides that the arithmetic does not close, which is a fact.
import { exponentOrNull } from '../../contracts/currency.js';

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sum = (list) => list.reduce((n, x) => n + x, 0);
const minorOf = (v) => (Number.isSafeInteger(v) ? v : null);

export const CHECK_CODES = Object.freeze([
  'CURRENCY_UNKNOWN',
  'CURRENCY_MIXED',
  'AMOUNT_NOT_AN_INTEGER',
  'INVOICE_LINES_NOT_NET',
  'INVOICE_NET_TAX_NOT_GROSS',
  'ALLOCATION_EXCEEDS_INVOICE',
  'ALLOCATION_EXCEEDS_PAYMENT',
  'SETTLEMENT_LINES_NOT_TOTAL',
  'SETTLEMENT_INVOICES_PLUS_CHARGES_NOT_TOTAL',
  'SETTLEMENT_RELATION_NOT_CHECKABLE',
  'PAYOUT_NOT_SETTLEMENTS',
  'PAYOUT_WITHOUT_BANK_TRANSACTION',
  'BANK_TRANSACTION_NOT_PAYOUT',
  'ALLOCATION_TARGET_UNKNOWN',
  'SETTLEMENT_INVOICE_UNKNOWN',
  'PAYOUT_SETTLEMENT_UNKNOWN',
  'PAYOUT_WITHOUT_BACKING',
  'SETTLEMENT_NAMED_BY_TWO_PAYOUTS'
]);

function finding(code, message, subject, differenceMinor) {
  const f = { code: code, message: message, subject: subject };
  if (differenceMinor !== undefined) f.differenceMinor = differenceMinor;
  return f;
}

/**
 * reconcile(dataset) -> { ok, findings, invoices, payments, settlements, payouts, bankTransactions, totals }
 *
 * dataset: {
 *   currency,
 *   invoices:  [{ id, grossMinor, netMinor, vatMinor, lines?: [{ id, amountMinor }] }],
 *   payments:  [{ id, amountMinor, allocations: [{ invoiceId, amountMinor }] }],
 *   settlements:[{ id, totalMinor?, lines: [{ id, amountMinor }] }],
 *   payouts:   [{ id, amountMinor, settlementIds: [id], bankTransactionId? }],
 *   bankTransactions: [{ id, amountMinor, reference? }]
 * }
 */
export function reconcile(dataset) {
  const findings = [];
  const currency = typeof dataset.currency === 'string' ? dataset.currency.toUpperCase() : '';
  if (exponentOrNull(currency) === null) {
    return { ok: false, findings: [finding('CURRENCY_UNKNOWN', 'The dataset names a currency the ISO table does not know; nothing is reconciled without a currency.', { currency: String(dataset.currency) })], totals: null };
  }
  const pick = (key) => (Array.isArray(dataset[key]) ? dataset[key] : []);

  /* Every amount has to be an integer number of minor units. A dataset that hands over a decimal has already lost the
     exact figure, and reconciling it would produce a confident answer about the wrong number. */
  const checkAmounts = (rows, label, fields) => {
    for (const row of rows) {
      for (const f of fields) {
        if (row[f] === undefined) continue;
        if (minorOf(row[f]) === null) findings.push(finding('AMOUNT_NOT_AN_INTEGER', label + ' ' + String(row.id) + ' has ' + f + ' that is not an integer number of minor units.', { id: String(row.id), field: f, value: String(row[f]) }));
      }
      if (row.currency !== undefined && String(row.currency).toUpperCase() !== currency) {
        findings.push(finding('CURRENCY_MIXED', label + ' ' + String(row.id) + ' is in ' + String(row.currency).toUpperCase() + ' and the dataset is in ' + currency + '.', { id: String(row.id), rowCurrency: String(row.currency).toUpperCase(), datasetCurrency: currency }));
      }
    }
  };
  const invoicesIn = pick('invoices');
  const paymentsIn = pick('payments');
  const settlementsIn = pick('settlements');
  const payoutsIn = pick('payouts');
  const bankIn = pick('bankTransactions');
  checkAmounts(invoicesIn, 'invoice', ['grossMinor', 'netMinor', 'vatMinor']);
  checkAmounts(paymentsIn, 'payment', ['amountMinor']);
  checkAmounts(settlementsIn, 'settlement', ['totalMinor']);
  checkAmounts(payoutsIn, 'payout', ['amountMinor']);
  checkAmounts(bankIn, 'bank transaction', ['amountMinor']);

  // invoices: lines add to net, and net plus tax adds to gross
  const invoices = [];
  for (const inv of invoicesIn) {
    const gross = inv.grossMinor;
    const net = inv.netMinor;
    const vat = inv.vatMinor;
    if (Array.isArray(inv.lines) && net !== undefined) {
      checkAmounts(inv.lines.map((l) => Object.assign({ id: l.id }, l)), 'invoice line', ['amountMinor']);
      const lines = sum(inv.lines.map((l) => l.amountMinor));
      if (lines !== net) findings.push(finding('INVOICE_LINES_NOT_NET', 'The lines of invoice ' + inv.id + ' do not add up to its net.', { invoiceId: inv.id }, lines - net));
    }
    if (gross !== undefined && net !== undefined && vat !== undefined && net + vat !== gross) {
      findings.push(finding('INVOICE_NET_TAX_NOT_GROSS', 'Net plus tax does not add up to the gross of invoice ' + inv.id + '.', { invoiceId: inv.id }, net + vat - gross));
    }
    invoices.push({ id: String(inv.id), grossMinor: gross === undefined ? null : gross, allocatedMinor: 0, openMinor: gross === undefined ? null : gross, status: 'unpaid' });
  }
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));

  // payments: allocations add to at most what was paid, and land on an invoice that exists
  const payments = [];
  let paidTotal = 0;
  let allocatedTotal = 0;
  for (const p of paymentsIn) {
    const amount = p.amountMinor;
    const allocations = Array.isArray(p.allocations) ? p.allocations : [];
    const allocated = sum(allocations.map((a) => a.amountMinor));
    if (amount !== undefined && allocated > amount) {
      findings.push(finding('ALLOCATION_EXCEEDS_PAYMENT', 'Payment ' + p.id + ' allocates more than it paid.', { paymentId: String(p.id) }, allocated - amount));
    }
    for (const a of allocations) {
      const inv = invoiceById.get(String(a.invoiceId));
      if (!inv) {
        findings.push(finding('ALLOCATION_TARGET_UNKNOWN', 'Payment ' + p.id + ' allocates to invoice ' + a.invoiceId + ', which is not in the dataset.', { paymentId: String(p.id), invoiceId: String(a.invoiceId) }));
        continue;
      }
      inv.allocatedMinor += a.amountMinor;
      allocatedTotal += a.amountMinor;
      if (inv.grossMinor !== null && inv.allocatedMinor > inv.grossMinor) {
        findings.push(finding('ALLOCATION_EXCEEDS_INVOICE', 'Invoice ' + inv.id + ' is allocated more than it is for.', { invoiceId: inv.id }, inv.allocatedMinor - inv.grossMinor));
      }
    }
    if (amount !== undefined) paidTotal += amount;
    payments.push({ id: String(p.id), amountMinor: amount === undefined ? null : amount, allocatedMinor: allocated, unappliedMinor: amount === undefined ? null : amount - allocated });
  }
  for (const inv of invoices) {
    if (inv.grossMinor === null) continue;
    inv.openMinor = inv.grossMinor - inv.allocatedMinor;
    inv.status = inv.openMinor === 0 ? 'paid' : inv.allocatedMinor === 0 ? 'unpaid' : 'partial';
  }

  // settlements: their own lines add to the total the file states
  const settlementTotals = new Map();
  const settlements = [];
  for (const s of settlementsIn) {
    const lines = Array.isArray(s.lines) ? s.lines : [];
    checkAmounts(lines.map((l) => Object.assign({ id: l.id }, l)), 'settlement line', ['amountMinor']);
    const lineSum = sum(lines.map((l) => l.amountMinor));
    if (s.totalMinor !== undefined && lineSum !== s.totalMinor) {
      findings.push(finding('SETTLEMENT_LINES_NOT_TOTAL', 'The lines of settlement ' + s.id + ' do not add up to its total.', { settlementId: String(s.id) }, lineSum - s.totalMinor));
    }
    const total = s.totalMinor === undefined ? lineSum : s.totalMinor;
    settlementTotals.set(String(s.id), total);
    /* A settlement that says which invoices it covers can be checked against them: what the invoices are for, plus the
       charges the settlement took, has to be what it paid. Lines the source could not attribute to either side make that
       statement unanswerable, which is said plainly rather than reported as a pass. */
    let relation = 'not stated';
    if (Array.isArray(s.invoiceIds) && s.invoiceIds.length) {
      const ids = s.invoiceIds.map(String);
      let invoiced = 0;
      let missing = 0;
      for (const id of ids) {
        const inv = invoiceById.get(id);
        if (!inv || inv.grossMinor === null) { missing++; continue; }
        invoiced += inv.grossMinor;
      }
      const charges = minorOf(s.chargesMinor) === null ? 0 : s.chargesMinor;
      const unattributed = minorOf(s.unattributedMinor) === null ? 0 : s.unattributedMinor;
      const unattributedLines = Number.isSafeInteger(s.unattributedLines) ? s.unattributedLines : 0;
      if (missing) {
        findings.push(finding('SETTLEMENT_INVOICE_UNKNOWN', 'Settlement ' + s.id + ' names ' + missing + ' invoice(s) that are not in the dataset.', { settlementId: String(s.id), missing: missing }));
        relation = 'names absent invoices';
      } else if (unattributedLines) {
        findings.push(finding('SETTLEMENT_RELATION_NOT_CHECKABLE', 'Settlement ' + s.id + ' has ' + unattributedLines + ' line(s) that belong to no invoice and no charge, so its total cannot be checked against the invoices it covers.', { settlementId: String(s.id), unattributedLines: unattributedLines }, total - (invoiced + charges + unattributed)));
        relation = 'not checkable: unattributed lines';
      } else if (invoiced + charges !== total) {
        findings.push(finding('SETTLEMENT_INVOICES_PLUS_CHARGES_NOT_TOTAL', 'The invoices settlement ' + s.id + ' covers, plus the charges it took, do not add up to what it paid.', { settlementId: String(s.id) }, invoiced + charges - total));
        relation = 'does not close';
      } else {
        relation = 'closes: ' + ids.length + ' invoices + charges';
      }
      settlements.push({ id: String(s.id), linesMinor: lineSum, totalMinor: total, invoices: ids.length, invoicedMinor: invoiced, chargesMinor: charges, relation: relation });
    } else {
      settlements.push({ id: String(s.id), linesMinor: lineSum, totalMinor: total, relation: relation });
    }
  }

  // payouts: the settlements it names add to what it paid, and the bank has it
  const bankById = new Map(bankIn.map((b) => [String(b.id), b]));
  const payouts = [];
  for (const p of payoutsIn) {
    const named = Array.isArray(p.settlementIds) ? p.settlementIds.map(String) : [];
    let namedTotal = 0;
    let unknown = false;
    for (const id of named) {
      if (!settlementTotals.has(id)) {
        unknown = true;
        findings.push(finding('PAYOUT_SETTLEMENT_UNKNOWN', 'Payout ' + p.id + ' names settlement ' + id + ', which is not in the dataset.', { payoutId: String(p.id), settlementId: id }));
        continue;
      }
      namedTotal += settlementTotals.get(id);
    }
    if (p.amountMinor !== undefined && !unknown && named.length && namedTotal !== p.amountMinor) {
      findings.push(finding('PAYOUT_NOT_SETTLEMENTS', 'The settlements named by payout ' + p.id + ' do not add up to what it paid.', { payoutId: String(p.id) }, namedTotal - p.amountMinor));
    }
    /* Money leaving with nothing behind it: a payout that names no settlement and no bank transaction has no evidence in
       this dataset that it corresponds to anything. That is the case this engine exists to catch, so it is a finding and
       not a quiet default. */
    if (!named.length && p.amountMinor !== undefined && p.bankTransactionId === undefined) {
      findings.push(finding('PAYOUT_WITHOUT_BACKING', 'Payout ' + p.id + ' names no settlement and no bank transaction, so nothing in the dataset says what it paid.', { payoutId: String(p.id) }, p.amountMinor));
    }
    let bankStatus = 'no bank transaction named';
    if (p.bankTransactionId !== undefined) {
      const b = bankById.get(String(p.bankTransactionId));
      if (!b) {
        findings.push(finding('PAYOUT_WITHOUT_BANK_TRANSACTION', 'Payout ' + p.id + ' names bank transaction ' + p.bankTransactionId + ', which is not in the dataset.', { payoutId: String(p.id), bankTransactionId: String(p.bankTransactionId) }));
        bankStatus = 'named but absent';
      } else if (b.amountMinor !== undefined && p.amountMinor !== undefined && b.amountMinor !== p.amountMinor) {
        findings.push(finding('BANK_TRANSACTION_NOT_PAYOUT', 'The bank transaction for payout ' + p.id + ' carries a different amount.', { payoutId: String(p.id), bankTransactionId: String(b.id) }, b.amountMinor - p.amountMinor));
        bankStatus = 'amount differs';
      } else {
        bankStatus = 'agrees';
      }
    }
    payouts.push({ id: String(p.id), amountMinor: p.amountMinor === undefined ? null : p.amountMinor, settlementsMinor: namedTotal, bankTransaction: bankStatus });
  }

  const invoicedTotal = sum(invoices.map((i) => (i.grossMinor === null ? 0 : i.grossMinor)));
  const openTotal = sum(invoices.map((i) => (i.openMinor === null ? 0 : i.openMinor)));
  const settledTotal = sum(settlements.map((s) => s.totalMinor));
  const payoutTotal = sum(payouts.map((p) => (p.amountMinor === null ? 0 : p.amountMinor)));
  /* Statements that can each come out false. A sum compared against its own parts (invoiced against allocated plus open,
     where open was computed as invoiced minus allocated) can never fail, and a check that cannot fail is a reassurance
     rather than a check, so those are gone and these are here instead. */
  const namedByPayouts = new Map();
  for (const p of payoutsIn) {
    for (const id of Array.isArray(p.settlementIds) ? p.settlementIds.map(String) : []) namedByPayouts.set(id, (namedByPayouts.get(id) || 0) + 1);
  }
  for (const [id, times] of [...namedByPayouts].sort((a, b) => cmpStr(a[0], b[0]))) {
    if (times > 1) findings.push(finding('SETTLEMENT_NAMED_BY_TWO_PAYOUTS', 'Settlement ' + id + ' is named by ' + times + ' payouts, so it would be paid out more than once.', { settlementId: id, payouts: times }));
  }
  const checks = {
    allocationsWithinInvoices: invoices.every((i) => i.grossMinor === null || i.allocatedMinor <= i.grossMinor),
    allocationsWithinPayments: payments.every((p) => p.amountMinor === null || p.allocatedMinor <= p.amountMinor),
    payoutsWithinSettlements: payoutTotal <= settledTotal,
    noSettlementPaidTwice: [...namedByPayouts.values()].every((n) => n <= 1)
  };
  const totals = {
    currency: currency,
    invoicedMinor: invoicedTotal,
    allocatedMinor: allocatedTotal,
    openMinor: openTotal,
    paidMinor: paidTotal,
    unappliedMinor: paidTotal - allocatedTotal,
    settledMinor: settledTotal,
    paidOutMinor: payoutTotal,
    unsettledMinor: settledTotal - payoutTotal,
    checks: checks
  };
  findings.sort((a, b) => cmpStr(a.code, b.code) || cmpStr(JSON.stringify(a.subject), JSON.stringify(b.subject)));
  return {
    ok: findings.length === 0,
    findings: findings,
    invoices: invoices.sort((a, b) => cmpStr(a.id, b.id)),
    payments: payments.sort((a, b) => cmpStr(a.id, b.id)),
    settlements: settlements.sort((a, b) => cmpStr(a.id, b.id)),
    payouts: payouts.sort((a, b) => cmpStr(a.id, b.id)),
    totals: totals
  };
}
