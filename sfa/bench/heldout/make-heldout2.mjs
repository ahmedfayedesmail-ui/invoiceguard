#!/usr/bin/env node
// HELD-OUT benchmark generator (oracle author). Independent of bench/make-set.mjs: own PRNG, own fault ledger, own fault shapes.
// node make-heldout.mjs --seed 8675309 --out <dir>   -> <dir>/inputs/{manifest.json,<client>/<market>/p1..p6.tsv,preview.tsv}  and <dir>/truth/truth.json (PRIVATE: never give to builders)
// SYNTHETIC ONLY. Uses only the harness conventions: 6 periods x 14 days from 2026-01-05, EUR and GBP (the harness has no other FX rate).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SEED = Number(arg('seed', 4242017)); const OUT = arg('out', 'bench/out/heldout2');
const NCLIENT = 100, NPER = 6, PDAYS = 14, NDAYS = NPER * PDAYS, START = Date.parse('2026-01-05T00:00:00Z');
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x9e3779b9) >>> 0; let t = a ^ (a >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); t ^= t >>> 15; return (t >>> 0) / 4294967296; }; }
const R = rng(SEED); const ri = (a, b) => a + Math.floor(R() * (b - a + 1)); const pick = (a) => a[Math.floor(R() * a.length)]; const chance = (p) => R() < p;
const MARKETS = [{ market: 'Amazon.es', cur: 'EUR', dec: ',', date: 'iso', pre: 'ES' }, { market: 'Amazon.de', cur: 'EUR', dec: ',', date: 'dotted', pre: 'DE' }, { market: 'Amazon.co.uk', cur: 'GBP', dec: '.', date: 'dotted', pre: 'UK' }];
const iso = (d) => new Date(START + d * 86400000).toISOString().slice(0, 10);
const dotted = (d) => { const s = iso(d); return `${s.slice(8)}.${s.slice(5, 7)}.${s.slice(0, 4)}`; };
const periodOf = (d) => Math.min(NPER - 1, Math.floor(d / PDAYS));
const money = (c, dec) => { const neg = c < 0; c = Math.abs(c); const s = `${Math.floor(c / 100)}${dec}${String(c % 100).padStart(2, '0')}`; return neg ? '-' + s : s; };
const HEAD = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const rdiv = (n, d) => Math.floor((2 * n + d) / (2 * d)); // half up, n,d > 0

const truth = { setId: `heldout2-seed${SEED}`, clients: {} }; const manifest = { setId: truth.setId, clients: [] };
let issueN = 0; const newId = (c) => `G${String(++issueN).padStart(3, '0')}-${c}`;

// client kinds: 30 clean, 20 decoy-only, 50 with issues. Shuffle deterministically.
const kinds = [...Array(30).fill('clean'), ...Array(20).fill('decoy'), ...Array(50).fill('issues')];
for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
const ISSUE_PLAN = (() => { // seeded counts across the 50 issue clients: pool of issue types
  const pool = [];
  const add = (t, n) => { for (let i = 0; i < n; i++) pool.push(t); };
  add('fee_mid', 14); add('fee_boundary', 7); add('fee_late', 4); add('fee_refunds', 7); add('fee_double', 3);
  add('ref_big', 5); add('ref_half', 5); add('ref_mid', 5);
  add('dup_same', 11); add('dup_principal', 4);
  add('lump_misc', 7); add('lump_named', 9);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool;
})();
let planPos = 0;
const DECOY_KINDS = ['small_fee_step', 'fee_drop', 'referral_drop', 'price_band', 'twin_lines', 'surcharge_change', 'big_quantity_mix', 'subscription_line', 'promo_burst'];

