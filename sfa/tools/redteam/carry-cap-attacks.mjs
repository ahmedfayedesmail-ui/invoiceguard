import {tsv,order,runAudit} from './lib.mjs';
import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const sum=(r)=>{const f=(r.findings??[]).filter(f=>f.rule==='D1');return {ok:r.ok,err:r.error,d1:f.map(x=>({m:x.money,st:x.claimState,holds:(x.holds??[]).map(h=>h.code),reasons:(x.reasons??[]).map(q=>q.text?.slice(0,40)),refs:x.refsTotal,bl:x.baselineRefsTotal,trunc:x.refsTruncated}))}};
// nb baseline orders (fee 9.00), ns step orders (fee 10.00, qty1). carriedWhere selects which orders have blank currency.
function build(nb,ns,carried){const L=[];let i=0;const mk=(n,fee,d0,dspan)=>{for(let k=0;k<n;k++){const o=order(i,d0+(k%dspan),'SKU-A',fee);const c=carried(i);if(c)o.forEach(x=>x.currency='');L.push(...o);i++}};
 mk(nb,9.0,1,15);mk(ns,10.0,20,8);return tsv(L,{cur:'USD',mk:'Amazon.com'})}
const cases=[];
for(const k of [1,5,20,50]) cases.push([`2100 base, last ${k} baseline orders carried`,()=>build(2100,40,i=>i>=2100-k&&i<2100)]);
cases.push(['SMALL base 60, last baseline order carried',()=>build(60,40,i=>i===59)]);
cases.push(['2100 base, carried = idx 2000 only (first past cap)',()=>build(2100,40,i=>i===2000)]);
cases.push(['2100 base, carried = idx 1999 only (last inside cap)',()=>build(2100,40,i=>i===1999)]);
cases.push(['40 step + 2100 step... carried only in step row 2050 of 2100',()=>build(60,2100,i=>i===60+2050)]);
for(const [n,f] of cases){const r=runAudit({settlements:[f()]});console.log(n.padEnd(62),JSON.stringify(sum(r)).slice(0,300))}
