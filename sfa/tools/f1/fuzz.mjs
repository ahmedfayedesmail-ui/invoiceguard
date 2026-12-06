// F1 fuzz: random small synthetic series, product money vs exact-integer oracle. node tools/f1/fuzz.mjs [N] [seed]
import { file, order, resetN } from './mini.mjs';
import { runAudit } from '../../src/index.js';
import { parseSettlement, feeRows, excess4, toCents } from './oracle.mjs';
const N = Number(process.argv[2] ?? 200); let s = Number(process.argv[3] ?? 7) >>> 0;
const R = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(R() * (b - a + 1)); const f2 = (c) => (c / 100).toFixed(2);
const bad = []; let checked = 0, withF = 0;
for (let t = 0; t < N; t++) {
  resetN(); const rows = []; const q0 = ri(1, 3); const base = ri(250, 900); const nb = ri(4, 8), ns = ri(4, 12); const step = ri(15, 200); let d = 0;
  const lineFee = (perUnit, q) => Math.round(perUnit * q);
  for (let i = 0; i < nb + ns; i++) { const q = ri(1, 3); const unit = i < nb ? base + ri(-1, 1) : base + step + ri(-1, 1); const price = ri(300, 9000); const comm = Math.round(price * (i < nb ? 15 : 15) / 100) + (R() < 0.5 ? 1 : 0); rows.push(order({ day: '2026-01-' + String(1 + Math.floor(d++ / 1)).padStart(2, '0'), price: f2(price * q), comm: '-' + f2(comm * q), fba: '-' + f2(lineFee(unit, q)), qty: q })); }
  const flat = rows.flat(); if (flat.length > 0 && R() < 0.4) { const o = flat[ri(0, rows.length - 1) * 3 + 2]; flat.push({ ...o, type: 'Refund', atype: 'ItemFees', amount: f2(Math.round(Math.abs(Number(o.amount)) * 100 * R() / 1) ).replace(/^/, '') }); }
  const text = file(flat); let rep; try { rep = runAudit({ settlements: [text] }); } catch (e) { bad.push({ t, kind: 'throw', e: String(e) }); continue; }
  const fee = feeRows([parseSettlement(text)]); const at = new Map(fee.map((x) => [x.file + ':' + x.line, x]));
  for (const f of rep.findings.filter((f) => f.rule === 'D1')) { withF++; const rs = f.refs.map((r) => at.get(r.file + ':' + r.line)); if (rs.some((x) => !x)) { bad.push({ t, kind: 'ref', f: f.id }); continue; } const oc = toCents(excess4(rs, Math.round(f.baselinePerUnit * 10000))); checked++; if (oc !== Math.round((f.money ?? f.extraMoney ?? 0) * 100)) bad.push({ t, kind: 'D1 money', product: f.money ?? f.extraMoney, oracle: oc / 100, base: f.baselinePerUnit }); const m = /earlier per-unit fee (\d+\.\d+)/.exec(f.formula); if (m) { const oc2 = toCents(excess4(rs, Math.round(Number(m[1]) * 10000))); if (oc2 !== oc) bad.push({ t, kind: 'D1 formula-as-printed differs', printedBase: m[1], base4: f.baselinePerUnit, product: f.money, fromPrinted: oc2 / 100 }); } }
  for (const f of rep.findings.filter((f) => f.rule === 'D5')) { withF++; const g = new Map(); const fl = parseSettlement(text); for (const r of f.refs) { const x = fl.find((y) => y.line === r.line); const k = x['order-id']; const e = g.get(k) ?? { p: 0, c: 0 }; if (x['amount-description'] === 'Principal' && x.cents > 0) e.p += x.cents; if (x['amount-description'] === 'Commission' && x.cents < 0) e.c += -x.cents; g.set(k, e); } let m = 0; for (const l of g.values()) m += l.c * 10000 - l.p * Math.round(f.baselineRatePct * 100); const oc = Math.floor((Math.abs(m) + 5000) / 10000) * Math.sign(m); checked++; if (oc !== Math.round((f.money ?? f.extraMoney ?? 0) * 100)) bad.push({ t, kind: 'D5 money', product: f.money ?? f.extraMoney, oracle: oc / 100, exactCentsx1e4: m }); }
}
const by = {}; for (const b of bad) by[b.kind] = (by[b.kind] ?? 0) + 1;
console.log(JSON.stringify({ N, withFindings: withF, checked, discrepancies: by }));
for (const b of bad.filter((b) => b.kind !== "D1 formula-as-printed differs").slice(0, 10)) console.log(JSON.stringify(b));
