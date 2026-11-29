import {tsv,order} from './lib.mjs';
import {execSync} from 'node:child_process';
const out={};for(const [k,src] of [['new','/tmp/igW/sfa'],['old','/tmp/igX/sfa']]){const E=await import(src+'/src/index.js?'+k);out[k]=E}
console.log('TREE new',execSync('git -C /tmp/igW rev-parse HEAD',{encoding:'utf8'}).trim(),'old',execSync('git -C /tmp/igX rev-parse HEAD',{encoding:'utf8'}).trim());
let seed=5;const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;const ri=n=>Math.floor(rnd()*n);
let diff=0,withD2=0,tot=0,first=null;
for(let it=0;it<150;it++){
 const nsku=3+ri(14),files=[];const curs=ri(3)?['EUR']:['EUR','GBP'];
 for(const cur of curs){const L=[];let oi=0;for(let s=0;s<nsku;s++){const base=3+ri(3)*0.5;const stepDay=8+ri(3)*(ri(2)?1:3)+(ri(6)===0?ri(5):0);const mult=1+[0.06,0.07,0.065,0.08,0.2][ri(5)];
   for(let d=1;d<=18;d++){if(ri(3)===0)continue;L.push(...order(it*1000+s*40+d+(cur==='GBP'?500000:0),d,'SKU-'+s,+(d<stepDay?base:base*mult).toFixed(2)))}}
   files.push(tsv(L,{sid:'S'+cur,cur,mk:cur==='GBP'?'Amazon.co.uk':'Amazon.de'}))}
 const j=k=>{const r=out[k].runAudit({settlements:files});return JSON.stringify({ok:r.ok,f:(r.findings??[]).map(f=>[f.id,f.rule,f.money,f.claimState,f.kind,f.skus?.length]),n:r.health?.notes})};
 const a=j('new'),b=j('old');tot++;if(/"D2"/.test(a))withD2++;if(a!==b){diff++;first??={it,a:a.slice(0,300),b:b.slice(0,300)}}}
console.log({runs:tot,withD2,differ:diff});if(first)console.log(first);
