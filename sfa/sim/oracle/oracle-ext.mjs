// Oracle extension: referral steps (R11) and dimension differences (R12). Standard library plus oracle.mjs helpers only.
import { readTable, parseAmount, parseDay } from './oracle.mjs';
const abs = (x) => (x < 0n ? -x : x);
const rdiv = (n, d) => { const neg = (n < 0n) !== (d < 0n); n = abs(n); d = abs(d); let q = n / d; if ((n % d) * 2n >= d) q += 1n; return neg ? -q : q; };

export function referral(files, opt = {}) {
  const MINPP = BigInt(opt.minBp ?? 50), PERLINE = opt.perLine ?? true; // R11b defaults (set after the truth comparison); the blind run used 100 bp and an exact sum
  const rows = [];
  for (const f of files) { const t = readTable(f.name, f.text); if (!t.rows || !t.header || !t.header.includes('amount')) continue; for (const r of t.rows) { r._file = f.name; rows.push(r); } }
  const out = []; const excluded = { noPair: 0, noDay: 0 };
  const prin = new Map(), refund = new Map(); const com = [];
  for (const r of rows) {
    const cur = (r.currency || '').trim(), st = (r['marketplace-name'] || '').trim(), o = (r['order-id'] || '').trim(), it = (r['order-item-code'] || '').trim();
    const a = parseAmount(r.amount, cur); if (a.minor === undefined) continue;
    const type = (r['amount-type'] || '').trim(), d = (r['amount-description'] || '').trim(), tt = (r['transaction-type'] || '').toLowerCase();
    const k = [cur, st, o, it].join('\u0000');
    if (type === 'ItemPrice' && d === 'Principal' && a.minor > 0n && !tt.includes('refund')) prin.set(k, (prin.get(k) || 0n) + a.minor);
    if (type === 'ItemFees' && d === 'Commission' && tt.includes('refund') && a.minor > 0n) { const kk = [cur, st, o, (r.sku || '').trim()].join('\u0000'); refund.set(kk, (refund.get(kk) || 0n) + a.minor); }
    if (type === 'ItemFees' && d === 'Commission' && a.minor < 0n && !tt.includes('refund')) com.push({ k, cur, st, o, sku: (r.sku || '').trim(), c: -a.minor, day: parseDay(r['posted-date']) || parseDay(r['posted-date-time']), file: r._file, line: r._line, seq: com.length });
  }
  const groups = new Map();
  for (const c of com) {
    const p = prin.get(c.k); if (!p || !c.sku) { excluded.noPair++; continue; } if (!c.day) { excluded.noDay++; continue; }
    c.p = p; const g = [c.cur, c.st, c.sku].join('\u0000'); (groups.get(g) || groups.set(g, []).get(g)).push(c);
  }
  const snap = (n, d) => { // rate n/d; snap to the nearest 50 basis points when within 3 basis points
    const nearest = rdiv(n * 10000n, d * 50n) * 50n;
    return abs(n * 10000n - nearest * d) <= 3n * d ? { n: nearest, d: 10000n } : { n, d };
  };
  for (const [g, lines] of groups) {
    const [cur, st, sku] = g.split('\u0000');
    lines.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.seq - b.seq));
    let runs = [];
    for (const l of lines) {
      const r = runs[runs.length - 1];
      if (r && abs(l.c * r.sp - r.sc * l.p) <= r.sp) { r.items.push(l); r.sc += l.c; r.sp += l.p; } // |c - R p| <= 1  <=>  |c*sp - sc*p| <= sp
      else runs.push({ items: [l], sc: l.c, sp: l.p });
    }
    runs = runs.filter((r) => r.items.length >= 3);
    const merged = [];
    for (const r of runs) { const R = snap(r.sc, r.sp); r.R = R; const l = merged[merged.length - 1]; if (l && l.R.n * R.d === R.n * l.R.d) { l.items.push(...r.items); l.sc += r.sc; l.sp += r.sp; } else merged.push(r); }
    for (let i = 1; i < merged.length; i++) {
      const A = merged[i - 1], B = merged[i];
      const RA = snap(A.sc, A.sp), RB = snap(B.sc, B.sp);
      const dpp = abs(RB.n * RA.d - RA.n * RB.d); // |RB-RA| * RA.d*RB.d
      if (dpp * 10000n < MINPP * RA.d * RB.d) continue; // below the minimum rate change
      let sumC = 0n;
      let sumP = 0n; for (const x of B.items) { sumC += x.c; sumP += x.p; }
      let exNum = sumC * RA.d - RA.n * sumP; let excess = rdiv(exNum, RA.d);
      if (PERLINE) { excess = 0n; for (const x of B.items) excess += x.c - rdiv(x.p * RA.n, RA.d); }
      let refC = 0n; for (const o of new Set(B.items.map((x) => x.o))) refC += refund.get([cur, st, o, sku].join('\u0000')) || 0n;
      // net = excess - refC * (RB-RA)/RB
      const refAdj = rdiv(refC * (RB.n * RA.d - RA.n * RB.d), RB.n * RA.d);
      const net = excess - refAdj;
      out.push({ rule: 'D5_referral_step', sku, currency: cur, store: st, firstDay: B.items[0].day, amountGrossMinor: String(excess), amountMinor: String(excess), direction: RB.n * RA.d > RA.n * RB.d ? 'up' : 'down', state: 'needs_review', reason: 'REFERRAL_RATE_CARD_NOT_HELD', oldRatePct: Number(RA.n * 100000n / RA.d) / 1000, newRatePct: Number(RB.n * 100000n / RB.d) / 1000, linesOld: A.items.length, linesNew: B.items.length, refundedCommissionMinor: String(refC), rows: B.items.map((x) => `${x.file}:${x.line}`) });
    }
  }
  return { findings: out, excluded };
}

