// Net revenue per order, built on the settlement parser's own output (sfa/src/ingest/settlement.js).
//
// For each order: what the buyer paid, minus referral commission, minus FBA and other fulfilment fees,
// plus or minus refunds, minus promotion and tax withheld, plus anything else the settlement puts on
// that order. Account-level fees with no order (subscription, storage, advertising) are kept apart,
// because they are costs of the account and not of an order.
//
// The residual is what is left of the settlement total once every order and every account-level fee is
// accounted for. A residual that is not zero means the settlement holds money this calculation cannot
// place, and that is reported rather than folded into a total. `reconciles` is true only when the
// residual is zero and no row had to be skipped.
//
// Pure: same input, same output. No I/O, no clock, no environment.
//
// Conventions (README.md lists them for the owner to confirm):
//   - The parser gives amounts as numbers in major units. They are turned back into whole minor units
//     through their decimal text, and a value that does not land on a whole minor unit is an issue,
//     never a rounded amount.
//   - Shipping and gift-wrap charged to the buyer count as money the buyer paid (with the principal).
//   - Tax the marketplace withheld is kept in its own bucket: it passes through the seller and is not
//     revenue, but it is part of the settlement total and must be accounted for.
//   - An amount name we do not recognise is kept in "other" and reported, never dropped and never
//     guessed into a fee bucket.

import { normaliseCurrency, formatMinor, parseMinor, MoneyError } from './money.js';

export const RULES = {
  net: { id: 'FIN-NET-01', version: '1', source: 'sfa/process/finance/README.md' },
  classify: { id: 'FIN-NET-02', version: '1', source: 'sfa/process/finance/README.md' },
  unknown: { id: 'FIN-NET-03', version: '1', source: 'sfa/process/finance/README.md' },
};

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Our reading of the amount names seen in settlement reports. Not a published list: a name that is not
// here is reported as unknown and kept in "other", which is why the list may be incomplete without
// anything being lost.
const ADMIN_NAMES = new Set([
  'cost of advertising', 'subscription', 'subscription fee', 'fba inventory storage fee', 'fba long term storage fee',
  'storage renewal billing', 'disposalcomplete', 'removal order disposal / return fee', 'manual processing fee',
  'inbound transportation fee', 'fba inbound placement service fee', 'fbainboundtransportationfee', 'lightningdeal fee special',
  'coupon participation fee', 'coupon clip fee', 'current reserve amount', 'previous reserve amount balance',
  'failed disbursement', 'amazon capital services', 'non-subscription fee adjustment', 'nonsubscriptionfeeadj',
]);
const KNOWN_OTHER = new Set([
  'adjustment', 'balance adjustment', 'balanceadjustment', 'goodwill', 'compensated_clawback', 'cs_error_items',
  'fba inventory reimbursement - customer return', 'free_replacement_refund_items', 'incorrect_fees_items',
  'incorrect_fees_non_itemized', 'missing_from_inbound', 'missing_from_inbound_clawback', 'multichannel_order_damaged',
  'multichannel_order_late', 'multichannel_order_lost', 'refund reimbursal', 'refund_retrocharge', 'order_retrocharge',
  'giftwrapchargeback', 'additional other expenses', 'merchant bad debt', 'liquidations', 'lowinventorylevelfee',
]);

/** Parser amount (major units, a number) -> whole minor units through its decimal text. */
export function minorFromMajorNumber(value, currency) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new MoneyError('AMOUNT_UNREADABLE', 'The amount is not a finite number.');
  const text = String(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) throw new MoneyError('AMOUNT_UNREADABLE', 'The amount ' + text + ' is not a plain decimal.');
  return parseMinor(text, currency);
}

/**
 * classifyRow({ type, amountType, desc }) -> { bucket, known }
 * buckets: principal | commission | fulfilment | refund | promotion | tax | admin | other
 */
export function classifyRow(row) {
  const type = norm(row?.type);
  const amountType = norm(row?.amountType);
  const desc = norm(row?.desc);
  if (type === 'refund' || type === 'refund_retrocharge' || desc.includes('refund') || desc.includes('return')) return { bucket: 'refund', known: true };
  if (ADMIN_NAMES.has(desc) || ADMIN_NAMES.has(desc.replace(/\s+/g, ''))) return { bucket: 'admin', known: true };
  if (amountType === 'itemwithheldtax' || desc.includes('tax')) return { bucket: 'tax', known: true };
  if (amountType === 'promotion' || desc.includes('promotion')) return { bucket: 'promotion', known: true };
  if (desc === 'commission' || desc === 'refundcommission' || desc === 'digital services fee') return { bucket: 'commission', known: true };
  if (desc === 'marketplacefacilitatorvat-principal' || desc === 'marketplacefacilitatorvat-shipping') return { bucket: 'tax', known: true };
  if (desc.startsWith('fba') || desc.includes('fulfillment') || desc.includes('fulfilment') || amountType === 'shipment-fees' || amountType === 'fbafees') return { bucket: 'fulfilment', known: true };
  if (desc === 'principal' || desc === 'shipping' || desc === 'giftwrap' || desc === 'giftwraptax') return { bucket: 'principal', known: true };
  if (amountType === 'fba inventory reimbursement' || KNOWN_OTHER.has(desc) || KNOWN_OTHER.has(desc.replace(/\s+/g, ''))) return { bucket: 'other', known: true };
  return { bucket: 'other', known: false };
}

const BUCKETS = ['principal', 'commission', 'fulfilment', 'refund', 'promotion', 'tax', 'other'];

