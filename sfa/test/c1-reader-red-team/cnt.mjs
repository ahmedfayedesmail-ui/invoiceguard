import { SETTLEMENT_COLUMNS as H, runAudit } from '../../src/index.js';
const ix = Object.fromEntries(H.map((c, i) => [c, i]));
const [n,days,skus]=process.argv.slice(2).map(Number);
const rows=[H.join('\t')];{const c=new Array(H.length).fill('');c[ix['settlement-id']]='1';c[ix.currency]='EUR';c[ix['total-amount']]='-'+n+',00';rows.push(c.join('\t'));}
for(let i=0;i<n;i++){const c=new Array(H.length).fill('');c[ix['settlement-id']]='1';c[ix['transaction-type']]='Order';c[ix['order-id']]='404-'+i;c[ix['amount-type']]='ItemFees';c[ix['amount-description']]='FeeKind'+i;c[ix.amount]='-1,00';c[ix['posted-date']]='2026-01-'+String(1+(i%days)).padStart(2,'0');c[ix.sku]='S'+(i%skus);c[ix.currency]='EUR';rows.push(c.join('\t'));}
const t=rows.join('\n')+'\n';const s=Date.now();const r=runAudit({settlements:[t]},{});
console.log(JSON.stringify({n,days,skus,ms:Date.now()-s,ok:r.ok,dq:r.health.dataQuality.length,findings:r.findings.length,err:r.error,json:JSON.stringify(r).length}));
