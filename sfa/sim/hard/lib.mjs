// Red team data kit. Independent of src/: builds settlement and Fee Preview text from first principles.
// All data is SYNTHETIC. Truth for the base fixture is plain arithmetic (see BASE_TRUTH).
export const COLS = ['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id'];
export const PREVIEW_COLS = ['sku','fnsku','asin','amazon-store','product-name','longest-side','median-side','shortest-side','unit-of-dimension','item-package-weight','unit-of-weight','currency','estimated-fee-total','estimated-referral-fee-per-unit','product-size-tier','expected-fulfillment-fee-per-unit'];
// BASE: SKU HG-A pays 3.10 per unit on 5 orders, then 4.50 on 7 orders (qty 1 each). Overcharge = 7 x 1.40 = 9.80 (USD). HG-B pays a flat 2.00 on 12 orders.
export const BASE_TRUTH = { overcharge: 9.80, unitsAfterStep: 7, oldFee: 3.10, newFee: 4.50 };
const pad = (n) => String(n).padStart(2, '0');
export const day = (i, fmt = 'iso') => { const d = new Date(Date.UTC(2026, 9, 13 + i)); const y = d.getUTCFullYear(), m = pad(d.getUTCMonth() + 1), dd = pad(d.getUTCDate()); return { iso: `${y}-${m}-${dd}`, dot: `${dd}.${m}.${y}`, slash: `${dd}/${m}/${y}`, us: `${m}/${dd}/${y}`, ymdslash: `${y}/${m}/${dd}` }[fmt]; };
export const money = (c, loc = 'dot') => { const neg = c < 0; const a = Math.abs(Math.round(c)); const s = Math.floor(a / 100) + (loc === 'comma' ? ',' : '.') + pad(a % 100); return (neg ? '-' : '') + s; };
const blank = () => Object.fromEntries(COLS.map((c) => [c, '']));
/** Build file models. nFiles settlements (1 or 2). Amounts are integer cents in _c; text amounts are made at serialisation. */
export function gen({ nFiles = 1, store = 'Amazon.com', cur = 'USD', orders = 12, step = 5, fmt = 'iso', loc = 'dot', skuA = 'HG-A', skuB = 'HG-B', newFee = 450, oldFee = 310 } = {}) {
  const files = []; const per = Math.ceil(orders / nFiles);
  for (let f = 0; f < nFiles; f++) {
    const lo = f * per, hi = Math.min(orders, lo + per);
    const rows = [];
    for (let i = lo; i < hi; i++) {
      const oid = `HG-ORD-${pad(i + 1)}`;
      for (const [sku, fee] of [[skuA, i < step ? oldFee : newFee], [skuB, 200]]) {
        const common = { 'settlement-id': `HG-SET-${f + 1}`, currency: cur, 'transaction-type': 'Order', 'order-id': oid, 'shipment-id': `HG-SH-${pad(i + 1)}`, 'marketplace-name': store, 'fulfillment-id': 'AFN', 'posted-date': day(i, fmt), 'posted-date-time': day(i, 'iso') + 'T10:00:00+00:00', 'order-item-code': `${oid}-${sku === skuA ? 'A' : 'B'}`, sku, 'quantity-purchased': '1' };
        rows.push({ ...blank(), ...common, 'amount-type': 'ItemPrice', 'amount-description': 'Principal', _c: 1999 });
        rows.push({ ...blank(), ...common, 'amount-type': 'ItemFees', 'amount-description': 'Commission', _c: -300 });
        rows.push({ ...blank(), ...common, 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', _c: -fee });
      }
    }
    files.push({ f, loc, fmt, cur, summary: { 'settlement-id': `HG-SET-${f + 1}`, 'settlement-start-date': day(lo, fmt), 'settlement-end-date': day(hi - 1, fmt), 'deposit-date': day(hi, fmt), currency: cur }, rows });
  }
  const preview = { rows: [{ sku: skuA, 'amazon-store': store, currency: cur, _fee: oldFee, price: '19.99' }, { sku: skuB, 'amazon-store': store, currency: cur, _fee: 200, price: '19.99' }], loc };
  return { files, preview };
}
const cell = (v) => String(v);
export function fileText(file, o = {}) {
  const loc = o.loc ?? file.loc; const cols = o.cols ?? COLS; const eol = o.eol ?? '\n'; const sep = o.sep ?? '\t';
  const sum = file.rows.reduce((a, r) => a + (r._skip ? 0 : r._c ?? 0), 0);
  const s = { ...blank(), ...file.summary, 'total-amount': o.total ?? money(sum, loc) };
  const toLine = (r) => cols.map((c) => (c === 'amount' && r._c !== undefined && r.amount === '' ? money(r._c, loc) : cell(r[c] ?? ''))).join(sep);
  let lines = [cols.join(sep), toLine(s), ...file.rows.map(toLine)];
  let t = lines.join(eol) + (o.noFinalEol ? '' : eol);
  if (o.bom) t = '\ufeff' + t;
  return t;
}
export function previewText(p, o = {}) {
  const loc = o.loc ?? p.loc ?? 'dot'; const eol = o.eol ?? '\n';
  const m = (c) => money(c, loc);
  const L = [PREVIEW_COLS.join('\t')];
  for (const r of p.rows) L.push([r.sku, 'X' + r.sku, 'B' + r.sku, r['amazon-store'], 'Synthetic item', '24.0', '16.0', '6.0', 'centimeters', '0.40', 'kilograms', r.currency, '', '', 'Standard', m(r._fee)].map((v, i) => (i === 15 ? m(r._fee) : v)).join('\t'));
  return L.join(eol) + eol;
}
export const clone = (x) => JSON.parse(JSON.stringify(x));
/** Render a whole case input {files:[text], preview:text} from a model. */
export function render(model, o = {}) { return { files: model.files.map((f) => ({ text: fileText(f, o.file ?? {}) })), preview: o.noPreview ? undefined : { text: previewText(model.preview, o.preview ?? {}) } }; }
