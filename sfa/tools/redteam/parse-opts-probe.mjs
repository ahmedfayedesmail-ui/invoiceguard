import {tsv,order,COLS} from './lib.mjs';import {execSync} from 'node:child_process';
console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim());
const P=await import(process.env.SFA_SRC+'/src/parse.js');const I=await import(process.env.SFA_SRC+'/src/index.js');
const L=[];for(let i=0;i<500;i++)L.push(...order(i,1+i%27,'S'+i%9,3));const text=tsv(L);
const sh=(n,r)=>console.log(n.padEnd(34),'ok',r.ok,r.error||'','rows',r.rows?.length,'trunc',r.truncated,'notes',JSON.stringify((r.notes??[]).slice(0,1)).slice(0,90));
sh('parse.js default',P.parseSettlement(text));
for(const [lab,o] of [['maxRows 100',{maxRows:100}],['maxRows undefined',{maxRows:undefined}],['maxRows NaN',{maxRows:NaN}],['maxRows 0',{maxRows:0}],['overCap undefined,maxRows 100',{maxRows:100,overCap:undefined}],['overCap refuse,maxRows 100',{maxRows:100,overCap:'refuse'}],['overCap x,maxRows 100',{maxRows:100,overCap:'x'}]])sh('parse.js '+lab,P.parseSettlement(text,o));
for(const [lab,o] of [['index.js maxRows 100',{maxRows:100}],['index.js maxRows NaN',{maxRows:NaN}],['index.js maxRows -5',{maxRows:-5}]])sh(lab,I.parseSettlement(text,o));
