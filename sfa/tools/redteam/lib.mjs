const {runAudit}=await import((process.env.SFA_SRC||'/tmp/ig/sfa')+'/src/index.js');
export const COLS=['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id'];
export function tsv(lines,{sid='9001',cur='EUR',mk='Amazon.es',total}={}){
  const rows=lines.map(l=>({ 'settlement-id':sid,currency:cur,'marketplace-name':mk,'transaction-type':'Order', ...l}));
  const sum=Math.round(rows.reduce((a,r)=>a+Math.round(parseFloat(String(r.amount).replace(',','.'))*100),0))/100;
  const out=[COLS.join('\t')];
  out.push(COLS.map(c=>({'settlement-id':sid,'settlement-start-date':'2026-10-01 00:00:00 UTC','settlement-end-date':'2026-11-01 00:00:00 UTC','deposit-date':'2026-11-02 00:00:00 UTC','total-amount':(total??sum).toFixed(2),currency:cur})[c]??'').join('\t'));
  for(const r of rows) out.push(COLS.map(c=>r[c]??'').join('\t'));
  return out.join('\n')+'\n';
}
// order with principal + fba fee. fee negative.
export function order(i,day,sku,fee,qty=1,extra={}){
  const oid='402-'+String(1000000+i)+'-1234567', d=`2026-10-${String(day).padStart(2,'0')}`;
  const base={'order-id':oid,'order-item-code':String(i),sku,'quantity-purchased':qty,'posted-date':d,'posted-date-time':d+'T10:00:00+00:00'};
  return [ {...base,'amount-type':'ItemPrice','amount-description':'Principal',amount:(20*qty).toFixed(2)},
           {...base,'amount-type':'ItemFees','amount-description':'FBAPerUnitFulfillmentFee',amount:(-fee).toFixed(2),...extra} ];
}
export {runAudit};
export const show=(r)=>JSON.stringify({ok:r.ok,err:r.error,findings:r.findings?.map(f=>({rule:f.rule,sku:f.sku,money:f.money,claimable:f.claimable,conf:f.confidence,units:f.units,keys:Object.keys(f).join(',')})),health:r.health?.dataQuality},null,1);
