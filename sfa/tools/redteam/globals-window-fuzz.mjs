import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {windowsSlow,windowsFast}=await import(process.env.SFA_SRC+'/src/engine/derive/globals.js');
let seed=Number(process.argv[3]||7);const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;const ri=n=>Math.floor(rnd()*n);
const D=86400000;let bad=0,tot=0,first=null,memb=0;const N=Number(process.argv[2]||30000);
for(let it=0;it<N;it++){
 const n=1+ri(25);const mode=ri(4);
 const steps=Array.from({length:n},(_,i)=>{let t;
   if(mode===0)t=ri(6)*D;else if(mode===1)t=ri(8)*D/2*1+ (ri(3)-1);else if(mode===2)t=(ri(4))*D*2;else t=ri(5)*D+ri(2)*3600000; // boundary 2d windows, equal times
   const pcts=[10,10.0,10.5,11,9,12,14,10.25,0,-1,1e-9,10+1e-12,10.4999999999,11.0000001];
   return {id:i,seg:{rows:[{t}]},pct:ri(3)===0?pcts[ri(pcts.length)]:10+ri(40)/20,cur:'EUR'}});
 steps.sort((a,b)=>a.seg.rows[0].t-b.seg.rows[0].t); // as caller
 const p={globalSpreadPts:[0,0.5,1,2,0.25][ri(5)],globalMinSkus:1+ri(4)};const needv=ri(8);const needf=[()=>needv,(a)=>1+(a%3),()=>0][ri(3)];
 const A=new Set(),B=new Set();windowsSlow(steps,p,needf,A);windowsFast(steps,p,needf,B);
 tot++;const sa=[...A].map(s=>s.id).join(','),sb=[...B].map(s=>s.id).join(',');
 if(A.size)memb++;
 if(sa!==sb){bad++;if(!first)first={steps:steps.map(s=>[s.seg.rows[0].t/D,s.pct]),p,needv,sa,sb}}}
console.log({N:tot,withMembers:memb,differ:bad});if(first)console.log(JSON.stringify(first).slice(0,700));
