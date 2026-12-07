// Allocation: which invoice a payment pays, and by how much. This is arithmetic and an explicit rule, not a guess.
//
// Everything here is integer minor units of one currency, through the repository's own money layer
// (src/contracts/currency.js): an amount that cannot be held exactly in its currency is refused rather than rounded, a
// currency the ISO table does not know is refused rather than assumed to have two decimals, and no sum is ever taken
// across currencies. Every rule that orders or splits money is named in the output, because two accountants can both be
// right and disagree: the rule is part of the answer, not a detail of the implementation.
import { exponentOrNull, toMinor } from '../../contracts/currency.js';

export const ALLOCATION_METHODS = Object.freeze(['oldest-first', 'specified', 'pro-rata']);

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function refuse(code, message, subject) {
  return { code: code, message: message, subject: subject };
}

/** True only for a calendar date written the one way that sorts: YYYY-MM-DD, with a real day in a real month. */
function isIsoDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(s + 'T00:00:00Z');
  if (!Number.isFinite(t)) return false;
  return new Date(t).toISOString().slice(0, 10) === s;
}

/** Reads an amount that came from a source as text or a number, in minor units, or says why it cannot. */
function amountOf(value, currency, field, refusals) {
  const minor = toMinor(value, currency);
  if (minor === null) {
    refusals.push(refuse('AMOUNT_NOT_EXACT', field + ' is not an amount that can be held exactly in ' + currency + '; it was refused rather than rounded.', { field: field, value: String(value) }));
  }
  return minor;
}

/**
 * allocate(payment, invoices, options) -> { ok, allocations, openAfterAllocationMinor, unpaidNamedMinor, rule, refusals }
 *
 * payment:  { amountMinor | amount, currency, id? }
 * invoices: [{ id, openMinor | open, dueAt? }]  the open balance of each invoice, in the same currency
 * options:  { method: 'oldest-first' | 'specified' | 'pro-rata', specified?: [invoiceId...] }
 *
 * Two different "what is left" figures, because they answer two different questions:
 *   openAfterAllocationMinor - what of every invoice in the list is still open after this payment, whatever method paid
 *                              it. Under 'specified' this includes the invoices that were never named.
 *   unpaidNamedMinor         - what of the invoices this payment was aimed at is still open. Under 'specified' it is 0
 *                              when the named invoices are fully paid; under the other methods it equals the first figure.
 * A due date that is not an ISO calendar date is refused rather than sorted as text: '10/01/2026' against '2026-01-10'
 * compares the wrong way and would send the money to the wrong invoice with a result that looks clean.
 */
