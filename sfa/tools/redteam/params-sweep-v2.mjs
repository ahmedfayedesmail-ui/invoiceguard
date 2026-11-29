import {tsv,order,runAudit} from './lib.mjs';
import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {DEFAULTS}=await import(process.env.SFA_SRC+'/src/engine/shared.js');
const L=[];for(let i=0;i<12;i++)L.push(...order(i,1+i,'SKU-A',i<6?3.0:3.5));const text=tsv(L,{cur:'USD',mk:'Amazon.com'});
const sig=r=>JSON.stringify({ok:r.ok,err:r.error,f:(r.findings??[]).map(f=>[f.rule,f.money,f.claimState,f.refs?.length])});
const base=sig(runAudit({settlements:[text]}));console.log('baseline',base);
const vals=[['undefined',undefined],['null',null],['NaN',NaN],['text','x'],['Infinity',Infinity],['-Infinity',-Infinity],['{}',{}],['[]',[]],['[5]',[5]],['negative',-1],['zero',0],['1e12',1e12],["'5'",'5'],['true',true],['0.5',0.5]];
const keys=[...Object.keys(DEFAULTS),'maxRows'];let bad=0,n=0;
for(const k of keys)for(const [lab,v] of vals){n++;let r;try{r=runAudit({settlements:[text]},{[k]:v})}catch(e){bad++;console.log('THROW',k,lab,e.message.slice(0,80));continue}
 const note=(r.health?.dataQuality??[]).some(t=>t.includes('"'+k+'"'));const same=sig(r)===base;
 // valid-number cases (0.5 and some ints) may legitimately change nothing or something; flag only: no note AND differs from base for invalid, or ok with no findings
 const noFinding=r.ok&&(r.findings??[]).length===0;
 if(noFinding||(!note&&!same)||(note&&!same&&lab!=='0.5')){bad++;console.log((k+'='+lab).padEnd(28),'note',note,'same',same,sig(r).slice(0,120))}}
console.log({cases:n,flagged:bad});
