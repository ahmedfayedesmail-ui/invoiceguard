#!/usr/bin/env node
// Independent financial oracle. Standard library only. Rules: RULES.md.
import { readFileSync } from 'node:fs';
export const RULES_VERSION = 'oracle-rules-1';

function splitLine(line, d) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === d) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur); return out;
}
const EXP0 = new Set(['JPY','KRW','VND','CLP','ISK','UGX']);
const EXP3 = new Set(['KWD','BHD','OMR','JOD','TND']);
export const exponent = (c) => (EXP0.has(c) ? 0 : EXP3.has(c) ? 3 : 2);

// returns {minor:BigInt}|{bad:true}|{empty:true}; sets flags.ambiguous
export function parseAmount(raw, cur) {
  if (raw === undefined) return { empty: true };
  let s = raw.trim(); if (s === '') return { empty: true };
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/[\s\u00a0$€£¥]/g, '').replace(/^\+/, '');
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return { bad: true };
  const ex = exponent(cur); let ambiguous = false; let ip, fp = '';
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  const commas = (s.match(/,/g) || []).length, dots = (s.match(/\./g) || []).length;
  const split = (mark, other) => {
    const i = s.lastIndexOf(mark); ip = s.slice(0, i).split(other).join(''); fp = s.slice(i + 1);
  };
  if (lc >= 0 && ld >= 0) { if (lc > ld) split(',', '.'); else split('.', ','); if (ip.includes(',') || ip.includes('.')) return { bad: true }; }
  else if (lc >= 0 || ld >= 0) {
    const m = lc >= 0 ? ',' : '.', n = lc >= 0 ? commas : dots;
    const after = s.length - s.lastIndexOf(m) - 1;
    if (n === 1 && after !== 3) { ip = s.slice(0, s.indexOf(m)); fp = s.slice(s.indexOf(m) + 1); if (ex === 0 && after > 0) { /* decimals on exponent 0 */ } }
    else if (n === 1 && after === 3) { if (ex === 3) { ip = s.slice(0, s.indexOf(m)); fp = s.slice(s.indexOf(m) + 1); } else { ambiguous = true; ip = s.split(m).join(''); } }
    else { const parts = s.split(m); if (parts.slice(1).some((p) => p.length !== 3)) return { bad: true }; ip = parts.join(''); }
  } else ip = s;
  if (ip === '') ip = '0';
  if (!/^[0-9]+$/.test(ip) || (fp !== '' && !/^[0-9]+$/.test(fp))) return { bad: true };
  if (fp.length > ex) { if (/^0+$/.test(fp.slice(ex)) && false) fp = fp.slice(0, ex); else return { bad: true }; }
  fp = fp.padEnd(ex, '0');
  let v = BigInt(ip + fp); if (neg) v = -v;
  return { minor: v, ambiguous };
}
export function parseDay(s) {
  if (!s) return null; s = s.trim(); let m;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(s))) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  return null;
}
const norm = (s) => (s || '').toLowerCase().replace(/[\s_-]/g, '');
const absB = (x) => (x < 0n ? -x : x);
const roundDiv = (n, d) => { // half away from zero, d>0
  const neg = n < 0n; const a = neg ? -n : n; let q = a / d; if ((a % d) * 2n >= d) q += 1n; return neg ? -q : q;
};

export function readTable(name, text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split(/\r\n|\n|\r/);
  const nonEmpty = []; lines.forEach((l, i) => { if (l.trim() !== '') nonEmpty.push([i + 1, l]); });
  if (!nonEmpty.length) return { name, refused: 'EMPTY', rows: [] };
  const h = nonEmpty[0][1];
  const delim = h.includes('\t') ? '\t' : h.includes(';') ? ';' : ',';
  const header = splitLine(h, delim).map((x) => x.trim().toLowerCase());
  const rows = nonEmpty.slice(1).map(([ln, l]) => {
    const f = splitLine(l, delim); const o = { _line: ln };
    header.forEach((k, i) => { o[k] = f[i] === undefined ? '' : f[i]; });
    return o;
  });
  return { name, delim: delim === '\t' ? 'tab' : delim === ';' ? 'semicolon' : 'comma', header, rows };
}

