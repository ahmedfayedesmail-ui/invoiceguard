import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {generate}=await import(process.env.SFA_SRC+'/gen/generate.js');const {runAudit}=await import(process.env.SFA_SRC+'/src/engine.js');
const COLS='settlement-id,settlement-start-date,settlement-end-date,deposit-date,total-amount,currency,transaction-type,order-id,merchant-order-id,adjustment-id,shipment-id,marketplace-name,amount-type,amount-description,amount,fulfillment-id,posted-date,posted-date-time,order-item-code,merchant-order-item-id,merchant-adjustment-item-id,sku,quantity-purchased,promotion-id'.split(',');
const row=o=>COLS.map(c=>o[c]??'').join('\t');
const day=i=>'2026-11-'+String(1+i).padStart(2,'0');
const line=(i,amount='-9.00',sku='SYN-SKU-002',type='FBAFees',desc='FBAPerUnitFulfillmentFee')=>({currency:'EUR','transaction-type':type,'order-id':'','marketplace-name':'Amazon.es (SYNTHETIC)','amount-type':'ItemFees','amount-description':desc,amount,'fulfillment-id':'AFN','posted-date':day(i),'posted-date-time':day(i)+'T10:00:00+00:00',sku,'quantity-purchased':'1'});
const file=(rows,id)=>COLS.join('\t')+'\n'+row({'settlement-id':id,'total-amount':rows.reduce((a,r)=>a+Number(r.amount),0).toFixed(2),currency:'EUR'})+'\n'+rows.map(r=>row({...r,'settlement-id':id})).join('\n')+'\n';
const base=generate({seed:3,refundRate:0}).files;
const claim=r=>+(r.findings??[]).filter(f=>f.claimState==='claimable').reduce((a,f)=>a+f.money,0).toFixed(2);
const run=(name,files)=>{const r=runAudit({settlements:[...base,...files]});console.log(name.padEnd(46),'ok',r.ok,'claimable',claim(r),'states',[...new Set((r.findings??[]).filter(f=>f.sku==='SYN-SKU-002').map(f=>f.rule+':'+f.claimState))].join('|'),'| dq',(r.health?.dataQuality??[]).filter(t=>/no order id/.test(t)).length,'| notes',(r.health?.notes??[]).filter(t=>/share/.test(t)).length)};
const A=[0,1,2,3,4,5].map(i=>line(i));
run('baseline one file',[file(A,'S1')]);
// overlap k of 6, rest new days
for(const k of [2,3,4,5]){const f2=[...A.slice(0,k),...[0,1,2,3,4,5].slice(0,6-k).map(i=>line(10+i))];run(`overlap ${k}/6 (${Math.round(k/6*100)}%)`,[file(A,'S1'),file(f2,'S2')])}
run('disjoint days same SKU (legit)',[file(A,'S1'),file([0,1,2,3,4,5].map(i=>line(10+i)),'S2')]);
run('same days, different amounts, same SKU',[file(A,'S1'),file(A.map(l=>({...l,amount:'-9.50'})),'S2')]);
run('same days, same amount, other SKU',[file(A,'S1'),file(A.map(l=>({...l,sku:'SYN-SKU-003'})),'S2')]);
// reversal split: fee line in file1, its reversal (+9) in file2
run('reversal pair split across files',[file(A,'S1'),file([line(0,'9.00')],'S2')]);
run('reversal same-file',[file([...A,line(0,'9.00')],'S1')]);
// same day twice legitimately two fees same sku/day in one file, then repeated in file2
const dbl=[line(0),line(0),line(1),line(2)];
run('two legit same-day fees, repeated in 2 files',[file(dbl,'S1'),file(dbl,'S2')]);
// amount-key probe: overlap where amounts differ by sign flips
run('overlap 6/6 with amounts rounded differently',[file(A,'S1'),file(A.map(l=>({...l,amount:'-9.0'})),'S2')]);
// three files, 1 line repeated pairwise
run('3 files each repeating 1 line',[file([...A.slice(0,3)],'S1'),file([A[2],line(10),line(11)],'S2'),file([line(11),line(12),line(13)],'S3')]);
