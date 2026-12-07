// Author the expected financial answer for each peer scenario from its own entities, by plain arithmetic, before the
// engine is run on it. Minor units are whole cents; every figure is a sum of stated amounts, never a reconciled one.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const DIR = 'fixtures/third-party/peer-fixtures';
const minor = (s) => {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(s).trim());
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 100 + Number((m[3] || '0').padEnd(2, '0')));
};
const sum = (list) => list.reduce((n, x) => n + (x === null ? 0 : x), 0);
const list = (d, k) => (Array.isArray(d[k]) ? d[k] : []);

const goldens = [];
for (const name of readdirSync(DIR).sort()) {
  const d = JSON.parse(readFileSync(DIR + '/' + name + '/entities.json', 'utf8'));
  const currencies = [...new Set([
    ...list(d, 'invoices').map((x) => x.currency), ...list(d, 'payments').map((x) => x.currency),
    ...list(d, 'settlements').map((x) => x.currency), ...list(d, 'payouts').map((x) => x.currency),
    ...list(d, 'bank_txns').map((x) => x.currency)
  ].filter(Boolean))].sort();

  const invoices = list(d, 'invoices');
  const orders = list(d, 'orders');
  const payments = list(d, 'payments');
  const settlements = list(d, 'settlements');
  const payouts = list(d, 'payouts');
  const claims = list(d, 'claims');

  const orderById = new Map(orders.map((o) => [String(o.order_id), o]));
  const invoiceById = new Map(invoices.map((i) => [String(i.invoice_id), i]));

  const invoicedMinor = sum(invoices.map((i) => minor(i.gross)));
  // A claim is a deduction the package records; it never states that the claim was granted, or how it meets a settlement
  // total. Nothing is subtracted for it, and the golden records the amount as carried rather than credited.
  const claimsCarriedMinor = sum(claims.map((c) => minor(c.amount)));
  const creditedMinor = 0;
  // what the payments state: an allocation exists only where the payment names one invoice and states no split
  let receivedMinor = 0;
  let splitUnstated = 0;
  for (const p of payments) {
    const named = Array.isArray(p.invoice_ids) ? p.invoice_ids.map(String) : (p.invoice_id ? [String(p.invoice_id)] : []);
    const amount = minor(p.amount);
    if (named.length === 1 && invoiceById.has(named[0])) receivedMinor += Math.min(amount, minor(invoiceById.get(named[0]).gross));
    else if (named.length > 1) splitUnstated++;
  }
  const openMinor = invoicedMinor - creditedMinor - receivedMinor;

  let settledMinor = 0;
  const settlementRows = settlements.map((s) => {
    const lines = list(s, 'lines');
    const lineSum = sum(lines.map((l) => minor(l.amount)));
    const stated = s.total === undefined || s.total === null ? null : minor(s.total);
    settledMinor += stated === null ? lineSum : stated;
    return { id: String(s.settlement_id), lines: lines.length, lineSumMinor: lineSum, statedTotalMinor: stated, closes: stated === null ? 'line sum only' : (stated === lineSum ? 'stated total equals its lines' : 'stated total differs from its lines') };
  });
  const paidOutMinor = sum(payouts.map((p) => minor(p.amount)));

  // the findings the scenario's own data makes unavoidable, by plain comparison of stated figures
  const must = [];
  for (const s of settlements) for (const l of list(s, 'lines')) {
    const o = l.order_id ? orderById.get(String(l.order_id)) : null;
    if (o) {
      const skus = list(o, 'lines').map((x) => String(x.sku));
      if (l.sku && skus.indexOf(String(l.sku)) === -1) must.push('SETTLEMENT_LINE_SKU_NOT_IN_ORDER');
    }
    if (l.invoice_id && !invoiceById.has(String(l.invoice_id))) must.push('SETTLEMENT_INVOICE_UNKNOWN');
  }
  for (const o of orders) {
    const billed = sum(invoices.filter((i) => (i.order_ids || []).map(String).indexOf(String(o.order_id)) !== -1).map((i) => minor(i.gross)));
    const ordered = sum(list(o, 'lines').map((x) => minor(x.unit_price) * Number(x.qty || 1)));
    if (billed > ordered) must.push('ORDER_BILLED_MORE_THAN_ORDERED');
  }
  for (const p of payments) {
    const named = Array.isArray(p.invoice_ids) ? p.invoice_ids.map(String) : (p.invoice_id ? [String(p.invoice_id)] : []);
    if (named.length === 1 && invoiceById.has(named[0]) && minor(p.amount) > minor(invoiceById.get(named[0]).gross)) must.push('ALLOCATION_EXCEEDS_INVOICE');
  }

  // Findings the scenario's own data makes unavoidable, each from a plain comparison of what it states.
  const refs = new Map();
  for (const b of list(d, 'bank_txns')) if (b.reference) refs.set(String(b.reference), (refs.get(String(b.reference)) || 0) + 1);
  for (const p of payments) {
    const named = Array.isArray(p.invoice_ids) ? p.invoice_ids.map(String) : (p.invoice_id ? [String(p.invoice_id)] : []);
    const unknown = named.filter((id) => !invoiceById.has(id));
    if (unknown.length) must.push('ALLOCATION_TARGET_UNKNOWN');
    if (named.length > 1 && !Array.isArray(p.allocations) && p.split === undefined) must.push('ALLOCATION_SPLIT_NOT_STATED');
    if (named.length === 0 && minor(p.amount) > 0) must.push('PAYMENT_WITHOUT_ALLOCATION');
  }
  for (const s of settlements) for (const l of list(s, 'lines')) {
    if (l.order_id && !orderById.has(String(l.order_id))) must.push('SETTLEMENT_LINE_UNKNOWN_ORDER');
  }
  const perOrder = new Map();
  for (const i of invoices) for (const oid of (i.order_ids || []).map(String)) {
    if (!perOrder.has(oid)) perOrder.set(oid, []);
    perOrder.get(oid).push({ gross: minor(i.gross), status: String(i.status || '') });
  }
  if ([...perOrder.values()].some((rows) => new Set(rows.map((x) => x.gross)).size > 1 || new Set(rows.map((x) => x.status)).size > 1)) must.push('CONFLICTING_INVOICE_FOR_ORDER');
  if ([...refs.values()].some((n) => n > 1)) must.push('BANK_TRANSACTION_AMBIGUOUS_REFERENCE');

  const notComparable = currencies.length > 1
    ? 'the scenario states more than one currency (' + currencies.join(', ') + '), so no single set of figures is stated for it'
    : null;

  goldens.push({
    scenario: name,
    currency: currencies.length === 1 ? currencies[0] : null,
    notComparable: notComparable,
    expected: notComparable ? null : {
      invoices: invoices.length,
      invoicedMinor: invoicedMinor,
      creditedMinor: creditedMinor,
      claimsCarriedMinor: claimsCarriedMinor,
      receivedMinor: receivedMinor,
      openMinor: openMinor,
      settlements: settlements.length,
      settledMinor: settledMinor,
      paidOutMinor: paidOutMinor
    },
    settlementRows: settlementRows,
    mustFind: [...new Set(must)].sort(),
    mustNotFind: [],
    paymentsWithSplitUnstated: splitUnstated,
    basis: 'plain arithmetic over this scenario\'s own entities: invoiced is the sum of stated invoice gross, credited the sum of stated claim amounts, received the amount of a payment that names exactly one invoice (capped at that invoice), open is invoiced minus credited minus received (a claim is carried and never subtracted, because the package states no rule for how it meets a total), settled the stated settlement total or the sum of its lines, paid out the sum of stated payout amounts'
  });
}
writeFileSync('fixtures/third-party/peer-goldens.json', JSON.stringify({ note: 'Expected financial answer per scenario, authored from each scenario\'s own entities by plain arithmetic, before the engine was run on it. A difference against the engine is a bug in one of the two and is listed, never tuned away.', goldens: goldens }, null, 2) + '\n');
console.log(goldens.map((g) => [g.scenario, g.notComparable ? 'NOT COMPARABLE' : [g.expected.invoices, g.expected.invoicedMinor, g.expected.creditedMinor, g.expected.receivedMinor, g.expected.openMinor, g.expected.settlements, g.expected.settledMinor, g.expected.paidOutMinor].join(' '), g.mustFind.join(',')].join(' | ')).join('\n'));