const LEN = { cm: 10, centimeter: 10, centimeters: 10, centimetre: 10, centimetres: 10, mm: 1, millimeter: 1, millimeters: 1, in: 25.4, inch: 25.4, inches: 25.4, m: 1000, meter: 1000, meters: 1000 };
const WT = { kg: 1000, kilogram: 1000, kilograms: 1000, g: 1, gram: 1, grams: 1, lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237, oz: 28.349523125, ounce: 28.349523125, ounces: 28.349523125 };
export function dimensions(previewFile, declared) {
  const out = []; const skipped = []; let noPreview = 0;
  if (!previewFile) return { findings: out, skipped, noPreview: declared.length, note: 'NO_PREVIEW' };
  const t = readTable(previewFile.name, previewFile.text); const bySku = new Map();
  for (const r of t.rows || []) bySku.set((r.sku || '').trim(), r);
  for (const d of declared) {
    const r = bySku.get(d.sku); if (!r) { noPreview++; continue; }
    const lu = LEN[(r['unit-of-dimension'] || '').trim().toLowerCase()], wu = WT[(r['unit-of-weight'] || '').trim().toLowerCase()];
    const dlu = LEN[(d.dimUnit || '').toLowerCase()], dwu = WT[(d.weightUnit || '').toLowerCase()];
    if (!lu || !wu || !dlu || !dwu) { skipped.push({ sku: d.sku, reason: 'UNKNOWN_UNIT' }); continue; }
    const num = (s) => { const x = (s || '').trim().replace(',', '.'); if (!/^-?\d+(\.\d+)?$/.test(x)) return null; return { v: parseFloat(x), dec: (x.split('.')[1] || '').length }; };
    const P = [r['longest-side'], r['median-side'], r['shortest-side']].map(num); const W = num(r['item-package-weight']);
    if (P.some((x) => !x) || !W) { skipped.push({ sku: d.sku, reason: 'UNPARSEABLE_PREVIEW' }); continue; }
    const D = [d.longest, d.median, d.shortest].map(Number);
    const ps = P.map((x) => ({ mm: x.v * lu, tol: 0.5 * Math.pow(10, -x.dec) * lu })).sort((a, b) => b.mm - a.mm);
    const ds = D.map((x) => x * dlu).sort((a, b) => b - a);
    const names = ['longest', 'median', 'shortest']; const diffs = [];
    ps.forEach((p, i) => { const tol = Math.max(p.tol, 0.005 * ds[i]); if (Math.abs(p.mm - ds[i]) > tol + 1e-9) diffs.push({ measure: names[i], declaredMm: +ds[i].toFixed(3), previewMm: +p.mm.toFixed(3), ratio: +(p.mm / ds[i]).toFixed(4) }); });
    const wp = W.v * wu, wd = Number(d.weight) * dwu, wtol = Math.max(0.5 * Math.pow(10, -W.dec) * wu, 0.005 * wd);
    if (Math.abs(wp - wd) > wtol + 1e-9) diffs.push({ measure: 'weight', declaredG: +wd.toFixed(3), previewG: +wp.toFixed(3), ratio: +(wp / wd).toFixed(4) });
    if (diffs.length) out.push({ rule: 'D3_dimension_difference', sku: d.sku, firstDay: null, amountMinor: null, state: 'needs_review', reason: 'NO_TIER_TABLE', direction: diffs.every((x) => x.ratio > 1) ? 'inflated' : diffs.every((x) => x.ratio < 1) ? 'deflated' : 'mixed', diffs, rows: [`${previewFile.name}:${t.rows.find((x) => (x.sku || '').trim() === d.sku)._line}`, 'inputs.json:declared'] });
  }
  return { findings: out, skipped, noPreview };
}
