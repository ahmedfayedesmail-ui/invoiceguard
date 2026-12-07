import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {safePattern}=await import(process.env.SFA_SRC+'/src/rulepack.js');
const subj={allA:'a'.repeat(500),aThenB:'a'.repeat(499)+'b',spaces:' '.repeat(500)};
const ps=['.*x','\\w+x','a?a?a?a?x','.{0,30}x','.{0,30}.{0,30}x','.{0,400}.{0,400}x','a{1,500}a{1,500}x','a{0,100}a{0,100}a{0,100}x','.?.?.?.?.?.?x','[ab]{1,200}[ab]{1,200}[ab]{1,200}x','(?:a|a)x','(?:a|aa)x','(a|aa)+x','.*\\*.*x','.{0,}.{0,}x','a{1,}b+','[*+][*+]x','\\p{L}+\\p{L}*x','.{0,400}.{0,400}.{0,400}x'];
for(const p of ps){const re=safePattern(p);if(!re){console.log('rejected ',JSON.stringify(p));continue}let w=0,ws='';for(const [k,v] of Object.entries(subj)){const t=process.hrtime.bigint();re.test(v);const ms=Number(process.hrtime.bigint()-t)/1e6;if(ms>w){w=ms;ws=k}}console.log('ACCEPTED',w.toFixed(2).padStart(8),'ms',JSON.stringify(p),ws)}