function genMarket(cid, kind, mk, issueTypes, decoyKinds) {
  const nsku = ri(4, 9); const skus = [];
  for (let s = 0; s < nsku; s++) skus.push({ sku: `H2-${cid}-${mk.pre}-${String(s + 1).padStart(2, '0')}`, price: ri(1500, 14900), level: ri(180, 1250), rateBp: pick([1500, 1500, 800, 1200, 700, 1700, 1000, 1350, 900]), rate: ri(7, 20) / 4 + 0.4, vol: 0.25 + R() * 0.9, q: [1, 1, 1, 2, 2, 3], steps: [], rsteps: [], priceBand: null, flags: {} });
  const issues = []; const decoys = []; const extra = []; // extra: injected rows {day, period, cells, tag}
  const free = () => skus.filter((s) => !s.flags.used);
  // -- fee steps
  const mkStep = (s, type, secondOf) => {
    const pct = pick([0.07, 0.09, 0.12, 0.18, 0.25, 0.40]); const old = secondOf ? secondOf.newLevel : s.level; const nl = Math.round(old * (1 + pct));
    let day; if (type === 'fee_boundary') day = pick([2, 3, 4, 5]) * PDAYS; else if (type === 'fee_late') day = pick([1, 3, 4]) * PDAYS + PDAYS - ri(1, 3); else if (secondOf) day = secondOf.day + ri(18, 26); else day = ri(18, 60);
    return { day, old, newLevel: nl };
  };
  for (const t of issueTypes) {
    const s = free()[0]; if (!s) break; s.flags.used = true; s.vol = Math.max(s.vol, 0.9);
    if (t.startsWith('fee_')) {
      const st = mkStep(s, t); s.steps.push(st); s.flags.refunds = t === 'fee_refunds' ? 0.3 : 0.06;
      if (t === 'fee_double') { const st2 = mkStep(s, t, st); if (st2.day > 74) st2.day = 74; s.steps.push(st2); }
      s.flags.issue = t; issues.push({ type: t, sku: s });
    } else if (t.startsWith('ref_')) {
      const delta = t === 'ref_half' ? 50 : t === 'ref_big' ? pick([400, 500, 800]) : pick([100, 150, 250]);
      s.rsteps.push({ day: ri(20, 58), old: s.rateBp, nw: s.rateBp + delta }); s.flags.noRefund = true; s.flags.issue = t; issues.push({ type: t, sku: s });
    } else issues.push({ type: t, sku: t.startsWith('dup_') ? pick(skus) : null });
  }
  // -- decoys
  for (const k of decoyKinds) {
    const s = free()[0] ?? pick(skus); if (['small_fee_step', 'fee_drop', 'referral_drop', 'price_band', 'twin_lines', 'big_quantity_mix', 'promo_burst'].includes(k)) { s.flags.used = true; s.vol = Math.max(s.vol, 0.9); }
    if (k === 'small_fee_step') s.steps.push({ day: ri(20, 60), old: s.level, newLevel: s.level + Math.max(2, Math.round(s.level * 0.025)) });
    if (k === 'fee_drop') s.steps.push({ day: ri(20, 60), old: s.level, newLevel: Math.round(s.level * 0.8) });
    if (k === 'referral_drop') s.rsteps.push({ day: ri(20, 60), old: s.rateBp, nw: Math.max(300, s.rateBp - 700) });
    if (k === 'price_band') s.priceBand = { day: ri(20, 60), factor: pick([0.88, 1.12, 1.2]) };
    if (k === 'twin_lines') s.flags.twin = true;
    if (k === 'big_quantity_mix') s.flags.bigQ = true;
    if (k === 'promo_burst') s.flags.promo = true;
    if (k === 'surcharge_change') mk.surcharge = { day: ri(30, 56), from: 150, to: 200 };
    decoys.push({ sku: ['subscription_line', 'surcharge_change'].includes(k) ? null : s.sku, market: mk.market, currency: mk.cur, kind: k });
  }
  return { skus, issues, decoys };
}

