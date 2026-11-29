import { runAudit } from '../../src/engine.js';
import { findingsCsv } from '../../src/export.js';
const H = ['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id'];
const row = (o) => { const c = new Array(H.length).fill(''); const put=(k,v)=>{c[H.indexOf(k)]=String(v)}; for(const k in o) put(k,o[k]); return c.join('\t'); };
function file({sid='S1', cur='EUR', mkt='Amazon.es (SYNTHETIC)', total, rows}) {
  const lines=[H.join('\t'), row({'settlement-id':sid,'settlement-start-date':'2026-09-01','settlement-end-date':'2026-09-14','deposit-date':'2026-09-15','total-amount':total,'currency':cur}), ...rows];
  return lines.join('\n')+'\n';
}
function feeRows({sku='SKU-A', n=5, amt='-6.20', day='2026-09-01', qty=1, mkt='Amazon.es (SYNTHETIC)', cur='EUR', sid='S1', orderPrefix='O', dup=false}) {
  const out=[]; for(let i=1;i<=n;i++){ const r={'settlement-id':sid,currency:cur,'transaction-type':'Order','order-id':`${orderPrefix}${i}`,'shipment-id':`SH${i}`,'marketplace-name':mkt,'amount-type':'ItemFees','amount-description':'FBAPerUnitFulfillmentFee',amount:amt,'fulfillment-id':'AFN','posted-date':day,'posted-date-time':day+'T10:00:00+00:00','order-item-code':`OIC${i}`,sku,'quantity-purchased':qty}; out.push(row(r)); if(dup) out.push(row(r)); } return out; }
const run=(name,input)=>{ const r=runAudit(input); const fs=(r.findings||[]).map(f=>({rule:f.rule,state:f.claimState,money:f.money,extra:f.extraMoney,cur:f.currency,title:(f.title||'').slice(0,90),reasons:(f.reasons||[]).map(x=>x.code).join(',')})); console.log('\n=== '+name+' ok='+r.ok+' err='+(r.error||'')); console.log('totals', JSON.stringify(r.totals?.byCurrency||{})); console.log(fs.slice(0,12)); if(!r.ok) console.log('msg',(r.message||'').slice(0,200)); return r; };
// 1 clean D1: 5x -6.20 then 5x -9.00
{ const rows=[...feeRows({n:5,amt:'-6.20',day:'2026-09-01'}),...feeRows({n:5,amt:'-9.00',day:'2026-09-10',orderPrefix:'P'})];
  const total=(5*-6.20+5*-9.00).toFixed(2);
  const r=run('clean D1 (expect 14.00 claimable)', {settlements:[{name:'a.tsv',text:file({total,rows})}]});
  const f=(r.findings||[]).find(x=>x.rule==='D1'); if(f) console.log('D1 money',f.money,'formula',f.formula);
  console.log('CSV rows with claim_state:'); console.log(findingsCsv(r).split('\n').slice(0,6).join('\n').slice(0,1200));
}
// 2 duplicated lines inside one file
{ const rows=[...feeRows({n:5,amt:'-6.20',day:'2026-09-01'}),...feeRows({n:5,amt:'-9.00',day:'2026-09-10',orderPrefix:'P',dup:true})];
  const total=(5*-6.20+10*-9.00).toFixed(2);
  run('duplicate lines (same rows twice)', {settlements:[{name:'b.tsv',text:file({total,rows})}]});
}
// 3 decimal comma
{ const rows=feeRows({n:5,amt:'-6,20',day:'2026-09-01'});
  run('decimal comma', {settlements:[{name:'c.tsv',text:file({total:'-31,00',rows})}]});
}
// 4 partial export (total mismatch)
{ const rows=feeRows({n:5,amt:'-6.20',day:'2026-09-01'});
  run('total mismatch', {settlements:[{name:'d.tsv',text:file({total:'-99.99',rows})}]});
}
// 5 two currencies one file
{ const rows=[...feeRows({n:5,amt:'-6.20',day:'2026-09-01'}),...feeRows({n:5,amt:'-9.00',day:'2026-09-10',orderPrefix:'P',cur:'USD'})];
  run('two currencies', {settlements:[{name:'e.tsv',text:file({total:'-75.50',rows})}]});
}
// 6 formula injection + proto keys
{ const rows=[...feeRows({n:5,amt:'-6.20',day:'2026-09-01',sku:"=cmd|' /C calc'!A0"}),...feeRows({n:5,amt:'-9.00',day:'2026-09-10',orderPrefix:'P',sku:'__proto__'})];
  const r=run('formula + proto sku', {settlements:[{name:'f.tsv',text:file({total:'-75.50',rows})}]});
  const csv=findingsCsv(r); console.log('csv contains cmd?', csv.includes('cmd|'), 'sample:', csv.split('\n').filter(l=>l.includes('cmd')||l.includes('proto')).slice(0,2).join('\n').slice(0,400));
}
