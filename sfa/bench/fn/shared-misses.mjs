// FN-hunter: per-issue detection on the shared set, with delta size derived from the INPUT files (not from product output).
import { readFileSync } from 'node:fs'; import { join } from 'node:path';
import { readTsv, num, isoDay, dayNo } from '../lib/common.mjs';
const SET = 'bench/out/shared'; const truth = JSON.parse(readFileSync(join(SET,'truth/truth.json'))); const man = JSON.parse(readFileSync(join(SET,'inputs/manifest.json')));
const res = JSON.parse(readFileSync(process.argv[2] ?? 'bench/out/results/product.json'));
const out = [];
for (const [cid, c] of Object.entries(truth.clients)) for (const is of c.issues) {
  if (!['unit_fee_step','referral_rate'].includes(is.class)) continue;
  const m = man.clients.find(x=>x.id===cid).markets.find(x=>x.market===is.market);
  const rows = []; m.files.forEach((f,p)=>{ const t = readTsv(readFileSync(join(SET,'inputs',f),'utf8')); const items = new Map();
    for (const r of t.rows) { if (r.sku!==is.sku) continue; const k=r['order-id']; const it=items.get(k)??{day:isoDay(r['posted-date']||r['posted-date-time']||''),q:0,pr:0,fee:0,com:0}; 
      if (r['transaction-type']==='Order') { if (r['amount-description']==='Principal'){it.pr+=num(r.amount); it.q=num(r['quantity-purchased']); it.day=isoDay(r['posted-date']||r['posted-date-time']||r['posted-date'])??it.day;} if (r['amount-description']==='FBAPerUnitFulfillmentFee') it.fee+=-num(r.amount); if (r['amount-description']==='Commission') it.com+=-num(r.amount);} items.set(k,it);} rows.push(...[...items.values()].filter(i=>i.q>0&&i.pr>0&&i.day)); });
  rows.sort((a,b)=>a.day<b.day?-1:1); const before = rows.filter(r=>r.day<is.firstDay), after = rows.filter(r=>r.day>=is.firstDay);
  const med = a => { const s=[...a].sort((x,y)=>x-y); return s.length? s[Math.floor(s.length/2)]:NaN; };
  const f0 = med(before.map(r=>r.fee/r.q)), f1 = med(after.map(r=>r.fee/r.q)); const r0 = med(before.map(r=>r.com/r.pr*100)), r1 = med(after.map(r=>r.com/r.pr*100));
  const u = res.T3.find(x=>x.client===cid&&x.market===is.market); const hit = u.findings.filter(f=>f.class===is.class&&f.sku===is.sku);
  out.push({ id: is.id, cls: is.class, cur: is.currency, sku: is.sku, nBefore: before.length, nAfter: after.length, base: is.class==='unit_fee_step'?f0:r0, new: is.class==='unit_fee_step'?f1:r1,
    dAbs: is.class==='unit_fee_step'?f1-f0:r1-r0, dPct: is.class==='unit_fee_step'?(f1-f0)/f0*100:(r1-r0)/r0*100, money: is.money, detected: hit.length>0, state: hit.map(h=>h.state).join(','), moneyFound: hit.map(h=>h.money).join(',') });
}
out.sort((a,b)=>a.cls.localeCompare(b.cls)||a.dPct-b.dPct);
for (const o of out) console.log([o.id,o.cls,o.cur,`base ${o.base.toFixed(2)}`,`new ${o.new.toFixed(2)}`,`d ${o.dAbs.toFixed(2)}`,`${o.dPct.toFixed(1)}%`,`nB ${o.nBefore}`,`nA ${o.nAfter}`,`money ${o.money}`,o.detected?'HIT '+o.state:'MISS'].join(' | '));