const FEE_DESC = new Set(['fbaperunitfulfillmentfee', 'fbaperunitfulfilmentfee']);
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
const lvKey = (n, q) => { const g = gcd(n, q) || 1n; return `${n / g}/${q / g}`; };
const cmpFrac = (an, ad, bn, bd) => { const l = an * bd, r = bn * ad; return l < r ? -1 : l > r ? 1 : 0; };

export function runOracle(settlementFiles, previewFile) {
  const out = { rulesVersion: RULES_VERSION, files: [], currencies: {}, anomalies: { badAmount: 0, ambiguousSeparator: 0, feeNoSku: 0, feeNoQuantity: 0, feeNoDay: 0, feeNonIntegerQuantity: 0 }, previewRows: 0 };
  const all = [];
  for (const f of settlementFiles) {
    const t = readTable(f.name, f.text);
    const info = { name: f.name, delimiter: t.delim, rows: t.rows.length };
    if (t.refused || !t.header.includes('amount') || !t.header.includes('currency')) { info.refused = t.refused || 'MISSING_AMOUNT_OR_CURRENCY_COLUMN'; info.rows = 0; out.files.push(info); continue; }
    out.files.push(info);
    for (const r of t.rows) { r._file = f.name; all.push(r); }
  }
  // sibling quantity
  const sib = new Map();
  for (const r of all) {
    const q = (r['quantity-purchased'] || '').trim();
    if (/^[1-9][0-9]*$/.test(q) && r['order-id'] && r['order-item-code']) { const k = r['order-id'] + '\u0000' + r['order-item-code']; if (!sib.has(k)) sib.set(k, BigInt(q)); }
  }
  // preview
  const prev = new Map();
  if (previewFile) {
    const t = readTable(previewFile.name, previewFile.text);
    for (const r of t.rows || []) {
      const cur = (r.currency || '').trim(); const sku = (r.sku || '').trim(); if (!sku) continue;
      const raw = ['expected-fulfillment-fee-per-unit', 'expected-domestic-fulfilment-fee-per-unit', 'expected-fulfilment-fee-per-unit'].map((k) => r[k]).find((v) => v !== undefined && v.trim() !== '');
      if (raw === undefined) continue; const p = parseAmount(raw, cur); if (p.minor === undefined) continue;
      prev.set(cur + '\u0000' + sku, p.minor); out.previewRows++;
    }
  }
  const store = (cur, st) => {
    const c = (out.currencies[cur] ||= { stores: {} });
    return (c.stores[st] ||= { rowCount: 0, sums: {}, _fee: new Map(), _dups: new Map(), refundReversals: [], _creditSeen: new Set(), _feeRev: new Map(), _feeOrderSeen: new Set() });
  };
  const reversalCand = [];
  for (const r of all) {
    const cur = (r.currency || '').trim() || '(none)'; const st = (r['marketplace-name'] || '').trim();
    const S = store(cur, st); S.rowCount++;
    const amtRaw = r.amount; const a = parseAmount(amtRaw, cur);
    if (a.bad) { out.anomalies.badAmount++; continue; }
    if (a.empty) continue;
    if (a.ambiguous) out.anomalies.ambiguousSeparator++;
    const type = (r['amount-type'] || '').trim(), desc = (r['amount-description'] || '').trim();
    const key = type + '|' + desc; const e = (S.sums[key] ||= { minor: 0n, lines: 0 }); e.minor += a.minor; e.lines++;
    const order = (r['order-id'] || '').trim(), item = (r['order-item-code'] || '').trim();
    if (order) {
      const dk = [order, item, desc, a.minor, type].join('\u0000'); const g = (S._dups.get(dk) || S._dups.set(dk, { order, item, desc, type, amount: a.minor, lines: [] }).get(dk));
      g.lines.push({ file: r._file, line: r._line, settlementId: (r['settlement-id'] || '').trim() });
    }
    const isFee = /fee/i.test(type);
    const tt = (r['transaction-type'] || '').toLowerCase();
    if (isFee && order && a.minor < 0n && !tt.includes('refund')) S._feeOrderSeen.add(order + '\u0000' + norm(desc) + '\u0000' + a.minor);
    if (isFee && order && a.minor < 0n && !tt.includes('refund')) S._creditSeen.add(order + '\u0000' + norm(desc));
    if (isFee && tt.includes('refund') && a.minor > 0n) if (FEE_DESC.has(norm(desc))) { const kk = order + '\u0000' + (r.sku || '').trim(); S._feeRev.set(kk, (S._feeRev.get(kk) || 0n) + a.minor); }
    if (isFee && tt.includes('refund') && a.minor > 0n) reversalCand.push({ S, order, sku: (r.sku || '').trim(), desc, amount: a.minor, file: r._file, line: r._line });
    if (FEE_DESC.has(norm(desc)) && isFee && a.minor < 0n && !tt.includes('refund')) {
      const sku = (r.sku || '').trim(); if (!sku) { out.anomalies.feeNoSku++; continue; }
      const qs = (r['quantity-purchased'] || '').trim(); let q;
      if (/^[1-9][0-9]*$/.test(qs)) q = BigInt(qs); else if (qs !== '' && qs !== '0' && !/^[1-9][0-9]*$/.test(qs)) { out.anomalies.feeNonIntegerQuantity++; q = sib.get(order + '\u0000' + item); } else q = (order && item) ? sib.get(order + '\u0000' + item) : undefined;
      if (q === undefined) { out.anomalies.feeNoQuantity++; continue; }
      const day = parseDay(r['posted-date']) || parseDay(r['posted-date-time']); if (!day) { out.anomalies.feeNoDay++; continue; }
      (S._fee.get(sku) || S._fee.set(sku, []).get(sku)).push({ day, n: absB(a.minor), q, order, seq: S._fee.get(sku).length, file: r._file, line: r._line });
    }
  }
  for (const c of reversalCand) {
    c.S.refundReversals.push({ order: c.order, sku: c.sku, description: c.desc, amountMinor: String(c.amount), originalFeeFound: c.S._creditSeen.has(c.order + '\u0000' + norm(c.desc)), file: c.file, line: c.line });
  }
  const fmt = (n, d) => ({ num: String(n), den: String(d) });
  for (const [cur, C] of Object.entries(out.currencies)) for (const [stName, S] of Object.entries(C.stores)) {
    const sums = {}; for (const k of Object.keys(S.sums).sort()) sums[k] = { minor: String(S.sums[k].minor), lines: S.sums[k].lines }; S.sums = sums;
    S.duplicateGroups = [...S._dups.values()].filter((g) => g.lines.length >= 2).map((g) => ({ order: g.order, item: g.item, type: g.type, description: g.desc, amountMinor: String(g.amount), count: g.lines.length, excessMinor: String(BigInt(g.lines.length - 1) * g.amount), lines: g.lines }));
    S.duplicateExcessMinor = String(S.duplicateGroups.reduce((s, g) => s + BigInt(g.excessMinor), 0n));
    S.skus = {}; let claimable = 0n, review = 0n;
    for (const [sku, lines] of [...S._fee.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      lines.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : x.seq - y.seq));
      const byDay = new Map();
      for (const l of lines) { const d = byDay.get(l.day) || byDay.set(l.day, { day: l.day, lines: 0, units: 0n, levels: new Map() }).get(l.day); d.lines++; d.units += l.q; const lk = lvKey(l.n, l.q); d.levels.set(lk, (d.levels.get(lk) || 0) + 1); }
      const series = [...byDay.values()].map((d) => ({ day: d.day, lines: d.lines, units: String(d.units), levels: [...d.levels.entries()].map(([k, n]) => ({ level: k, lines: n })) }));
      const mixedDays = new Set([...byDay.values()].filter((d) => d.levels.size > 1).map((d) => d.day));
      // runs
      let runs = [];
      for (const l of lines) {
        const last = runs[runs.length - 1];
        if (last && cmpFrac(last.n, last.q, l.n, l.q) === 0) { last.items.push(l); } else runs.push({ n: l.n, q: l.q, items: [l] });
      }
      runs = runs.filter((r) => r.items.length >= 3);
      const merged = [];
      for (const r of runs) { const l = merged[merged.length - 1]; if (l && cmpFrac(l.n, l.q, r.n, r.q) === 0) l.items.push(...r.items); else merged.push({ ...r, items: [...r.items] }); }
      const steps = []; let upTotal = 0n;
      for (let i = 1; i < merged.length; i++) {
        const A = merged[i - 1], B = merged[i];
        if (A.n === 0n) continue;
        const diff = absB(B.n * A.q - A.n * B.q);
        if (diff * 100n < 5n * A.n * B.q) continue;
        const sumB = B.items.reduce((s, x) => s + x.n, 0n), unitsB = B.items.reduce((s, x) => s + x.q, 0n);
        const exNum = sumB * A.q - A.n * unitsB, exDen = A.q; // exact excess = exNum/exDen
        const excess = roundDiv(exNum, exDen);
        const bOrders = new Set(B.items.map((x) => x.order).filter(Boolean));
        let refMoney = 0n; for (const o of bOrders) refMoney += S._feeRev.get(o + '\u0000' + sku) || 0n;
        const netNum = (unitsB * B.n - refMoney * B.q) * (B.n * A.q - A.n * B.q), netDen = B.n * B.q * A.q;
        const netExcess = roundDiv(netNum, netDen);
        const up = exNum > 0n;
        const lastA = A.items[A.items.length - 1].day, firstB = B.items[0].day;
        const mixed = lastA === firstB || mixedDays.has(lastA) || mixedDays.has(firstB);
        let status = 'needs_review', reason = null;
        const verifiedRoute = /^amazon\.com$/i.test(stName);
        const pv = prev.get(cur + '\u0000' + sku);
        const near = (lvN, lvD, p) => absB(lvN - p * lvD) <= lvD; // within 1 minor unit per unit
        if (!verifiedRoute) reason = 'NO_VERIFIED_ROUTE';
        else if (!previewFile) reason = 'NO_FEE_PREVIEW';
        else if (pv === undefined) reason = 'NO_PREVIEW_ROW';
        else if (near(B.n, B.q, pv)) reason = 'PREVIEW_EXPECTS_CHARGED_LEVEL';
        else if (!near(A.n, A.q, pv)) reason = 'PREVIEW_MATCHES_NEITHER';
        else if (!up) reason = 'NOT_UP_STEP';
        else if (mixed) reason = 'MIXED_DAY';
        else status = 'claimable';
        const claimableMinor = status === 'claimable' ? netExcess : 0n;
        if (status === 'claimable') claimable += netExcess; else if (up) review += netExcess;
        if (up) upTotal += netExcess;
        steps.push({ oldLevelMinorPerUnit: fmt(A.n, A.q), newLevelMinorPerUnit: fmt(B.n, B.q), direction: up ? 'up' : 'down', firstDayOld: A.items[0].day, lastDayOld: lastA, firstDayNew: firstB, lastDayNew: B.items[B.items.length - 1].day, linesOld: A.items.length, linesNew: B.items.length, unitsNew: String(unitsB), excessExact: fmt(exNum, exDen), excessGrossMinor: String(excess), excessMinor: String(netExcess), refundReversedFeeMinor: String(refMoney), excessNetNote: 'excessMinor = (unitsNew - refundedUnits) x (new - old); refundedUnits = reversal money of the same order/SKU in the new run / new level', boundaryDayMixed: mixed, status, reason, claimableMinor: String(claimableMinor), newLines: B.items.map((x) => ({ file: x.file, line: x.line })) });
      }
      S.skus[sku] = { lines: lines.length, series, steps, stepExcessTotalMinor: String(upTotal) };
    }
    S.claimableTotalMinor = String(claimable); S.needsReviewExcessMinor = String(review);
    delete S._fee; delete S._dups; delete S._creditSeen; delete S._feeOrderSeen;
  }
  return out;
}

function main(argv) {
  const files = [], opts = {}; let preview;
  for (let i = 0; i < argv.length; i++) { if (argv[i] === '--preview') preview = argv[++i]; else files.push(argv[i]); }
  if (!files.length) { console.error('usage: oracle.mjs settlement1 [settlement2 ...] [--preview feepreview]'); process.exit(2); }
  const rd = (p) => ({ name: p, text: readFileSync(p).toString('utf8') });
  const res = runOracle(files.map(rd), preview ? rd(preview) : undefined);
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}
import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