const rowRef = (row, index) => ({ file: row.fileName || 'settlement ' + (Number.isInteger(row.file) ? row.file + 1 : 1), line: Number.isInteger(row.line) ? row.line : index + 1, excerpt: [row.type, row.orderId || 'no order', row.amountType + ' / ' + row.desc, String(row.amount)].join(' | ') });

/**
 * computeNetRevenue(parsedSettlements) -> { total, byOrder, residual, reconciles, issues, admin }
 * parsedSettlements: one parseSettlement() result, or a list of them.
 */
export function computeNetRevenue(parsedSettlements) {
  const inputs = Array.isArray(parsedSettlements) ? parsedSettlements : [parsedSettlements];
  const issues = [];
  const orders = new Map();
  const adminByCurrency = new Map();
  const totalsByCurrency = new Map();
  const residualByCurrency = new Map();
  let skippedRows = 0;

  const issue = (code, message, rows, extra = {}) => issues.push({ code, message, rows, ...extra });

  if (inputs.length === 0 || inputs.every((p) => p == null)) {
    issue('NO_SETTLEMENT', 'No settlement was given, so there is no net revenue to calculate.', []);
    skippedRows++;
    return finish();
  }

  inputs.forEach((parsed, fileIndex) => {
    if (!parsed || parsed.ok !== true || !Array.isArray(parsed.rows)) {
      skippedRows++;
      issue('FILE_NOT_READ', 'A settlement file could not be read, so its money is not in any total: ' + String(parsed?.message ?? 'no readable rows'), [{ file: 'settlement ' + (fileIndex + 1), line: 0, excerpt: String(parsed?.error ?? 'not read') }]);
      return;
    }
    parsed.rows.forEach((row, i) => {
      const ref = rowRef(row, i);
      let currency;
      try { currency = normaliseCurrency(row.currency); }
      catch (e) {
        skippedRows++;
        issue('ROW_WITHOUT_CURRENCY', 'A settlement row has no usable currency, so its money is not in any total.', [ref]);
        return;
      }
      let amountMinor;
      try { amountMinor = minorFromMajorNumber(row.amount, currency); }
      catch (e) {
        skippedRows++;
        issue('AMOUNT_UNREADABLE', 'A settlement row carries an amount that is not a whole number of ' + currency + ' minor units, so it is not counted: ' + e.message, [ref]);
        return;
      }
      const { bucket, known } = classifyRow(row);
      if (!known) {
        issue('UNKNOWN_AMOUNT_NAME', 'A settlement row uses an amount name this check does not recognise. It is kept and counted in "other", never guessed into a fee.', [ref], { amount: formatMinor(amountMinor, currency), currency });
      }
      totalsByCurrency.set(currency, (totalsByCurrency.get(currency) ?? 0) + amountMinor);

      if (!row.orderId) {
        if (bucket === 'admin') { adminByCurrency.set(currency, (adminByCurrency.get(currency) ?? 0) + amountMinor); return; }
        residualByCurrency.set(currency, (residualByCurrency.get(currency) ?? 0) + amountMinor);
        issue('ROW_WITHOUT_ORDER', 'A settlement row belongs to no order and is not a fee of the account, so it stays outside every order and shows up as residual money.', [ref], { amount: formatMinor(amountMinor, currency), currency });
        return;
      }
      const key = currency + '|' + row.orderId;
      let o = orders.get(key);
      if (!o) {
        o = { orderId: String(row.orderId), currency, principal: 0, commission: 0, fulfilment: 0, refund: 0, promotion: 0, tax: 0, other: 0, net: 0, rows: [] };
        orders.set(key, o);
      }
      o[bucket] += amountMinor;
      o.net += amountMinor;
      o.rows.push({ file: ref.file, line: ref.line });
    });
  });

  const byOrder = [...orders.values()]
    .map((o) => {
      const out = { orderId: o.orderId, currency: o.currency, net: formatMinor(o.net, o.currency) };
      for (const b of BUCKETS) out[b] = formatMinor(o[b], o.currency);
      out.rows = o.rows;
      return out;
    })
    .sort((a, b) => (a.orderId < b.orderId ? -1 : a.orderId > b.orderId ? 1 : 0));

  const admin = {};
  for (const [c, v] of [...adminByCurrency].sort()) admin[c] = formatMinor(v, c);

  function finish() {
    const currencies = [...totalsByCurrency.keys()].sort();
    const residualCurrencies = [...residualByCurrency.keys()].sort();
    let total;
    let residual;
    if (currencies.length === 0) { total = { amount: null, currency: null, byCurrency: {} }; residual = { amount: null, currency: null, byCurrency: {} }; }
    else if (currencies.length === 1) { const c = currencies[0]; total = { amount: formatMinor(totalsByCurrency.get(c), c), currency: c }; residual = { amount: formatMinor(residualByCurrency.get(c) ?? 0, c), currency: c }; }
    else {
      total = { amount: null, currency: null, byCurrency: Object.fromEntries(currencies.map((c) => [c, formatMinor(totalsByCurrency.get(c), c)])) };
      residual = { amount: null, currency: null, byCurrency: Object.fromEntries(residualCurrencies.map((c) => [c, formatMinor(residualByCurrency.get(c), c)])) };
      issue('MIXED_CURRENCIES', 'The settlement files are in more than one currency. They are reported side by side and never added together, because no exchange rate is applied.', []);
    }
    const residualZero = [...residualByCurrency.values()].every((v) => v === 0);
    return {
      total, byOrder, residual, admin,
      reconciles: residualZero && skippedRows === 0,
      issues,
    };
  }

  return finish();
}
