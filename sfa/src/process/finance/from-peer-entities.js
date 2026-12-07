// The peer fixture package read as a financial dataset. It is third-party data: it is adapted to our model, never the
// other way round, and only entities.json is read. A scenario the model cannot express is said to be inexpressible
// rather than bent into shape.
//
// The one place the package leaves a question open is a payment that names more than one invoice: it says which invoices
// the payment covers, not how the money was split between them. That split is not guessed here. Such a payment keeps its
// amount and carries no allocation, with a note saying the split was never stated, so the reconciliation reports the
// payment's unapplied amount honestly instead of inventing a division and then congratulating itself on it.
import { exponentOrNull, toMinor } from '../../contracts/currency.js';

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function minorOf(value, currency) {
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (s === '') return null;
  const m = toMinor(s, currency);
  return m;
}

/**
 * datasetFromPeerEntities(entities) -> { ok, dataset, notes, counts, claims }
 *
 * entities is the parsed entities.json of one scenario. The result is a dataset for reconcile() plus what the adapter
 * could not place. A scenario whose currencies do not agree is refused rather than summed across them.
 */
export function datasetFromPeerEntities(entities) {
  if (!entities || typeof entities !== 'object') return { ok: false, dataset: null, notes: ['the scenario has no entities'], counts: null, claims: [] };
  const list = (k) => (Array.isArray(entities[k]) ? entities[k] : []);
  const notes = [];
  const currencies = new Set();
  for (const k of ['invoices', 'payments', 'settlements', 'payouts', 'bank_txns']) {
    for (const row of list(k)) {
      const c = String(row.currency || '').toUpperCase();
      if (c) currencies.add(c);
      for (const line of Array.isArray(row.lines) ? row.lines : []) if (line.currency) currencies.add(String(line.currency).toUpperCase());
    }
  }
  const ordered = [...currencies].sort(cmpStr);
  if (ordered.length === 0) return { ok: false, dataset: null, notes: ['no entity states a currency'], counts: null, claims: [] };
  if (ordered.length > 1) return { ok: false, dataset: null, notes: ['the scenario carries more than one currency (' + ordered.join(', ') + '); it is not summed across currencies'], counts: null, claims: [] };
  const currency = ordered[0];
  if (exponentOrNull(currency) === null) return { ok: false, dataset: null, notes: ['the scenario states a currency the ISO table does not know: ' + currency], counts: null, claims: [] };

  const refused = { amount: 0 };
  const readMinor = (value, what) => {
    const m = minorOf(value, currency);
    if (m === null) { refused.amount++; notes.push(what + ' states an amount that cannot be read exactly (' + String(value) + ')'); }
    return m;
  };

  const invoices = [];
  const invoiceById = new Map();
  for (const inv of list('invoices')) {
    const gross = readMinor(inv.gross, 'invoice ' + inv.invoice_id);
    const net = readMinor(inv.net, 'invoice ' + inv.invoice_id);
    const vat = readMinor(inv.vat, 'invoice ' + inv.invoice_id);
    const row = {
      id: String(inv.invoice_id),
      grossMinor: gross,
      netMinor: net,
      vatMinor: vat,
      orderIds: Array.isArray(inv.order_ids) ? inv.order_ids.map(String) : [],
      status: inv.status === undefined ? undefined : String(inv.status)
    };
    invoices.push(row);
    invoiceById.set(row.id, row);
  }

  const payments = [];
  const splitUnstated = [];
  for (const p of list('payments')) {
    const amount = readMinor(p.amount, 'payment ' + p.payment_id);
    const ids = Array.isArray(p.invoice_ids) ? p.invoice_ids.map(String) : [];
    const allocations = [];
    const unknownInvoiceIds = ids.filter((id) => !invoiceById.has(id));
    for (const id of unknownInvoiceIds) notes.push('payment ' + p.payment_id + ' names invoice ' + id + ', which is not in the scenario');
    if (ids.length === 1 && amount !== null) {
      const inv = invoiceById.get(ids[0]);
      if (!inv || inv.grossMinor === null) {
        // the dangling id is carried on the payment so the reconciliation reports it as a finding, not only as a note
      } else {
        /* One invoice covered means the split is not in question: the payment goes to it, up to what it is for. */
        allocations.push({ invoiceId: ids[0], amountMinor: Math.min(amount, inv.grossMinor) });
        if (amount > inv.grossMinor) notes.push('payment ' + p.payment_id + ' pays more than invoice ' + ids[0] + ' is for; the excess is unapplied, not put on another invoice');
      }
    } else if (ids.length > 1) {
      splitUnstated.push({ paymentId: String(p.payment_id), invoiceIds: ids, amountMinor: amount });
      notes.push('payment ' + p.payment_id + ' covers ' + ids.length + ' invoices and the package does not say how the money was split, so no allocation is recorded for it');
    }
    payments.push({
      id: String(p.payment_id),
      amountMinor: amount,
      allocations: allocations,
      namedInvoiceIds: ids,
      unknownInvoiceIds: unknownInvoiceIds,
      splitUnstated: ids.length > 1,
      bankTransactionId: p.bank_txn_id === undefined || p.bank_txn_id === null ? undefined : String(p.bank_txn_id)
    });
  }

  const settlements = [];
  for (const s of list('settlements')) {
    const lines = [];
    for (const line of Array.isArray(s.lines) ? s.lines : []) {
      const m = readMinor(line.amount, 'settlement line ' + (line.line_id || '?'));
      if (m === null) continue;
      lines.push({ id: String(line.line_id || (s.settlement_id + ':' + lines.length)), amountMinor: m, type: String(line.type || ''), orderId: line.order_id ? String(line.order_id) : null, sku: line.sku ? String(line.sku) : null });
    }
    settlements.push({ id: String(s.settlement_id), totalMinor: lines.reduce((n, l) => n + l.amountMinor, 0), totalSource: 'sum of lines', lines: lines });
  }
  if (settlements.length) notes.push('a settlement in this package states no total of its own, so its total is the sum of its lines and is not an independent check');

  const payouts = [];
  for (const p of list('payouts')) {
    payouts.push({
      id: String(p.payout_id),
      amountMinor: readMinor(p.amount, 'payout ' + p.payout_id),
      settlementIds: Array.isArray(p.settlement_ids) ? p.settlement_ids.map(String) : [],
      /* A null pointer is no pointer: the package sometimes leaves bank_txn_id null and lets the bank transaction carry
         the payout id as its reference. Reading null as the name "null" would invent a dangling reference. */
      bankTransactionId: p.bank_txn_id === undefined || p.bank_txn_id === null ? undefined : String(p.bank_txn_id)
    });
  }

  const bankTransactions = [];
  for (const b of list('bank_txns')) {
    bankTransactions.push({ id: String(b.txn_id), amountMinor: readMinor(b.amount, 'bank transaction ' + b.txn_id), reference: b.reference === undefined || b.reference === null ? undefined : String(b.reference) });
  }

  /* Claims are deductions the package records against invoices and settlement lines. They are carried through to the
     caller as their own list and checked for resolvable references, but they are not subtracted from a settlement here:
     how a claim meets a settlement total is a rule the package does not state, and inventing one would change the money. */
  const claims = [];
  const settlementLineIds = new Set(settlements.flatMap((s) => s.lines.map((l) => l.id)));
  for (const c of list('claims')) {
    const invoiceIds = Array.isArray(c.invoice_ids) ? c.invoice_ids.map(String) : [];
    const lineIds = Array.isArray(c.settlement_line_ids) ? c.settlement_line_ids.map(String) : [];
    const unknownInvoices = invoiceIds.filter((id) => !invoiceById.has(id));
    const unknownLines = lineIds.filter((id) => !settlementLineIds.has(id));
    if (unknownInvoices.length) notes.push('claim ' + c.claim_id + ' names invoices that are not in the scenario: ' + unknownInvoices.join(', '));
    if (unknownLines.length) notes.push('claim ' + c.claim_id + ' names settlement lines that are not in the scenario: ' + unknownLines.join(', '));
    claims.push({ id: String(c.claim_id), amountMinor: readMinor(c.amount, 'claim ' + c.claim_id), state: String(c.state || ''), invoiceIds: invoiceIds, settlementLineIds: lineIds, unresolvedReferences: unknownInvoices.length + unknownLines.length });
  }

  /* Orders are what an invoice and a settlement line both claim to be about, so they are carried with what they are worth
     and which items they contain. That is what lets a line naming the wrong item for its order be caught. */
  const orders = [];
  for (const o of list('orders')) {
    let value = 0;
    let complete = true;
    for (const line of Array.isArray(o.lines) ? o.lines : []) {
      const unit = minorOf(line.unit_price, currency);
      const qty = Number.isInteger(line.qty) ? line.qty : null;
      if (unit === null || qty === null) { complete = false; continue; }
      value += unit * qty;
    }
    orders.push({ id: String(o.order_id), valueMinor: complete ? value : null, skus: (Array.isArray(o.lines) ? o.lines : []).map((l) => String(l.sku)).filter(Boolean) });
  }

  const dataset = {
    currency: currency,
    orders: orders,
    invoices: invoices.map((i) => ({ id: i.id, grossMinor: i.grossMinor, netMinor: i.netMinor, vatMinor: i.vatMinor, orderIds: i.orderIds, status: i.status })),
    payments: payments.map((p) => ({ id: p.id, amountMinor: p.amountMinor, allocations: p.allocations, namedInvoiceIds: p.namedInvoiceIds, unknownInvoiceIds: p.unknownInvoiceIds, splitUnstated: p.splitUnstated, bankTransactionId: p.bankTransactionId })),
    settlements: settlements.map((s) => ({ id: s.id, totalMinor: s.totalMinor, lines: s.lines.map((l) => ({ id: l.id, amountMinor: l.amountMinor, orderId: l.orderId, sku: l.sku })) })),
    payouts: payouts,
    bankTransactions: bankTransactions.map((b) => ({ id: b.id, amountMinor: b.amountMinor, reference: b.reference }))
  };
  const counts = {
    invoices: invoices.length,
    payments: payments.length,
    settlements: settlements.length,
    settlementLines: settlements.reduce((n, s) => n + s.lines.length, 0),
    payouts: payouts.length,
    bankTransactions: bankTransactions.length,
    claims: claims.length,
    orders: orders.length,
    amountsRefused: refused.amount,
    paymentsWithUnstatedSplit: splitUnstated.length
  };
  return { ok: true, dataset: dataset, notes: [...new Set(notes)], counts: counts, claims: claims, splitUnstated: splitUnstated };
}
