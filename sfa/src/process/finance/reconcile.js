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
  'PAYMENT_WITHOUT_ALLOCATION',
  'ALLOCATION_SPLIT_NOT_STATED',
  'BANK_TRANSACTION_AMBIGUOUS_REFERENCE',
  'DUPLICATE_OBJECT_ID_COLLAPSED',
  'DUPLICATE_OBJECT_ID_CONFLICT',
  'CONFLICTING_INVOICE_FOR_ORDER',
  'CONFLICTING_PAYMENT_FOR_BANK_TRANSACTION',
  'CREDIT_NOTE_EXCEEDS_INVOICE',
  'CREDIT_NOTE_UNKNOWN_INVOICE',
  'REFUND_EXCEEDS_CREDIT_NOTE',
  'REFUND_UNKNOWN_CREDIT_NOTE',
  'EVIDENCE_MISSING',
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

  /* Identity before arithmetic.
     A row's id is the only thing in the data that says two rows are the same object. A dataset that repeats an id either
     says the same thing twice, in which case it is one object seen twice and is counted once, or says two different things
     under one name, in which case there is no non-arbitrary way to choose which one the object is and the dataset is
     refused. Adding both is the one outcome never allowed here: it invents money, and it invents it in the direction of
     looking settled. Amount, currency and date equality are never identity: two separate payments can share all three. */
  const stable = (v) => {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  };
  const identityPass = (rows, kind) => {
    const byId = new Map();
    for (const row of rows) {
      const id = String(row.id);
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(row);
    }
    const unique = [];
    const collapsed = [];
    const conflicts = [];
    for (const [id, group] of [...byId].sort((a, b) => cmpStr(a[0], b[0]))) {
      if (group.length === 1) { unique.push(group[0]); continue; }
      if (new Set(group.map(stable)).size === 1) {
        unique.push(group[0]);
        collapsed.push({ kind: kind, id: id, count: group.length });
        findings.push(finding('DUPLICATE_OBJECT_ID_COLLAPSED', 'The dataset carries ' + group.length + ' identical ' + kind + ' rows with id ' + id + '; that is one object seen ' + group.length + ' times, and it is counted once.', { kind: kind, id: id, count: group.length }));
      } else {
        conflicts.push({ kind: kind, id: id, count: group.length, distinct: new Set(group.map(stable)).size });
      }
    }
    return { unique: unique, collapsed: collapsed, conflicts: conflicts };
  };
  const identity = {
    invoices: identityPass(pick('invoices'), 'invoice'),
    payments: identityPass(pick('payments'), 'payment'),
    settlements: identityPass(pick('settlements'), 'settlement'),
    payouts: identityPass(pick('payouts'), 'payout'),
    bankTransactions: identityPass(pick('bankTransactions'), 'bank transaction'),
    creditNotes: identityPass(pick('creditNotes'), 'credit note'),
    refunds: identityPass(pick('refunds'), 'refund')
  };
  const identityConflicts = Object.values(identity).flatMap((x) => x.conflicts);
  if (identityConflicts.length) {
    for (const c of identityConflicts) {
      findings.push(finding('DUPLICATE_OBJECT_ID_CONFLICT', 'The dataset carries ' + c.count + ' ' + c.kind + ' rows with id ' + c.id + ' that are ' + c.distinct + ' different records, so which one the object is cannot be established; the dataset is refused rather than one of them chosen.', { kind: c.kind, id: c.id, count: c.count, distinctRecords: c.distinct }));
    }
    findings.sort((a, b) => cmpStr(a.code, b.code) || cmpStr(stable(a.subject), stable(b.subject)));
    return { ok: false, findings: findings, invoices: [], payments: [], settlements: [], payouts: [], totals: null, identity: null };
  }
  const duplicatesCollapsed = Object.values(identity).flatMap((x) => x.collapsed);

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
  const invoicesIn = identity.invoices.unique;
  const paymentsIn = identity.payments.unique;
  const settlementsIn = identity.settlements.unique;
  const payoutsIn = identity.payouts.unique;
  const bankIn = identity.bankTransactions.unique;
  const creditNotesIn = identity.creditNotes.unique;
  const refundsIn = identity.refunds.unique;
  checkAmounts(invoicesIn, 'invoice', ['grossMinor', 'netMinor', 'vatMinor']);
  checkAmounts(paymentsIn, 'payment', ['amountMinor']);
  checkAmounts(settlementsIn, 'settlement', ['totalMinor']);
  checkAmounts(payoutsIn, 'payout', ['amountMinor']);
  checkAmounts(bankIn, 'bank transaction', ['amountMinor']);
  checkAmounts(creditNotesIn, 'credit note', ['amountMinor']);
  checkAmounts(refundsIn, 'refund', ['amountMinor']);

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
    invoices.push({ id: String(inv.id), grossMinor: gross === undefined ? null : gross, creditedMinor: 0, allocatedMinor: 0, openMinor: gross === undefined ? null : gross, status: 'unpaid' });
  }
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));

  /* Two records that claim the same thing and disagree. Both are kept: the disagreement is the finding, and choosing one
     of them here would hide exactly what the dataset is telling us. */
  const byOrder = new Map();
  for (const inv of invoicesIn) {
    for (const oid of Array.isArray(inv.orderIds) ? inv.orderIds.map(String) : []) {
      if (!byOrder.has(oid)) byOrder.set(oid, []);
      byOrder.get(oid).push(inv);
    }
  }
  for (const [oid, group] of [...byOrder].sort((a, b) => cmpStr(a[0], b[0]))) {
    if (group.length < 2) continue;
    const amounts = group.map((i) => i.grossMinor).filter((m) => minorOf(m) !== null);
    if (amounts.length > 1 && Math.min(...amounts) !== Math.max(...amounts)) {
      findings.push(finding('CONFLICTING_INVOICE_FOR_ORDER', 'Order ' + oid + ' is billed by ' + group.length + ' invoices that disagree about what it is worth; both are kept.', { orderId: oid, invoiceIds: group.map((i) => String(i.id)).sort(cmpStr), amountsMinor: amounts.slice().sort((a, b) => a - b) }, Math.max(...amounts) - Math.min(...amounts)));
    }
    const states = [...new Set(group.map((i) => (i.status === undefined ? null : String(i.status))))];
    if (states.length > 1) {
      findings.push(finding('CONFLICTING_INVOICE_FOR_ORDER', 'Order ' + oid + ' is billed by invoices that disagree about the invoice status (' + states.map((x) => String(x)).join(', ') + '); both are kept.', { orderId: oid, invoiceIds: group.map((i) => String(i.id)).sort(cmpStr), statuses: states.map((x) => String(x)) }));
    }
  }
  const byBankTxn = new Map();
  for (const p of paymentsIn) {
    if (p.bankTransactionId === undefined || p.bankTransactionId === null) continue;
    const k = String(p.bankTransactionId);
    if (!byBankTxn.has(k)) byBankTxn.set(k, []);
    byBankTxn.get(k).push(p);
  }
  for (const [k, group] of [...byBankTxn].sort((a, b) => cmpStr(a[0], b[0]))) {
    if (group.length < 2) continue;
    const amounts = group.map((p) => p.amountMinor).filter((m) => minorOf(m) !== null);
    if (amounts.length > 1 && Math.min(...amounts) !== Math.max(...amounts)) {
      findings.push(finding('CONFLICTING_PAYMENT_FOR_BANK_TRANSACTION', group.length + ' payments claim bank transaction ' + k + ' and disagree about how much it was; both are kept.', { bankTransactionId: k, paymentIds: group.map((p) => String(p.id)).sort(cmpStr), amountsMinor: amounts.slice().sort((a, b) => a - b) }, Math.max(...amounts) - Math.min(...amounts)));
    }
  }

  // payments: allocations add to at most what was paid, and land on an invoice that exists
  const payments = [];
  let paidTotal = 0;
  let allocatedTotal = 0;
  for (const p of paymentsIn) {
    const amount = p.amountMinor;
    const allocations = Array.isArray(p.allocations) ? p.allocations : [];
    const allocated = sum(allocations.map((a) => a.amountMinor));
    /* A negative amount is a reversal: it takes money back, so it may carry no allocation, but a positive one on it is
       wrong. A positive payment is held to its own amount. */
    if (amount !== undefined && (amount > 0 ? allocated > amount : allocated > 0)) {
      findings.push(finding('ALLOCATION_EXCEEDS_PAYMENT', (amount > 0 ? 'Payment ' : 'Reversal ') + p.id + (amount > 0 ? ' allocates more than it paid.' : ' carries an allocation, which a reversal cannot.'), { paymentId: String(p.id) }, allocated - Math.max(amount, 0)));
    }
    for (const id of Array.isArray(p.unknownInvoiceIds) ? p.unknownInvoiceIds.map(String) : []) {
      findings.push(finding('ALLOCATION_TARGET_UNKNOWN', 'Payment ' + p.id + ' names invoice ' + id + ', which is not in the dataset.', { paymentId: String(p.id), invoiceId: id }));
    }
    /* Money that arrived and says nothing about what it paid. Overpayments are not this case: they allocate and leave a
       remainder. This is a payment with no attribution at all, next to invoices that are still open. */
    if (minorOf(amount) !== null && amount > 0 && allocations.length === 0 && invoices.length) {
      if (p.splitUnstated === true) {
        findings.push(finding('ALLOCATION_SPLIT_NOT_STATED', 'Payment ' + p.id + ' covers several invoices and the source never says how the money was split, so no invoice is credited with it.', { paymentId: String(p.id), namedInvoiceIds: (Array.isArray(p.namedInvoiceIds) ? p.namedInvoiceIds.map(String) : []) }, amount));
      } else {
        findings.push(finding('PAYMENT_WITHOUT_ALLOCATION', 'Payment ' + p.id + ' is allocated to no invoice, so nothing in the dataset says what it paid.', { paymentId: String(p.id) }, amount));
      }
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
  /* A credit note is money the seller will not collect: it reduces what the invoice still owes before any payment is
     applied. A credit note for more than the invoice is not netted away to zero, because the excess is a real balance in
     the other direction and hiding it would make the invoice look settled. */
  for (const note of creditNotesIn) {
    const inv = invoiceById.get(String(note.invoiceId));
    if (!inv) {
      findings.push(finding('CREDIT_NOTE_UNKNOWN_INVOICE', 'Credit note ' + note.id + ' is against invoice ' + note.invoiceId + ', which is not in the dataset.', { creditNoteId: String(note.id), invoiceId: String(note.invoiceId) }));
      continue;
    }
    inv.creditedMinor += minorOf(note.amountMinor) === null ? 0 : note.amountMinor;
    if (inv.grossMinor !== null && inv.creditedMinor + inv.allocatedMinor > inv.grossMinor) {
      findings.push(finding('CREDIT_NOTE_EXCEEDS_INVOICE', 'Invoice ' + inv.id + ' is credited and paid for more than it is for.', { invoiceId: inv.id }, inv.creditedMinor + inv.allocatedMinor - inv.grossMinor));
    }
  }
  for (const inv of invoices) {
    if (inv.grossMinor === null) continue;
    inv.openMinor = inv.grossMinor - inv.creditedMinor - inv.allocatedMinor;
    inv.status = inv.openMinor === 0 ? (inv.allocatedMinor > 0 ? 'paid' : 'credited') : inv.allocatedMinor === 0 && inv.creditedMinor === 0 ? 'unpaid' : 'partial';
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
    let bankStatus = 'no bank transaction named';
    /* The package sometimes leaves the payout's pointer null and lets the bank transaction carry the payout id as its
       reference. Matching on that reference is a convention, not a proof, so it is labelled as a reference match in the
       output rather than presented as a named link. */
    let byReference = null;
    if (p.bankTransactionId === undefined) {
      const candidates = bankIn.filter((b) => b.reference !== undefined && String(b.reference) === String(p.id));
      if (candidates.length === 1) byReference = candidates[0];
      if (candidates.length > 1) {
        findings.push(finding('BANK_TRANSACTION_AMBIGUOUS_REFERENCE', 'Payout ' + p.id + ' names no bank transaction and ' + candidates.length + ' bank transactions carry its id as a reference, so which one paid it is not established.', { payoutId: String(p.id), candidates: candidates.map((b) => String(b.id)).sort(cmpStr) }));
        bankStatus = 'ambiguous by reference';
      }
    }
    if (byReference) {
      if (byReference.amountMinor !== undefined && p.amountMinor !== undefined && byReference.amountMinor !== p.amountMinor) {
        findings.push(finding('BANK_TRANSACTION_NOT_PAYOUT', 'The bank transaction whose reference is payout ' + p.id + ' carries a different amount.', { payoutId: String(p.id), bankTransactionId: String(byReference.id) }, byReference.amountMinor - p.amountMinor));
        bankStatus = 'amount differs, matched by reference';
      } else {
        bankStatus = 'agrees by reference';
      }
    } else if (p.bankTransactionId !== undefined) {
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
    /* Money leaving with nothing behind it: a payout that names no settlement and whose bank transaction is nowhere in
       the dataset has no evidence here that it corresponds to anything. That is the case this engine exists to catch, so
       it is a finding and not a quiet default. */
    if (!named.length && p.amountMinor !== undefined && bankStatus === 'no bank transaction named') {
      findings.push(finding('PAYOUT_WITHOUT_BACKING', 'Payout ' + p.id + ' names no settlement and no bank transaction, so nothing in the dataset says what it paid.', { payoutId: String(p.id) }, p.amountMinor));
    }
    let relation = 'no settlements named';
    if (named.length) relation = unknown ? 'names unknown settlements' : (p.amountMinor !== undefined && namedTotal !== p.amountMinor ? 'differs' : 'matches');
    payouts.push({ id: String(p.id), amountMinor: p.amountMinor === undefined ? null : p.amountMinor, settlementsMinor: namedTotal, relation: relation, bankTransaction: bankStatus });
  }

  const creditedByNote = new Map();
  for (const note of creditNotesIn) creditedByNote.set(String(note.id), minorOf(note.amountMinor) === null ? 0 : note.amountMinor);
  const refundedByNote = new Map();
  const refunds = [];
  for (const refund of refundsIn) {
    const key = refund.creditNoteId === undefined || refund.creditNoteId === null ? null : String(refund.creditNoteId);
    if (key === null || !creditedByNote.has(key)) {
      findings.push(finding('REFUND_UNKNOWN_CREDIT_NOTE', 'Refund ' + refund.id + ' is against credit note ' + String(refund.creditNoteId) + ', which is not in the dataset.', { refundId: String(refund.id), creditNoteId: String(refund.creditNoteId) }));
      refunds.push({ id: String(refund.id), amountMinor: refund.amountMinor === undefined ? null : refund.amountMinor, creditNoteId: key });
      continue;
    }
    refundedByNote.set(key, (refundedByNote.get(key) || 0) + (minorOf(refund.amountMinor) === null ? 0 : refund.amountMinor));
    if (refundedByNote.get(key) > creditedByNote.get(key)) {
      findings.push(finding('REFUND_EXCEEDS_CREDIT_NOTE', 'Refunds against credit note ' + key + ' are larger than the note.', { creditNoteId: key }, refundedByNote.get(key) - creditedByNote.get(key)));
    }
    refunds.push({ id: String(refund.id), amountMinor: refund.amountMinor === undefined ? null : refund.amountMinor, creditNoteId: key });
  }

  /* Evidence: every figure should be able to say where it came from. This does not judge the evidence, it counts what has
     none. A dataset where nothing carries evidence has no evidence layer at all, and that is a different thing from a
     dataset that records sources for some figures and not others, so only the second one is a gap. */
  const evidenceOf = (rows) => rows.map((r) => (r.evidence && (r.evidence.source !== undefined || r.evidence.line !== undefined) ? 1 : 0));
  const evidenceFlags = [].concat(evidenceOf(invoicesIn), evidenceOf(paymentsIn), evidenceOf(settlementsIn), evidenceOf(payoutsIn), evidenceOf(bankIn), evidenceOf(creditNotesIn), evidenceOf(refundsIn));
  const withEvidence = evidenceFlags.reduce((n, x) => n + x, 0);
  const evidenceCoverage = { objects: evidenceFlags.length, withEvidence: withEvidence, without: evidenceFlags.length - withEvidence };
  if (withEvidence > 0 && evidenceCoverage.without > 0) {
    findings.push(finding('EVIDENCE_MISSING', evidenceCoverage.without + ' of ' + evidenceCoverage.objects + ' objects carry no evidence of where their figure came from, while ' + withEvidence + ' do.', { without: evidenceCoverage.without, objects: evidenceCoverage.objects, withEvidence: withEvidence }));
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
    /* A negative payment is a reversal: it takes money back, so it may carry no allocation, but it must not carry a
       positive one. A payment is held to its own amount. */
    allocationsWithinPayments: payments.every((p) => p.amountMinor === null || (p.amountMinor > 0 ? p.allocatedMinor <= p.amountMinor : p.allocatedMinor <= 0)),
    /* False exactly when a payout's named settlements do not add up to what it paid, the same fact the
       PAYOUT_NOT_SETTLEMENTS finding carries. Stated as a boolean as well because a caller reading only the totals should
       not have to notice an empty findings list to know whether the payout leg closed. */
    payoutsMatchSettlements: payouts.every((p) => p.relation === 'matches' || p.relation === 'no settlements named'),
    noSettlementPaidTwice: [...namedByPayouts.values()].every((n) => n <= 1),
    noDuplicateObjectIds: duplicatesCollapsed.length === 0,
    /* Each of these can come out false on a dataset that is otherwise arithmetically consistent. */
    creditsWithinInvoices: invoices.every((i) => i.grossMinor === null || i.creditedMinor + i.allocatedMinor <= i.grossMinor),
    refundsWithinCreditNotes: [...refundedByNote].every(([id, total]) => total <= (creditedByNote.get(id) || 0)),
    everyFigureHasEvidence: withEvidence === 0 || evidenceCoverage.without === 0
  };
  const totals = {
    currency: currency,
    invoicedMinor: invoicedTotal,
    creditedMinor: sum(invoices.map((i) => i.creditedMinor)),
    allocatedMinor: allocatedTotal,
    openMinor: openTotal,
    paidMinor: paidTotal,
    unappliedMinor: paidTotal - allocatedTotal,
    settledMinor: settledTotal,
    paidOutMinor: payoutTotal,
    unsettledMinor: settledTotal - payoutTotal,
    checks: checks,
    /* What made two rows one object or two, stated so nobody has to infer it from equal amounts. */
    evidence: evidenceCoverage,
    identity: {
      basis: 'object id: identical repeats collapse to one object, records that share an id and differ are refused, and equal amounts, currencies or dates are never identity',
      collapsed: duplicatesCollapsed.map((c) => ({ kind: c.kind, id: c.id, count: c.count }))
    }
  };
  findings.sort((a, b) => cmpStr(a.code, b.code) || cmpStr(JSON.stringify(a.subject), JSON.stringify(b.subject)));
  return {
    ok: findings.length === 0,
    findings: findings,
    invoices: invoices.sort((a, b) => cmpStr(a.id, b.id)),
    creditNotes: creditNotesIn.map((n) => ({ id: String(n.id), invoiceId: String(n.invoiceId), amountMinor: n.amountMinor })).sort((a, b) => cmpStr(a.id, b.id)),
    refunds: refunds.sort((a, b) => cmpStr(a.id, b.id)),
    payments: payments.sort((a, b) => cmpStr(a.id, b.id)),
    settlements: settlements.sort((a, b) => cmpStr(a.id, b.id)),
    payouts: payouts.sort((a, b) => cmpStr(a.id, b.id)),
    totals: totals
  };
}