const clients = [];
for (let c = 1; c <= NCLIENT; c++) {
  const cid = `C${String(c).padStart(3, '0')}`; const kind = kinds[c - 1];
  const nm = pick([1, 2, 2, 3, 3]); const mks = [...MARKETS].sort(() => R() - 0.5).slice(0, nm).map((m) => ({ ...m }));
  const tc = { kind, markets: mks.map((m) => m.market), decoys: [], issues: [] }; truth.clients[cid] = tc;
  const mc = { id: cid, markets: [] }; manifest.clients.push(mc);
  // distribute this client's issues over its markets
  let nIssues = kind === 'issues' ? ri(1, 3) : 0; const perMk = mks.map(() => []);
  for (let i = 0; i < nIssues && planPos < ISSUE_PLAN.length; i++) perMk[ri(0, mks.length - 1)].push(ISSUE_PLAN[planPos++]);
  clients.push({ cid, kind, mks, perMk, tc, mc });
}
// leftover plan items go to issue clients' first market
for (const c of clients.filter((x) => x.kind === 'issues')) { if (planPos >= ISSUE_PLAN.length) break; c.perMk[0].push(ISSUE_PLAN[planPos++]); }
while (planPos < ISSUE_PLAN.length) { const c = clients.filter((x) => x.kind === 'issues')[planPos % 50]; c.perMk[0].push(ISSUE_PLAN[planPos++]); }