export function allocate(payment, invoices, options = {}) {
  const refusals = [];
  const method = options.method === undefined ? 'oldest-first' : options.method;
  if (ALLOCATION_METHODS.indexOf(method) === -1) {
    return { ok: false, refusals: [refuse('UNKNOWN_METHOD', 'Allocation method is not one of ' + ALLOCATION_METHODS.join(', ') + '.', { method: String(method) })] };
  }
  const currency = typeof payment.currency === 'string' ? payment.currency.toUpperCase() : '';
  if (exponentOrNull(currency) === null) {
    return { ok: false, refusals: [refuse('CURRENCY_UNKNOWN', 'The payment names a currency the ISO table does not know; it was refused rather than given a default exponent.', { currency: String(payment.currency) })] };
  }
  const paid = payment.amountMinor !== undefined ? payment.amountMinor : amountOf(payment.amount, currency, 'payment.amount', refusals);
  if (paid !== null && (!Number.isSafeInteger(paid) || paid <= 0)) {
    refusals.push(refuse('PAYMENT_NOT_POSITIVE', 'A payment to allocate must be a positive number of minor units.', { amountMinor: String(payment.amountMinor !== undefined ? payment.amountMinor : payment.amount) }));
  }

  const open = [];
  for (const inv of invoices) {
    const cur = typeof inv.currency === 'string' ? inv.currency.toUpperCase() : currency;
    if (cur !== currency) {
      refusals.push(refuse('MIXED_CURRENCY', 'Invoice ' + inv.id + ' is in ' + cur + ' and the payment is in ' + currency + '; nothing is allocated across currencies.', { invoiceId: String(inv.id), invoiceCurrency: cur, paymentCurrency: currency }));
      continue;
    }
    const minor = inv.openMinor !== undefined ? inv.openMinor : amountOf(inv.open, currency, 'invoice ' + inv.id + '.open', refusals);
    if (minor === null) continue;
    if (!Number.isSafeInteger(minor) || minor < 0) {
      refusals.push(refuse('OPEN_BALANCE_NOT_VALID', 'Invoice ' + inv.id + ' has an open balance that is not a non-negative number of minor units.', { invoiceId: String(inv.id) }));
      continue;
    }
    let dueAt = null;
    if (inv.dueAt !== undefined && inv.dueAt !== null) {
      if (!isIsoDay(inv.dueAt)) {
        refusals.push(refuse('DUE_DATE_NOT_ISO', 'Invoice ' + inv.id + ' has a due date that is not an ISO calendar date, so the invoices cannot be put in date order; it was refused rather than sorted as text.', { invoiceId: String(inv.id), dueAt: String(inv.dueAt) }));
        continue;
      }
      dueAt = inv.dueAt;
    }
    open.push({ id: String(inv.id), openMinor: minor, dueAt: dueAt });
  }
  const seen = new Set();
  for (const inv of open) {
    if (seen.has(inv.id)) {
      refusals.push(refuse('INVOICE_LISTED_TWICE', 'Invoice ' + inv.id + ' appears twice in the list to allocate against.', { invoiceId: inv.id }));
    }
    seen.add(inv.id);
  }
  if (refusals.length || paid === null) return { ok: false, refusals: refusals };

  /* The rule that orders the invoices, stated in the output. oldest-first is by due date and then by id, so two runs over
     the same invoices always produce the same allocation, and an invoice with no due date sorts last rather than first. */
  let order;
  let named = null;
  if (method === 'specified') {
    named = Array.isArray(options.specified) ? options.specified.map(String) : [];
    if (!named.length) return { ok: false, refusals: [refuse('SPECIFIED_EMPTY', 'The specified method needs the invoice ids to pay, in order.', {})] };
    const byId = new Map(open.map((i) => [i.id, i]));
    order = [];
    for (const id of named) {
      const inv = byId.get(id);
      if (!inv) {
        refusals.push(refuse('INVOICE_NOT_IN_LIST', 'Invoice ' + id + ' was named to be paid and is not in the list to allocate against.', { invoiceId: id }));
        continue;
      }
      if (order.indexOf(inv) === -1) order.push(inv);
    }
    if (refusals.length) return { ok: false, refusals: refusals };
  } else {
    order = open.slice().sort((a, b) => {
      if (a.dueAt !== b.dueAt) {
        if (a.dueAt === null) return 1;
        if (b.dueAt === null) return -1;
        return cmpStr(a.dueAt, b.dueAt);
      }
      return cmpStr(a.id, b.id);
    });
  }

  const allocations = [];
  let left = paid;
  if (method === 'pro-rata') {
    /* Proportional to the open balance, with the remainder given out by largest fractional part and then by id: every
       minor unit lands somewhere, and the split does not depend on the order the invoices were listed in. */
    const total = open.reduce((n, i) => n + i.openMinor, 0);
    if (total === 0) {
      return {
        ok: true,
        allocations: [],
        allocatedMinor: 0,
        unappliedMinor: paid,
        openAfterAllocationMinor: 0,
        unpaidNamedMinor: 0,
        rule: { method: method, orderedBy: 'open balance', note: 'no invoice has an open balance, so the whole payment is unapplied' },
        refusals: [],
        conservation: { paymentMinor: paid, allocatedMinor: 0, unappliedMinor: paid, holds: true }
      };
    }
    const share = open.map((inv) => {
      const exact = paid * inv.openMinor;
      return { inv: inv, base: Math.floor(exact / total), remainder: exact % total };
    });
    let given = share.reduce((n, s) => n + s.base, 0);
    share.sort((a, b) => (b.remainder - a.remainder) || cmpStr(a.inv.id, b.inv.id));
    for (let i = 0; i < share.length && given < paid; i++) {
      if (share[i].base < share[i].inv.openMinor) {
        share[i].base += 1;
        given += 1;
      }
    }
    for (const s of share.slice().sort((a, b) => cmpStr(a.inv.id, b.inv.id))) {
      const amount = Math.min(s.base, s.inv.openMinor);
      if (amount > 0) allocations.push({ invoiceId: s.inv.id, amountMinor: amount });
    }
  } else {
    for (const inv of order) {
      if (left <= 0) break;
      const amount = Math.min(left, inv.openMinor);
      if (amount > 0) {
        allocations.push({ invoiceId: inv.id, amountMinor: amount });
        left -= amount;
      }
    }
  }

  const allocatedMinor = allocations.reduce((n, a) => n + a.amountMinor, 0);
  const unappliedMinor = paid - allocatedMinor;
  const openTotal = open.reduce((n, i) => n + i.openMinor, 0);
  const openAfterAllocationMinor = openTotal - allocatedMinor;
  /* Under 'specified' the payment was aimed at the named invoices, so the answer to "is what I aimed at paid" is separate
     from "what of this whole list is still open". Under the other methods every invoice is aimed at, so they agree. */
  let unpaidNamedMinor = openAfterAllocationMinor;
  if (named) {
    const namedTotal = order.reduce((n, i) => n + i.openMinor, 0);
    const namedAllocated = allocations.filter((a) => named.indexOf(a.invoiceId) !== -1).reduce((n, a) => n + a.amountMinor, 0);
    unpaidNamedMinor = namedTotal - namedAllocated;
  }
  return {
    ok: true,
    allocations: allocations,
    allocatedMinor: allocatedMinor,
    unappliedMinor: unappliedMinor,
    openAfterAllocationMinor: openAfterAllocationMinor,
    unpaidNamedMinor: unpaidNamedMinor,
    rule: { method: method, orderedBy: method === 'specified' ? 'the order the ids were named in' : method === 'pro-rata' ? 'open balance, remainder by largest fraction then id' : 'due date then id, undated last' },
    refusals: [],
    conservation: { paymentMinor: paid, allocatedMinor: allocatedMinor, unappliedMinor: unappliedMinor, holds: allocatedMinor + unappliedMinor === paid }
  };
}
