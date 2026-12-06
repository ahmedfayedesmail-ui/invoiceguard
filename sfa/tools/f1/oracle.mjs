// F1 financial-logic oracle (Financial Logic level, SYNTHETIC data only).
// Recomputes every money figure the engine emits from the raw settlement text, in exact integers.
// It imports NOTHING from src/ (the product is only called by run-corpus.mjs, which compares). Written from the
// documented formulas, not from the engine code path: parsing, cents, reversal pool, medians, rounding are all its own.
//
// Units: amounts are integer minor units (cents). Per-unit money is kept as exact integer "micro" = cents*10000/ q handled
// as a fraction: q*(unit-base) = fee - q*base, which is exact integer arithmetic when base is an integer count of 1e-4 units.

export function splitLines(text) { const t = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text; const l = t.split(/\r?\n/); if (l.length && l[l.length - 1] === '') l.pop(); return l; }

/** Locale-tolerant decimal -> integer cents (exponent 2) with HALF-UP-AWAY rounding on the decimal string, no floats. */
export function cents(s, exp = 2) {
  let t = String(s ?? '').trim(); if (t === '') return null;
  let neg = false; if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); } else if (t.startsWith('+')) t = t.slice(1);
  t = t.replace(/\s/g, '');
  const lastC = t.lastIndexOf(','), lastD = t.lastIndexOf('.');
  if (lastC >= 0 && lastD >= 0) { if (lastC > lastD) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, ''); }
  else if (lastC >= 0) t = t.replace(',', '.');
  if (!/^\d*\.?\d*$/.test(t) || t === '' || t === '.') return null;
  let [i, f = ''] = t.split('.'); i = i || '0';
  let v = BigInt(i) * 10n ** BigInt(exp) + BigInt((f + '0'.repeat(exp)).slice(0, exp) || '0');
  if (f.length > exp && f[exp] >= '5') v += 1n;
  const n = Number(v); return neg ? -n : n;
}
export function isoDay(s) { if (!s) return null; let m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s); if (m) return `${m[3]}-${m[2]}-${m[1]}`; m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return m ? m[0].slice(0, 10) : null; }

/** Parse one settlement TSV to rows keyed by header, with 1-based file line. */
export function parseSettlement(text) {
  const lines = splitLines(text); const header = lines[0].split('\t'); const rows = [];
  for (let i = 1; i < lines.length; i++) { const c = lines[i].split('\t'); const o = { line: i + 1 }; header.forEach((h, j) => { o[h] = c[j] ?? ''; }); o.cents = cents(o.amount); o.day = isoDay(o['posted-date']); o.q = Number.parseInt(o['quantity-purchased'], 10) || null; rows.push(o); }
  return rows;
}

const key = (r) => [r['order-id'], r['order-item-code'], r.sku, r['amount-description'], r.currency].join('|');
const isFba = (r) => r['amount-type'] === 'ItemFees' && /^FBAPerUnitFulfil+mentFee$/.test(r['amount-description'].replace(/\s/g, ''));
const isReversalType = (r) => /refund|reversal/i.test(r['transaction-type']);

/** Per-order-line reversal pool (positive FBA fee lines, same order/item/sku/description/currency), consumed in file order. Own re-derivation. */
export function feeRows(files) {
  const all = []; files.forEach((rows, fi) => rows.forEach((r) => all.push({ ...r, file: fi, currency: r.currency })));
  const itemQty = new Map(); for (const r of all) if (r['amount-type'] === 'ItemPrice' && r['amount-description'] === 'Principal' && r.q && r['order-id']) itemQty.set(r['order-id'] + '|' + r['order-item-code'] + '|' + r.currency, r.q);
  const pool = new Map(); for (const r of all) if (r['order-id'] && r.cents > 0 && isFba(r)) pool.set(key(r), (pool.get(key(r)) ?? 0) + r.cents);
  const out = [];
  for (const r of all) {
    if (!isFba(r) || !(r.cents < 0) || isReversalType(r) || !r.sku) continue;
    const q = r.q ?? itemQty.get(r['order-id'] + '|' + r['order-item-code'] + '|' + r.currency) ?? null; if (!q) continue;
    const ch = -r.cents, rf = pool.get(key(r)) ?? 0, used = Math.min(rf, ch); if (used > 0) pool.set(key(r), rf - used);
    out.push({ file: r.file, line: r.line, day: r.day, sku: r.sku, cur: r.currency, mkt: r['marketplace-name'], desc: r['amount-description'], order: r['order-id'], item: r['order-item-code'], fee: ch, q, rev: used });
  }
  return out;
}

/** Exact D1/D4 excess in cents for rows against a per-unit base given as an integer in 1e-4 currency units (base4). Returns exact rational as {num,den:100*...}: returned in 1e-4 currency units (integer). */
export function excess4(rows, base4) {
  let t = 0; for (const x of rows) { const gross4 = x.fee * 100 - x.q * base4; t += Math.max(0, gross4 - x.rev * 100); } return t; // 1e-4 units
}
export const gross4 = (rows, base4) => rows.reduce((a, x) => a + (x.fee * 100 - x.q * base4), 0);
/** 1e-4 units -> cents, round half away from zero. */
export const toCents = (m4) => { const s = m4 < 0 ? -1 : 1; return s * Math.floor((Math.abs(m4) + 50) / 100); };
export function median(a) { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }

/** D5 oracle: per order line rate; money = sum(commission - price * rate%) with rate expressed in integer 1e-2 percent. Returns 1e-6 currency units (cents*1e4). */
export function referralMoney(lines, rate100) {
  // lines: [{comm (cents, positive), price (cents)}], rate100 = baseline percent * 100 (integer). commission - price*rate/100  -> in cents*1e4
  let t = 0; for (const l of lines) t += l.comm * 10000 - l.price * rate100; return t; // cents * 1e4
}
export const toCentsFrom4 = (m, scale) => { const s = m < 0 ? -1 : 1; return s * Math.floor((Math.abs(m) * 2 + scale) / (2 * scale)); };
