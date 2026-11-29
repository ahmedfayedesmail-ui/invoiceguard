import {COLS,runAudit} from './lib.mjs';
import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const ix=Object.fromEntries(COLS.map((c,i)=>[c,i]));
const mk=(n)=>{const out=[COLS.join('\t')];const s=new Array(24).fill('');s[ix['settlement-id']]='9';s[ix['total-amount']]='0.00';s[ix.currency]='USD';out.push(s.join('\t'));
 for(let i=0;i<n;i++){const r=new Array(24).fill('');r[0]='9';r[ix.currency]='USD';r[ix['transaction-type']]='FBAFees';r[ix['amount-type']]='ItemFees';r[ix['amount-description']]='FBAPerUnitFulfillmentFee';r[ix.amount]=(i%2?'-1.00':'1.00');r[ix['posted-date']]='2026-10-'+String(1+i%27).padStart(2,'0');r[ix.sku]='S'+(i%40);r[ix['quantity-purchased']]='1';out.push(r.join('\t'))}return out.join('\n')+'\n'};
for(const n of [499998,499999,500000]){const text=mk(n);const t=Date.now();const r=runAudit({settlements:[text]});console.log('rows',n,'MB',(text.length/1e6).toFixed(1),'ok',r.ok,r.error||'',JSON.stringify((r.health?.rejected??[]).map(x=>x.error)),'findings',(r.findings??[]).length,(Date.now()-t)+'ms')}
