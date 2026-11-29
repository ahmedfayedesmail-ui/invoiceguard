import {tsv,order,runAudit} from './lib.mjs';
import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {DEFAULTS}=await import(process.env.SFA_SRC+'/src/engine/shared.js');
const L=[];for(let i=0;i<12;i++)L.push(...order(i,1+i,'SKU-A',i<6?3.0:3.5));const text=tsv(L,{cur:'USD',mk:'Amazon.com'});
const sig=r=>JSON.stringify({ok:r.ok,err:r.error,f:(r.findings??[]).map(f=>[f.rule,f.money,f.claimState,f.refs?.length])});
console.log('baseline            ',sig(runAudit({settlements:[text]})));
for(const k of Object.keys(DEFAULTS)){for(const [lab,v] of [['undefined',undefined],['null',null],['NaN',NaN],['str','x'],['neg',-1],['zero',0]]){let s;try{s=sig(runAudit({settlements:[text]},{[k]:v}))}catch(e){s='THROW '+e.message.slice(0,60)}
 if(s!==sig(runAudit({settlements:[text]})))console.log((k+'='+lab).padEnd(26),s.slice(0,200))}}
console.log('done; keys:',Object.keys(DEFAULTS).join(','));
