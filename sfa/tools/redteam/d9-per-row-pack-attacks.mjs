import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {runAudit}=await import(process.env.SFA_SRC+'/src/engine.js');const {generate}=await import(process.env.SFA_SRC+'/gen/generate.js');
const TIERS=(k)=>[{name:'SYN Small',maxLongestCm:30,maxMedianCm:20,maxShortestCm:10,maxWeightKg:0.6,fee:2.5*k},{name:'SYN Standard',maxLongestCm:60,maxMedianCm:40,maxShortestCm:30,maxWeightKg:2,fee:3.5*k},{name:'SYN Large',maxLongestCm:120,maxMedianCm:60,maxShortestCm:60,maxWeightKg:20,fee:6*k}];
const P=(id,from,to,k=1,ft='fulfilment',cur='EUR')=>({id,feeType:ft,label:'SYNTHETIC test pack, not Amazon values',source:'synthetic test fixture',reviewedOn:from,expiresOn:to,validFrom:from,validTo:to,currency:cur,marketplacePattern:'amazon\\.',tiers:TIERS(k)});
const g=generate({seed:11,refundRate:0,faults:[{kind:'dim_inflate',sku:'SYN-SKU-002',factor:2}]});
const run=(rp,files=g.files)=>{const r=runAudit({settlements:files,feePreview:g.feePreview,declared:g.declared,rulePack:rp});const d=(r.findings??[]).filter(f=>f.rule==='D9');return {ok:r.ok,d9:d.map(f=>({units:f.units,extra:f.extraMoney,pack:f.packId,state:f.claimState,money:f.money})),unch:(r.unchecked??[]).filter(u=>u.rule==='D9').map(u=>u.reason.slice(0,70)),notRun:(r.health?.rulesNotRun??[]).filter(x=>x.rules?.includes('D9')).map(x=>x.reason.slice(0,60))}};
const J=x=>JSON.stringify(x);
const full=run(P('full','2026-01-01','2027-01-01'));console.log('control one pack      ',J(full));
const days=[...new Set(g.files.join('\n').split('\n').filter(l=>/SYN-SKU-002/.test(l)&&/PerUnit/i.test(l)).map(l=>l.split('\t')[16]))].sort();console.log('days',days.length,days[0],days[days.length-1]);
console.log('A storage first       ',J(run([P('stor','2026-01-01','2027-01-01',10,'storage'),P('full','2026-01-01','2027-01-01')])));
console.log('A fulfilment first    ',J(run([P('full','2026-01-01','2027-01-01'),P('stor','2026-01-01','2027-01-01',10,'storage')])));
console.log('B storage only        ',J(run(P('stor','2026-01-01','2027-01-01',10,'storage'))));
console.log('E two same type       ',J(run([P('a','2026-01-01','2027-01-01'),P('b','2026-01-01','2027-01-01',2)])));
console.log('F validTo = first day ',J(run(P('early','2026-01-01',days[0]))));
console.log('F2 validFrom = last   ',J(run(P('late',days[days.length-1],'2027-01-01'))));
// C: blank day on some per-unit lines of SKU-002
let n=0;const strip=(files,fn)=>files.map(t=>t.split('\n').map(l=>fn(l.split('\t'))).join('\n'));
const colDay=16,colDT=17,colCur=5,colSku=21;
const blankDay=strip(g.files,(c)=>{if(c[colSku]==='SYN-SKU-002'&&/PerUnit/i.test(c[13]||'')&&n++<3){c[colDay]='';c[colDT]=''}return c.join('\t')});
console.log('C 3 lines no day      ',J(run(P('full','2026-01-01','2027-01-01'),blankDay)));
n=0;const gbp=strip(g.files,(c)=>{if(c[colSku]==='SYN-SKU-002'&&/PerUnit/i.test(c[13]||'')&&n++<3){c[colCur]='GBP'}return c.join('\t')});
console.log('D 3 lines GBP         ',J(run(P('full','2026-01-01','2027-01-01'),gbp)));
{const r=runAudit({settlements:blankDay,feePreview:g.feePreview,declared:g.declared,rulePack:P('full','2026-01-01','2027-01-01')});console.log('C dq:',J((r.health?.dataQuality??[]).filter(t=>/date|day/i.test(t)).map(t=>t.slice(0,140))));console.log('C D1 refs/units any with 3 undated lines noted? coverage', J((r.coverage?.rows ?? r.coverage ?? {}).undated ?? 'n/a'))}
{const r=runAudit({settlements:blankDay,feePreview:g.feePreview,declared:g.declared,rulePack:P('full','2026-01-01','2027-01-01')});const b=runAudit({settlements:g.files,feePreview:g.feePreview,declared:g.declared,rulePack:P('full','2026-01-01','2027-01-01')});
console.log('dq all (undated run):',J(r.health.dataQuality.map(t=>t.slice(0,110))));console.log('dq all (control):',J(b.health.dataQuality.map(t=>t.slice(0,110))));console.log('notes diff:',J(r.health.notes.filter(x=>!b.health.notes.includes(x)).map(t=>t.slice(0,110))))}
