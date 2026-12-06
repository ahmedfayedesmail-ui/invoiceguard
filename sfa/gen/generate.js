// SYNTHETIC settlement + Fee Preview generator with an independent fault ledger.
// Does not import anything from ../src. The ledger is computed from this file's own variables
// (integer cents), never from engine output. Every generated file is synthetic and says so in its SKUs and ids.
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const pad = (n, w = 2) => String(n).padStart(w, '0');
const dayStr = (base, d) => { const t = new Date(base + d * 86400000); return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()); };
const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];

/**
 * opts: seed, skus, days, startDate 'YYYY-MM-DD', currency, locale 'dot'|'comma', dateFormat 'iso'|'dotted',
 * feeRowQty (true: fee rows carry quantity-purchased; false: only item rows do), periodDays, faults[], refundRate, previewFresh,
 * bom, crlf, ordersPerDay
 */
export function generate(opts = {}) {
  const o = { seed: 1, skus: 6, days: 56, startDate: '2026-09-01', currency: 'EUR', locale: 'dot', dateFormat: 'iso', feeRowQty: true, periodDays: 14, faults: [], refundRate: 0.05, previewFresh: true, bom: false, crlf: false, ordersPerDay: 0.9, marketplace: 'Amazon.es (SYNTHETIC)', ...opts };
  const R = rng(o.seed); const base = Date.parse(o.startDate + 'T00:00:00Z');
  const prices = [1299, 1999, 2450, 3990, 5900, 8900]; const fees = [310, 395, 428, 515, 672, 837]; // cents
  const sku = [], cfg = {};
  for (let i = 0; i < o.skus; i++) { const s = `SYN-SKU-${pad(i + 1, 3)}`; sku.push(s); cfg[s] = { price: prices[i % prices.length] + (i >= prices.length ? 100 * i : 0), fee: fees[i % fees.length] + (i >= fees.length ? 7 * i : 0), rate: o.baseRate ?? 15, priceFn: null, feeFn: null, rateFn: null }; }
  const F = o.faults;
  for (const f of F) {
    if (f.kind === 'fee_step') { const c = cfg[f.sku]; const b = c.fee; c.feeFn = (d) => (d >= f.day && (f.untilDay == null || d < f.untilDay) ? f.newFee : b); }
    if (f.kind === 'referral_step') { const c = cfg[f.sku]; c.rateFn = (d) => (d >= f.day ? f.rate : c.rate); }
    if (f.kind === 'legit_band') { const c = cfg[f.sku]; const p0 = c.price; c.priceFn = (d) => (d >= f.day ? f.newPrice : p0); c.rateFn = (d) => (d >= f.day ? f.rate : c.rate); }
  }
  const ledger = []; const lines = []; // lines[file] = array of row-arrays
  const periods = Math.ceil(o.days / o.periodDays);
  const files = Array.from({ length: periods }, () => []);
  const rowsOf = (d) => files[Math.min(periods - 1, Math.floor(d / o.periodDays))];
  let orderNo = 0; const fmtAmt = (c) => { const neg = c < 0; const a = Math.abs(c); const s = Math.floor(a / 100) + (o.locale === 'comma' ? ',' : '.') + pad(a % 100); return (neg ? '-' : '') + s; };
  const fmtDay = (d) => { const s = dayStr(base, d); return o.dateFormat === 'dotted' ? s.slice(8) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : s; };
  const global = F.find((f) => f.kind === 'global_step');
  const sur = F.find((f) => f.kind === 'surcharge');
  const faultRows = {}; // fault index -> [{file,line}] filled after assembly via row tags
  const push = (d, cells, tag) => { const arr = rowsOf(d); arr.push({ cells, tag }); };
  const facts = {}; // per fault accumulators (cents)
  const feeRowDays = {}, pricedDays = {};
  for (let d = 0; d < o.days; d++) {
    for (const s of sku) {
      const c = cfg[s]; const n = (() => { let k = 0; const lam = o.ordersPerDay; let p = Math.exp(-lam), cum = p, u = R(); while (u > cum && k < 6) { k++; p *= lam / k; cum += p; } return k; })();
      for (let i = 0; i < n; i++) {
        orderNo++; const oid = `SYN-${pad(Math.floor(orderNo / 1e4), 3)}-${String(orderNo).padStart(7, '0')}`; const oic = 'OIC' + String(orderNo).padStart(8, '0'); const q = 1 + Math.floor(R() * 3);
        const price = c.priceFn ? c.priceFn(d) : c.price; let fee = c.feeFn ? c.feeFn(d) : c.fee; const rate = c.rateFn ? c.rateFn(d) : c.rate;
        const fee0 = fee;
        if (o.noise) { const u = R(); if (u < o.noise.alt) fee = Math.round(fee * 1.3); else if (u < o.noise.alt + 0.3) fee += R() < 0.5 ? 1 : -1; }
        let baseFee = c.fee; if (global && d >= global.day) { fee = Math.round(c.fee * (1 + global.pct / 100)); baseFee = fee; }
        const comm = Math.round(price * q * rate / 100); const refunded = R() < o.refundRate;
        const dayS = fmtDay(d);
        const row = (type, atype, desc, amt, extra = {}) => { const cells = Object.fromEntries(COLS.map((k) => [k, ''])); Object.assign(cells, { 'transaction-type': type, 'order-id': oid, 'marketplace-name': o.marketplace, 'amount-type': atype, 'amount-description': desc, amount: fmtAmt(amt), 'fulfillment-id': 'AFN', 'posted-date': dayS, 'posted-date-time': o.dateFormat === 'iso' ? dayS + 'T10:00:00+00:00' : dayS + ' 10:00:00', 'order-item-code': oic, sku: s, 'shipment-id': 'SYN-SHIP-' + orderNo, ...extra }); return cells; };
        (pricedDays[s] = pricedDays[s] || []).push(d); push(d, row('Order', 'ItemPrice', 'Principal', price * q, { 'quantity-purchased': String(q) }), null);
        push(d, row('Order', 'ItemFees', 'Commission', -comm, o.feeRowQty ? { 'quantity-purchased': String(q) } : {}), (c.rateFn && rate !== c.rate && F.some((f) => f.kind === 'referral_step' && f.sku === s)) ? { kind: 'referral_step', sku: s, cents: comm - Math.round(price * q * c.rate / 100), units: q, day: d } : null);
        const feeTag = (c.feeFn && fee0 !== c.fee && F.some((f) => f.kind === 'fee_step' && f.sku === s)) ? { kind: 'fee_step', sku: s, cents: refunded ? 0 : (fee0 - c.fee) * q, grossCents: (fee0 - c.fee) * q, units: q, day: d } : null;
        (feeRowDays[s] = feeRowDays[s] || []).push(d); push(d, row('Order', 'ItemFees', 'FBAPerUnitFulfillmentFee', -fee * q, o.feeRowQty ? { 'quantity-purchased': String(q) } : {}), feeTag);
        if (o.promo && orderNo % 5 === 0) push(d, row('Order', 'Promotion', 'Promotion', -Math.round(price * q * 0.1), {}), null);
        if (global && d >= global.day) { /* global step rows are tagged 'global' for the ledger */ rowsOf(d)[rowsOf(d).length - 1].tag = { kind: 'global', sku: s, cents: refunded ? 0 : (fee - c.fee) * q, units: q, day: d }; }
        if (sur && d >= sur.day) { const exp = Math.round(fee * q * sur.inputRatePct / 100), got = Math.round(fee * q * sur.chargedRatePct / 100); push(d, row('Order', 'ItemFees', sur.desc || 'FuelAndLogisticsSurcharge', -got, o.feeRowQty ? { 'quantity-purchased': String(q) } : {}), got !== exp ? { kind: 'surcharge', sku: s, cents: got - exp, units: q, day: d } : null); }
        if (F.some((f) => f.kind === 'dup_line' && f.sku === s && f.day === d) && i === 0) { const dupCells = row('Order', 'ItemFees', 'FBAPerUnitFulfillmentFee', -fee * q, o.feeRowQty ? { 'quantity-purchased': String(q) } : {}); push(d, dupCells, { kind: 'dup_line', sku: s, cents: fee * q, units: q, day: d, dupRef: true }); }
        if (refunded) { push(d, row('Refund', 'ItemPrice', 'Principal', -price * q, { 'quantity-purchased': String(q), 'adjustment-id': 'SYN-ADJ-' + orderNo }), null); push(d, row('Refund', 'ItemFees', 'Commission', Math.round(comm * 0.8), {}), null); push(d, row('Refund', 'ItemFees', 'FBAPerUnitFulfillmentFee', fee * q, {}), null); }
      }
    }
    for (const f of F) if (f.kind === 'other_lump' && f.day === d) { const cells = Object.fromEntries(COLS.map((k) => [k, ''])); Object.assign(cells, { 'transaction-type': 'other-transaction', 'amount-type': 'other-transaction', 'amount-description': f.desc || 'Miscellaneous adjustment', amount: fmtAmt(-f.cents), 'posted-date': fmtDay(d), 'posted-date-time': o.dateFormat === 'iso' ? fmtDay(d) + 'T09:00:00+00:00' : fmtDay(d) + ' 09:00:00', 'marketplace-name': o.marketplace }); push(d, cells, { kind: 'other_lump', cents: f.cents, units: 0, day: d }); }
  }
  // assemble files
  const out = [];
  files.forEach((arr, fi) => {
    const sid = (o.idPrefix ?? 'SYN-SET-') + (100000 + fi); const start = fi * o.periodDays; const end = Math.min(o.days, start + o.periodDays) - 1;
    const total = arr.reduce((a, r) => a + Math.round(parseFloat(r.cells.amount.replace(',', '.')) * 100), 0);
    const head = COLS.join('\t'); const sumCells = Object.fromEntries(COLS.map((k) => [k, ''])); Object.assign(sumCells, { 'settlement-id': sid, 'settlement-start-date': fmtDay(start), 'settlement-end-date': fmtDay(end), 'deposit-date': fmtDay(end + 1), 'total-amount': fmtAmt(total), currency: o.currency });
    const body = [COLS.map((k) => sumCells[k]).join('\t')]; const lineOf = [];
    arr.forEach((r) => { r.cells['settlement-id'] = sid; r.cells.currency = o.currency; body.push(COLS.map((k) => r.cells[k]).join('\t')); lineOf.push({ line: body.length + 1, tag: r.tag }); });
    out.push({ text: (o.bom ? '\uFEFF' : '') + [head, ...body].join(o.crlf ? '\r\n' : '\n') + (o.crlf ? '\r\n' : '\n'), lineOf });
  });
  // independent ledger
  const mk = (kind, sk) => ({ kind, sku: sk, rows: [], cents: 0, units: 0, firstDay: null, ref: [] });
  const buckets = new Map();
  out.forEach((f, fi) => f.lineOf.forEach(({ line, tag }) => { if (!tag) return; const key = tag.kind + '|' + (tag.kind === 'other_lump' ? tag.day : tag.kind === 'global' ? '*' : tag.sku); if (!buckets.has(key)) buckets.set(key, mk(tag.kind, tag.sku ?? null)); const b = buckets.get(key); b.rows.push({ file: fi, line }); b.cents += tag.cents; b.units += tag.units; const dd = dayStr(base, tag.day); if (!b.firstDay || dd < b.firstDay) b.firstDay = dd; if (tag.kind === 'global') { b.skuSet = b.skuSet || new Set(); b.skuSet.add(tag.sku); } }));
  for (const b of buckets.values()) { b.money = b.cents / 100; b.rowCount = b.rows.length; b.skus = b.skuSet ? [...b.skuSet] : undefined; delete b.skuSet; b.currency = o.currency; b.detectableBy = { fee_step: o.previewFresh ? ['D1', 'D4'] : ['D1'], referral_step: ['D5'], global: ['D2'], surcharge: ['D6'], other_lump: ['D7'], dup_line: ['D8'] }[b.kind]; b.id = b.kind + ':' + (b.sku ?? '*') + ':' + b.firstDay; ledger.push(b); }
  for (const b of ledger) { if (b.kind === 'fee_step') { const f = F.find((x) => x.kind === 'fee_step' && x.sku === b.sku); const c = cfg[b.sku]; b.pct = (f.newFee - c.fee) / c.fee * 100; b.deltaAbs = (f.newFee - c.fee) / 100; b.baseRows = (feeRowDays[b.sku] || []).filter((dd) => dd < f.day).length; b.detectableBy = o.previewFresh && b.pct >= 5 && b.deltaAbs >= 0.10 ? ['D1', 'D4'] : ['D1']; } if (b.kind === 'referral_step') { const f = F.find((x) => x.kind === 'referral_step' && x.sku === b.sku); b.ratePts = f.rate - cfg[b.sku].rate; b.baseRows = (pricedDays[b.sku] || []).filter((dd) => dd < f.day).length; } }
  // Fee Preview + declared dimensions
  const dim = {}; sku.forEach((s, i) => { dim[s] = { l: 24 + i, m: 16 + i, h: 6 + (i % 3), kg: 0.4 + i * 0.1 }; });
  const dimFaults = F.filter((f) => f.kind === 'dim_inflate');
  const prevHead = ['sku', 'fnsku', 'asin', 'amazon-store', 'your-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-referral-fee-per-unit', 'product-size-weight-band', 'expected-domestic-fulfilment-fee-per-unit', 'has-local-inventory'];
  const prevRows = sku.map((s) => { const c = cfg[s]; const df = dimFaults.find((f) => f.sku === s); const dd = dim[s]; const fl = df ? dd.l * df.factor : dd.l, fm = df ? dd.m * df.factor : dd.m, fh = df ? dd.h * df.factor : dd.h, fw = df ? dd.kg * df.factor : dd.kg; const stepF = F.find((f) => f.kind === 'fee_step' && f.sku === s); const exp = global ? Math.round(c.fee * (1 + global.pct / 100)) : c.fee; return [s, 'X' + s, 'B' + s, String(o.marketplace).replace(/ \(.*\)$/, ''), fmtAmt(c.price), fl.toFixed(1), fm.toFixed(1), fh.toFixed(1), 'centimeters', fw.toFixed(2), 'kilograms', o.currency, fmtAmt(Math.round(c.price * 0.15)), 'SYN-BAND', fmtAmt(exp), 'N'].join('\t'); });
  for (const df of dimFaults) { const dd = dim[df.sku]; ledger.push({ factor: df.factor, id: 'dim_inflate:' + df.sku, kind: 'dim_inflate', sku: df.sku, money: null, rows: [], detectableBy: ['D3'], currency: o.currency, firstDay: null }); }
  const declared = sku.map((s) => ({ sku: s, longest: dim[s].l, median: dim[s].m, shortest: dim[s].h, dimUnit: 'cm', weight: dim[s].kg, weightUnit: 'kg' }));
  return { files: out.map((f) => f.text), feePreview: o.previewFresh ? [prevHead.join('\t'), ...prevRows].join('\n') + '\n' : null, declared, ledger, opts: o, synthetic: true, skus: sku, cfg: Object.fromEntries(sku.map((s) => [s, { price: cfg[s].price, fee: cfg[s].fee }])) };
}
