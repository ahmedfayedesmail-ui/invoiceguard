// Synthetic settlement generator for the reviewer acceptance scenarios. Pure, no I/O, no repo imports.
export const COLS=['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id'];
const cents=(a)=>Math.round(parseFloat(String(a).replace(',','.'))*100);
/** Flat File V2 tab-delimited text. A summary row is written with the true sum unless opts.total is given. There is NO noSummary option (a test that passes it silently gets a normal summary row; to omit the summary, post-process the text). */
export function tsv(lines,{sid='9001',cur='EUR',mk='Amazon.es',total,dropCols=[]}={}){
  const rows=lines.map(l=>({'settlement-id':sid,currency:cur,'marketplace-name':mk,'transaction-type':'Order',...l}));
  const sum=rows.reduce((a,r)=>a+cents(r.amount),0)/100;
  const cols=COLS.filter(c=>!dropCols.includes(c));
  const out=[cols.join('\t')];
  const S={'settlement-id':sid,'settlement-start-date':'2026-10-01 00:00:00 UTC','settlement-end-date':'2026-11-01 00:00:00 UTC','deposit-date':'2026-11-02 00:00:00 UTC','total-amount':(total??sum).toFixed(2),currency:cur};
  out.push(cols.map(c=>S[c]??'').join('\t'));
  for(const r of rows) out.push(cols.map(c=>r[c]??'').join('\t'));
  return out.join('\n')+'\n';
}
/** One order: a Principal row (20.00 x qty) and one fee row. fee is the POSITIVE amount charged for the whole line (negated in the file). */
export function order(i,day,sku,fee,qty=1,o={}){
  const oid='402-'+String(1000000+i)+'-1234567', d=o.date??`2026-10-${String(day).padStart(2,'0')}`;
  const base={'order-id':oid,'order-item-code':String(i),sku,'quantity-purchased':qty,'posted-date':d,'posted-date-time':o.dt??(d+'T10:00:00+00:00')};
  return [{...base,'amount-type':'ItemPrice','amount-description':'Principal',amount:(20*qty).toFixed(2)},
          {...base,'amount-type':'ItemFees','amount-description':o.desc??'FBAPerUnitFulfillmentFee',amount:(-fee).toFixed(2)}];
}
/** Orders with fees fees[k] on consecutive days starting at day0 (1-based, wraps never: keep fees.length <= 28). */
export const run=(fees,sku,start,day0,qty=1,o={})=>fees.flatMap((f,k)=>order(start+k,day0+k,sku,f,qty,o));
export const rep=(v,n)=>Array(n).fill(v);
/** Commission order for the referral-rate (D5) scenarios. rate is a fraction. */
export function commissionOrder(i,day,sku,price,rate){
  const oid='403-'+(2000000+i)+'-1111111', d=`2026-10-${String(day).padStart(2,'0')}`;
  const b={'order-id':oid,'order-item-code':String(i),sku,'quantity-purchased':1,'posted-date':d,'posted-date-time':d+'T10:00:00+00:00'};
  return [{...b,'amount-type':'ItemPrice','amount-description':'Principal',amount:price.toFixed(2)},{...b,'amount-type':'ItemFees','amount-description':'Commission',amount:(-(price*rate)).toFixed(2)}];
}
