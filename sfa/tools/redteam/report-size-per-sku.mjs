import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {tsv,order}=await import('./lib.mjs');const E=await import(process.env.SFA_SRC+'/src/index.js');const R=await import(process.env.SFA_REPORT_SRC+'/src/report/index.js');
const N=Number(process.argv[2]||10000);const L=[];
// each SKU: 1 principal+fee order only (never a step). Unknown fee desc makes D7 per SKU? use mystery fee with sku so each SKU may list.
for(let i=0;i<N;i++){for(let k=0;k<6;k++){const o=order(i*6+k,1+(i%9)+k*2,'SKU-'+String(i).padStart(7,'0'),k<3?3.0:3.0+0.3+(i%7)*0.1);L.push(...o)}}
const text=tsv(L);const t0=Date.now();const r=E.runAudit({settlements:[text]});
console.log('input MB',(text.length/1e6).toFixed(2),'rows',L.length,'findings',r.findings.length,'audit ms',Date.now()-t0);
const t1=Date.now();const b=await R.buildBundle(r,{generatedAt:'2026-11-29T00:00:00Z',sources:[{text,fileName:'a.txt'}]});
const files=b.files??b;const out=[];for(const [k,v] of Object.entries(files)){const n=typeof v==='string'?v.length:(v?.length??v?.byteLength??JSON.stringify(v).length);out.push([k,n])}
console.log('bundle ms',Date.now()-t1,'rss MB',Math.round(process.memoryUsage().rss/1e6));console.log(out.map(([k,n])=>k+' '+(n/1e6).toFixed(2)+'MB').join(' | '));
