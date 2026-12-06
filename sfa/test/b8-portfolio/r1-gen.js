// R1 (independent reviewer): fresh SYNTHETIC generator for the cross-period re-post check. Own PRNG, own seed, nothing shared with
// bench/heldout. Rows have the shape parseSettlement().rows gives. mode 'clean' plants NO re-post; mode 'plant' plants a known set
// and returns the expected groups and exact expected excess (BigInt minor units, computed here, not by the product).
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const CURS = [['EUR', 'Amazon.de', 2], ['GBP', 'Amazon.co.uk', 2], ['JPY', 'Amazon.co.jp', 0], ['EUR', 'Amazon.fr', 2], ['SEK', 'Amazon.se', 2]];
const minorOf = (v, e) => BigInt(Math.round(Math.abs(v) * 10 ** e));

export function genClient(seed, idx, { mode = 'clean', ambiguous = false } = {}) {
  const R = rng(seed * 100003 + idx * 7919 + 13);
  const ri = (a, b) => a + Math.floor(R() * (b - a + 1)); const pick = (a) => a[Math.floor(R() * a.length)];
  const [cur, market, exp] = pick(CURS);
  const nP = ri(3, 5); let ord = 0, ln = 0;
  const periods = Array.from({ length: nP }, (_, i) => ({ periodId: `C${idx}-p${i + 1}`, order: i, market, rows: [], snapshot: 'full', report: { ok: true, findings: [] } }));
  const amt = (lo, hi) => { const m = ri(lo, hi); return -(exp ? m / 100 : m); };
  const row = (p, o) => ({ file: 0, line: ++ln, day: `2026-0${p + 1}-${String(ri(1, 28)).padStart(2, '0')}`, type: 'Order', marketplace: market, currency: cur, qty: ri(1, 3), ...o });
  const lines = (p, orderId, item, ship, sku, fee) => [
    row(p, { orderId, orderItemCode: item, shipmentId: ship, sku, amountType: 'ItemPrice', desc: 'Principal', amount: -fee * 5 * -1 }),
    row(p, { orderId, orderItemCode: item, shipmentId: ship, sku, amountType: 'ItemFees', desc: 'Commission', amount: -Math.abs(fee) * 0.15 }),
    row(p, { orderId, orderItemCode: item, shipmentId: ship, sku, amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: fee }),
  ].map((r) => ({ ...r, amount: exp ? Math.round(r.amount * 100) / 100 : Math.round(r.amount) }));
  const fee = () => amt(exp ? 150 : 90, exp ? 900 : 600);
  const sharedSku = `SKU-${idx}-REP`; // same SKU, same fee, many different orders (legitimate)
  const orders = [];
  for (let p = 0; p < nP; p++) {
    for (let k = 0; k < ri(6, 14); k++) {
      const oid = `${ri(100, 999)}-${String(++ord).padStart(7, '0')}-${ri(1000000, 9999999)}`;
      const f = k % 3 === 0 ? -(exp ? 3.95 : 410) : fee();
      const rs = lines(p, oid, `I${ord}`, `SH${ord}`, k % 2 ? sharedSku : `SKU-${idx}-${k}`, f);
      periods[p].rows.push(...rs); orders.push({ oid, p, rs, f });
    }
    // account-level lines without order id repeat legitimately across periods
    periods[p].rows.push(row(p, { type: 'ServiceFee', orderId: '', orderItemCode: '', shipmentId: '', sku: '', amountType: 'Other', desc: 'Subscription', amount: exp ? -39.99 : -4900 }));
    // legit same-period duplicates (the per-period audit's job, never a cross-period re-post)
    if (R() < 0.3) { const x = periods[p].rows[ri(0, periods[p].rows.length - 2)]; if (x.orderId) periods[p].rows.push({ ...x, line: ++ln }); }
  }
  // legit cross-period shapes: partial shipment (same order, new shipment + item code), refund of an earlier charge, fee reversal
  for (const o of orders.filter((x) => x.p < nP - 1 && R() < 0.35)) {
    const q = o.p + 1; const kind = pick(['partial', 'refund', 'reversal', 'changedfee']);
    if (kind === 'partial') periods[q].rows.push(...lines(q, o.oid, `I${o.oid}-b`, `SH${o.oid}-b`, o.rs[0].sku, o.f));
    else if (kind === 'refund') periods[q].rows.push(...o.rs.map((r) => ({ ...r, type: 'Refund', amount: -r.amount, line: ++ln, day: `2026-0${q + 1}-10` })));
    else if (kind === 'reversal') periods[q].rows.push({ ...o.rs[2], amount: -o.rs[2].amount, desc: 'FBAPerUnitFulfillmentFee', type: 'Order', line: ++ln, day: `2026-0${q + 1}-11` });
    else periods[q].rows.push({ ...o.rs[2], amount: o.rs[2].amount * 1.5 + (exp ? -0.01 : -1), line: ++ln, day: `2026-0${q + 1}-12` });
  }
  let ambOrder = null;
  if (ambiguous) { // hard case: a split order whose later shipment row has a blank shipment id and blank item code, same fee. Not counted as a clean case.
    const o = orders.find((x) => x.p < nP - 1); if (o) { ambOrder = o; periods[0].rows = periods[0].rows.map((r) => (r.orderId === o.oid ? { ...r, shipmentId: '', orderItemCode: '' } : r)); periods[o.p + 1].rows.push(...o.rs.map((r) => ({ ...r, shipmentId: '', orderItemCode: '', line: ++ln }))); periods[o.p].rows = periods[o.p].rows.map((r) => (r.orderId === o.oid ? { ...r, shipmentId: '', orderItemCode: '' } : r)); }
  }
  const expected = [];
  if (mode === 'plant') {
    const shapes = ['one', 'two', 'subset', 'same_day'];
    // the ambiguous order's stable identity is destroyed above, so a planted re-post on it could never group: never pick it
    const cands = orders.filter((x) => x.p < nP - 1 && x !== ambOrder); const picks = [];
    for (let s = 0; s < Math.min(3, cands.length); s++) picks.push(cands.splice(ri(0, cands.length - 1), 1)[0]);
    picks.forEach((o, s) => {
      const shape = shapes[(idx + s) % shapes.length];
      const targets = shape === 'two' && o.p + 2 < nP ? [o.p + 1, o.p + 2] : [o.p + 1];
      const use = shape === 'subset' ? [o.rs[2]] : o.rs;
      for (const r of use) {
        for (const q of targets) periods[q].rows.push({ ...r, line: ++ln, day: shape === 'same_day' ? r.day : `2026-0${q + 1}-20` });
        expected.push({ clientId: `C${idx}`, orderId: r.orderId, amountType: r.amountType, desc: r.desc, repeats: targets.length, excess: minorOf(r.amount, exp) * BigInt(targets.length), currency: cur });
      }
    });
  }
  return { client: { clientId: `C${idx}`, label: `Fresh ${idx}`, market, periods }, expected, cur };
}