for (const C of clients) {
  C.mks.forEach((mk, mi) => {
    const decoyKinds = C.kind === 'decoy' ? [...new Set([pick(DECOY_KINDS), pick(DECOY_KINDS), pick(DECOY_KINDS)])].slice(0, ri(1, 3)) : (C.kind === 'issues' && chance(0.5) ? [pick(DECOY_KINDS)] : []);
    const g = genMarket(C.cid, C.kind, mk, C.perMk[mi], decoyKinds);
    const levelAt = (s, d) => { let l = s.level; for (const st of s.steps.slice().sort((a, b) => a.day - b.day)) if (d >= st.day) l = st.newLevel; return l; };
    const rateAt = (s, d) => { let r = s.rateBp; for (const st of s.rsteps) if (d >= st.day) r = st.nw; return r; };
    const priceAt = (s, d) => (s.priceBand && d >= s.priceBand.day ? Math.round(s.price * s.priceBand.factor) : s.price);
    const files = Array.from({ length: NPER }, () => []); // rows {day, cells, tag}
    let on = 0; const orderRows = []; const issueRows = new Map(); // tag -> [{period,row}]
    const tagRow = (row, tag) => { row.tag = tag; };
    const mkRow = (o) => ({ day: o.day, cells: { 'settlement-id': '', currency: mk.cur, 'transaction-type': o.tt, 'order-id': o.order ?? '', 'marketplace-name': o.noMarket ? '' : mk.market, 'amount-type': o.type, 'amount-description': o.desc, amount: o.amount, 'posted-date': mk.date === 'dotted' ? dotted(o.day) : iso(o.day), 'posted-date-time': `${iso(o.day)}T${String(ri(7, 20)).padStart(2, '0')}:${String(ri(0, 59)).padStart(2, '0')}:00+00:00`, 'order-item-code': o.item ?? '', sku: o.sku ?? '', 'quantity-purchased': o.qty ?? '', 'shipment-id': o.order ? 'SH' + o.order.slice(-6) : '' }, cents: o.cents, tag: null, key: o });
    const surchargeRate = (d) => (mk.surcharge ? (d >= mk.surcharge.day ? mk.surcharge.to : mk.surcharge.from) : null);
    for (let d = 0; d < NDAYS; d++) for (const s of g.skus) {
      let n = 0; const lam = s.vol * (0.6 + 0.8 * ((d % 7) / 6)); for (let k = 0; k < 4; k++) if (R() < lam / 4) n++;
      for (let k = 0; k < n; k++) {
        const q = s.flags.bigQ && chance(0.3) ? ri(5, 8) : pick(s.q); const price = priceAt(s, d); const ptot = price * q; const rb = rateAt(s, d); const lv = levelAt(s, d);
        const comm = rdiv(ptot * rb, 10000); const fee = lv * q; const order = `H2O-${C.cid}-${mk.pre}-${String(++on).padStart(5, '0')}`; const item = `OI${String(on).padStart(6, '0')}`;
        const base = { day: d, order, item, sku: s.sku, qty: String(q) };
        const rP = mkRow({ ...base, tt: 'Order', type: 'ItemPrice', desc: 'Principal', amount: money(ptot, mk.dec), cents: ptot });
        const rC = mkRow({ ...base, tt: 'Order', type: 'ItemFees', desc: 'Commission', amount: money(-comm, mk.dec), cents: -comm });
        const rF = mkRow({ ...base, tt: 'Order', type: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: money(-fee, mk.dec), cents: -fee });
        const rows = [rP, rC, rF];
        if (mk.surcharge) { const sc = rdiv(fee * surchargeRate(d), 10000); rows.push(mkRow({ ...base, tt: 'Order', type: 'ItemFees', desc: 'FuelAndLogisticsSurcharge', amount: money(-sc, mk.dec), cents: -sc })); }
        if (s.flags.promo && chance(0.5) || chance(0.06)) { const pr = rdiv(ptot * pick([5, 10, 15]), 100); rows.push(mkRow({ ...base, tt: 'Order', type: 'Promotion', desc: 'Promotion', amount: money(-pr, mk.dec), cents: -pr })); }
        const rec = { s, d, q, lv, rb, fee, comm, rows, rF, rC, rP }; orderRows.push(rec);
        for (const r of rows) files[periodOf(d)].push(r);
        if (s.flags.twin && chance(0.25)) { // two legit items of the same order, identical amounts, different order-item-code
          const item2 = item + 'B'; const t2 = rows.map((r) => ({ ...r, cells: { ...r.cells, 'order-item-code': item2 }, tag: null })); for (const r of t2) files[periodOf(d)].push(r);
        }
        const rr = s.flags.noRefund ? 0 : (s.flags.refunds ?? 0.045);
        if (chance(rr)) {
          const rd = d + ri(2, 12); if (rd < NDAYS) {
            const ru = ri(1, q); const rb2 = { day: rd, order, item, sku: s.sku, qty: String(ru) };
            const pRef = price * ru, cRef = rdiv(pRef * rb, 10000), fRef = lv * ru;
            const a = mkRow({ ...rb2, tt: 'Refund', type: 'ItemPrice', desc: 'Principal', amount: money(-pRef, mk.dec), cents: -pRef }); const b = mkRow({ ...rb2, tt: 'Refund', type: 'ItemFees', desc: 'Commission', amount: money(cRef, mk.dec), cents: cRef }); const f = mkRow({ ...rb2, tt: 'Refund', type: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: money(fRef, mk.dec), cents: fRef });
            for (const r of [a, b, f]) files[periodOf(rd)].push(r); rec.refund = { units: ru, fRow: f, period: periodOf(rd), day: rd };
          }
        }
      }
    }
    const trueIssues = [];
    // -- ledger for seeded issues
    for (const is of g.issues) {
      const s = is.sku; const t = is.type;
      if (t.startsWith('fee_')) {
        const sorted = s.steps.slice().sort((a, b) => a.day - b.day);
        for (let si = 0; si < sorted.length; si++) {
          const st = sorted[si]; const lines = orderRows.filter((o) => o.s === s && levelAt(s, o.d) === st.newLevel && o.d >= st.day && (si + 1 >= sorted.length || o.d < sorted[si + 1].day));
          if (lines.length < 4) { s.flags.broken = true; continue; }
          const byP = {}; let total = 0; const rowsT = [];
          for (const o of lines) { const ex = o.q * (st.newLevel - st.old); total += ex; byP[o.rF && periodOf(o.d)] = (byP[periodOf(o.d)] ?? 0) + ex; rowsT.push(o.rF); if (o.refund) { const rx = o.refund.units * (st.newLevel - st.old); total -= rx; byP[o.refund.period] = (byP[o.refund.period] ?? 0) - rx; } }
          const first = lines[0]; trueIssues.push({ cls: 'unit_fee_step', sku: s.sku, firstDay: first.d, total, byP, rowsT, tagKind: 'fee' });
        }
      } else if (t.startsWith('ref_')) {
        const st = s.rsteps[0]; const lines = orderRows.filter((o) => o.s === s && o.d >= st.day); if (lines.length < 4) { s.flags.broken = true; continue; }
        let total = 0; const byP = {}; for (const o of lines) { const ptot = priceAt(s, o.d) * o.q; const ex = o.comm - rdiv(ptot * st.old, 10000); total += ex; byP[periodOf(o.d)] = (byP[periodOf(o.d)] ?? 0) + ex; }
        trueIssues.push({ cls: 'referral_rate', sku: s.sku, firstDay: lines[0].d, total, byP, rowsT: lines.map((o) => o.rC) });
      } else if (t.startsWith('dup_')) {
        const cand = orderRows.filter((o) => o.s === is.sku && o.d < NDAYS - 16 && !o.refund); const o = pick(cand); if (!o) continue;
        const src = t === 'dup_principal' ? o.rP : chance(0.5) ? o.rF : o.rC; const cross = t === 'dup_cross'; const cp = cross ? periodOf(o.d) + 1 : periodOf(o.d); if (cp >= NPER) continue;
        const copy = { ...src, cells: { ...src.cells }, tag: null, isCopy: true, copyDay: cross ? Math.min(NDAYS - 1, (periodOf(o.d) + 1) * PDAYS + ri(0, 3)) : src.day, key: src.key };
        copy.dayForSort = copy.copyDay; files[cp].push(copy);
        trueIssues.push({ cls: 'duplicate', sku: is.sku.sku, firstDay: copy.copyDay, total: Math.abs(src.cents), byP: { [cp]: Math.abs(src.cents) }, rowsT: [copy], dupOfDay: src.day });
      } else if (t.startsWith('lump_')) {
        const d = ri(3, NDAYS - 4); const amt = -ri(900, 16000); const desc = t === 'lump_misc' ? 'Miscellaneous adjustment' : pick(['Storage fee adjustment', 'Reserve correction', 'Inbound placement adjustment']);
        const r = mkRow({ day: d, tt: 'other-transaction', type: 'other-transaction', desc, amount: money(amt, mk.dec), cents: amt, noMarket: false }); files[periodOf(d)].push(r);
        trueIssues.push({ cls: 'unexplained_charge', sku: null, firstDay: d, total: -amt, byP: { [periodOf(d)]: -amt }, rowsT: [r] });
      }
    }
    // subscription decoy line (sku-less, monthly)
    if (decoyKinds.includes('subscription_line')) for (const d of [10, 38, 66]) { const r = mkRow({ day: d, tt: 'other-transaction', type: 'other-transaction', desc: 'Subscription', amount: money(-3999, mk.dec), cents: -3999 }); files[periodOf(d)].push(r); }
    // assemble files, assign lines
    const dirRel = `${C.cid}/${mk.pre}`; const dir = join(OUT, 'inputs', dirRel); mkdirSync(dir, { recursive: true });
    const fileNames = [];
    for (let p = 0; p < NPER; p++) {
      const rows = files[p]; rows.forEach((r, i) => { r.ord = i; }); rows.sort((a, b) => ((a.dayForSort ?? a.day) - (b.dayForSort ?? b.day)) || a.ord - b.ord);
      const sid = `GS-${C.cid}-${mk.pre}-${p + 1}`; const total = rows.reduce((a, r) => a + (r.cents ?? 0), 0);
      const lines = [HEAD.join('\t')]; const sum = Object.fromEntries(HEAD.map((h) => [h, ''])); Object.assign(sum, { 'settlement-id': sid, 'settlement-start-date': iso(p * PDAYS), 'settlement-end-date': iso(p * PDAYS + PDAYS - 1), 'deposit-date': iso(p * PDAYS + PDAYS), 'total-amount': money(total, mk.dec), currency: mk.cur });
      lines.push(HEAD.map((h) => sum[h]).join('\t'));
      rows.forEach((r, i) => { r.line = i + 3; const cell = { ...r.cells, 'settlement-id': sid, 'fulfillment-id': r.cells['order-id'] ? 'AFN' : '' }; if (r.isCopy) { const dd = r.copyDay; cell['posted-date'] = mk.date === 'dotted' ? dotted(r.day) : iso(r.day); } lines.push(HEAD.map((h) => cell[h] ?? '').join('\t')); r.period = p; });
      writeFileSync(join(dir, `p${p + 1}.tsv`), lines.join('\n') + '\n'); fileNames.push(`${dirRel}/p${p + 1}.tsv`);
    }
    // fee preview (EU/UK columns per SCHEMA-VERIFIED)
    const ph = ['sku', 'fnsku', 'asin', 'amazon-store', 'your-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-referral-fee-per-unit', 'product-size-weight-band', 'expected-domestic-fulfilment-fee-per-unit', 'has-local-inventory'];
    const pl = [ph.join('\t')];
    for (const s of g.skus) { const lvl = s.steps.length && chance(0.5) ? s.steps.slice().sort((a, b) => a.day - b.day).at(-1).newLevel : (s.steps.length ? s.steps[0].old : s.level); pl.push([s.sku, 'X' + s.sku, 'B' + s.sku, mk.market, money(s.price, mk.dec), '24.0', '16.0', '6.0', 'centimeters', '0.40', 'kilograms', mk.cur, money(rdiv(s.price * s.rateBp, 10000), mk.dec), 'HELD-BAND2', money(lvl, mk.dec), 'N'].join('\t')); }
    writeFileSync(join(dir, 'preview.tsv'), pl.join('\n') + '\n');
    C.mc.markets.push({ market: mk.market, currency: mk.cur, files: fileNames, feePreview: `${dirRel}/preview.tsv` });
    for (const ti of trueIssues) {
      const periods = [...new Set(ti.rowsT.map((r) => r.period))].sort((a, b) => a - b); const mbp = {}; for (const [p, v] of Object.entries(ti.byP)) mbp[p] = v / 100;
      C.tc.issues.push({ id: newId(C.cid), class: ti.cls, market: mk.market, currency: mk.cur, sku: ti.sku, firstDay: iso(ti.firstDay), onsetPeriod: periods[0], periods, money: ti.total / 100, moneyByPeriod: mbp, rows: ti.rowsT.map((r) => ({ period: r.period, line: r.line })) });
    }
    for (const dcy of g.decoys) C.tc.decoys.push(dcy);
    for (const s of g.skus) if (s.flags.broken) console.error('WARN: step dropped (too few lines)', C.cid, mk.market, s.sku);
  });
}
mkdirSync(join(OUT, 'truth'), { recursive: true });
writeFileSync(join(OUT, 'inputs', 'manifest.json'), JSON.stringify(manifest, null, 1)); writeFileSync(join(OUT, 'truth', 'truth.json'), JSON.stringify(truth, null, 1));
const cnt = {}; for (const c of Object.values(truth.clients)) for (const i of c.issues) cnt[i.class] = (cnt[i.class] ?? 0) + 1;
console.log(JSON.stringify({ setId: truth.setId, clients: NCLIENT, issueClasses: cnt, issues: Object.values(cnt).reduce((a, b) => a + b, 0), kinds: kinds.reduce((a, k) => ((a[k] = (a[k] ?? 0) + 1), a), {}) }));
