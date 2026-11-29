import { runAudit } from '../../src/engine.js';
import { parseSettlement, parseAmount } from '../../src/parse.js';
import { findingsCsv } from '../../src/export.js';
console.log('parseAmount(-6,20)=', parseAmount('-6,20'), '| parseAmount(-6.20)=', parseAmount('-6.20'), '| parseAmount(1.234,56)=', parseAmount('1.234,56'));
const H=['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id'];
const row=(o)=>{const c=new Array(H.length).fill('');for(const k in o)c[H.indexOf(k)]=String(o[k]);return c.join('\t');};
const fee=(o)=>{const out=[];for(let i=1;i<=5;i++)out.push(row({'settlement-id':'S1',currency:'EUR','transaction-type':'Order','order-id':o.p+i,'shipment-id':'SH'+i,'marketplace-name':'Amazon.es (SYNTHETIC)','amount-type':'ItemFees','amount-description':'FBAPerUnitFulfillmentFee',amount:o.amt,'fulfillment-id':'AFN','posted-date':o.day,'posted-date-time':o.day+'T10:00:00+00:00','order-item-code':'OIC'+i,sku:o.sku||'SKU-A','quantity-purchased':1}));return out;};
const file=(total,rows)=>[H.join('\t'),row({'settlement-id':'S1','settlement-start-date':'2026-09-01','settlement-end-date':'2026-09-14','deposit-date':'2026-09-15','total-amount':total,currency:'EUR'}),...rows].join('\n')+'\n';
// decimal comma: what did the parser read?
{const t=file('-31,00', fee({amt:'-6,20',day:'2026-09-01',p:'O'})); const p=parseSettlement(t); console.log('decimal comma parse ok',p.ok,'rows',p.rows.length,'amounts',p.rows.map(r=>r.amount).slice(0,3),'reconcile',JSON.stringify(p.reconcile).slice(0,200));}
// formula injection + proto keys with a file that adds up (5 x -6.20 then 5 x -9.00 = -76.00)
{const t=file('-76.00', [...fee({amt:'-6.20',day:'2026-09-01',p:'O',sku:"=cmd|' /C calc'!A0"}),...fee({amt:'-9.00',day:'2026-09-10',p:'P',sku:'__proto__'})]);
 const r=runAudit({settlements:[{name:'x.tsv',text:t}]}); console.log('formula case findings',r.findings.length,'totals',JSON.stringify(r.totals?.byCurrency));
 const csv=findingsCsv(r); const line=csv.split('\n').find(l=>l.includes('cmd')||l.includes('proto')); console.log('csv line:',(line||'none').slice(0,300));
 console.log('Object.prototype polluted?', {}.cmd!==undefined, ({}).polluted, Object.prototype.sku);}
// huge: 300k rows -> refuse
{const rows=[]; for(let i=0;i<300000;i++) rows.push(row({'settlement-id':'S1',currency:'EUR','transaction-type':'Order','order-id':'O'+i,'marketplace-name':'Amazon.es','amount-type':'ItemFees','amount-description':'FBAPerUnitFulfillmentFee',amount:'-1.00','posted-date':'2026-09-01','sku':'S','quantity-purchased':1}));
 const t=[H.join('\t'),row({'settlement-id':'S1','total-amount':'-300000.00',currency:'EUR'}),...rows].join('\n'); const s=Date.now(); const r=runAudit({settlements:[{name:'big.tsv',text:t}]}); console.log('huge rows=300000 ok',r.ok,'err',r.error,'ms',Date.now()-s,'msg',(r.message||'').slice(0,120));}
// malformed: 5000-column header line
{const t='settlement-id\t'+Array.from({length:5000},(_,i)=>'c'+i).join('\t')+'\n'; const r=runAudit({settlements:[{name:'m.tsv',text:t}]}); console.log('malformed ok',r.ok,'err',r.error,'msg',(r.message||'').slice(0,120));}
